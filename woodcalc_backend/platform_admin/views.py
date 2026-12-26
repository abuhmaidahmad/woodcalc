from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import action
from rest_framework.permissions import IsAdminUser, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.viewsets import ModelViewSet

from billing.models import BillingAccount, BillingSettings, Discount, Invoice, InvoicePayment, Plan
from billing.pricing import apply_plan, create_invoice, get_plan, quote, serialize_lines
from billing.serializers import (
    BillingAccountSerializer, BillingSettingsSerializer, DiscountSerializer, InvoicePaymentSerializer,
    InvoiceSerializer, PlanSerializer,
)
from feedback.models import Feedback
from tenants.models import KNOWN_FEATURES, Company, CompanySettings

from .serializers import AdminCompanySerializer, AdminCompanyDetailSerializer, AdminFeedbackSerializer

ADMIN_PERMISSIONS = [IsAuthenticated, IsAdminUser]


def quote_payload(company, plan):
    q = quote(company, plan)
    return {**q, "lines": serialize_lines(q["lines"]), "subtotal": str(q["subtotal"]),
            "discount_amount": str(q["discount_amount"]), "tax_rate_percent": str(q["tax_rate_percent"]),
            "tax_amount": str(q["tax_amount"]), "total": str(q["total"])}


class AdminCompanyViewSet(ModelViewSet):
    queryset = Company.objects.all().order_by('-created_at')
    permission_classes = ADMIN_PERMISSIONS

    def get_serializer_class(self):
        if self.action == 'retrieve':
            return AdminCompanyDetailSerializer
        return AdminCompanySerializer

    @action(detail=True, methods=['post'])
    def extend_trial(self, request, pk=None):
        company = self.get_object()
        try:
            days = int(request.data.get('days') or BillingSettings.load().trial_days)
        except (TypeError, ValueError):
            return Response({'detail': 'days must be a whole number.'}, status=status.HTTP_400_BAD_REQUEST)
        now = timezone.now()
        extend_from = max(company.trial_ends_at or now, now)
        company.trial_ends_at = extend_from + timedelta(days=days)
        company.status = Company.Status.TRIALING
        company.save(update_fields=['trial_ends_at', 'status'])
        return Response(AdminCompanySerializer(company).data)

    @action(detail=True, methods=['get', 'patch'])
    def billing(self, request, pk=None):
        company = self.get_object()
        account = BillingAccount.for_company(company)
        if request.method == 'PATCH':
            plan_code = request.data.get('plan')
            plan = get_plan(plan_code or company.plan, active_only=False)
            if plan_code and plan is None:
                return Response({'plan': f"Unknown plan '{plan_code}'."}, status=status.HTTP_400_BAD_REQUEST)
            serializer = BillingAccountSerializer(account, data=request.data, partial=True)
            serializer.is_valid(raise_exception=True)
            with transaction.atomic():
                serializer.save()
                if plan is not None:
                    apply_plan(company, plan)
            company.refresh_from_db()
            account.refresh_from_db()
        plan = get_plan(company.plan, active_only=False)
        return Response({
            'company': AdminCompanySerializer(company).data,
            'account': BillingAccountSerializer(account).data,
            'quote': quote_payload(company, plan) if plan else None,
        })

    @action(detail=True, methods=['get', 'patch'])
    def features(self, request, pk=None):
        """Optional modules for this company, e.g. {"quick_order": true}. Platform
        staff only (ADMIN_PERMISSIONS); company owners can't change these."""
        company = self.get_object()
        settings, _ = CompanySettings.objects.get_or_create(company=company)
        if request.method == 'PATCH':
            data = request.data if isinstance(request.data, dict) else {}
            unknown = [k for k in data if k not in KNOWN_FEATURES]
            if unknown:
                return Response({'detail': f'Unknown feature(s): {", ".join(unknown)}.'}, status=status.HTTP_400_BAD_REQUEST)
            if any(not isinstance(v, bool) for v in data.values()):
                return Response({'detail': 'Each feature must be true or false.'}, status=status.HTTP_400_BAD_REQUEST)
            settings.features = {**(settings.features or {}), **data}
            settings.save(update_fields=['features', 'updated_at'])
        return Response({k: (settings.features or {}).get(k) is True for k in KNOWN_FEATURES})

    @action(detail=True, methods=['post'])
    def issue_invoice(self, request, pk=None):
        company = self.get_object()
        plan = get_plan(request.data.get('plan') or company.plan, active_only=False)
        if plan is None:
            return Response({'detail': 'Choose a plan for this company first.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            due_in_days = int(request.data.get('due_in_days') or 0)
        except (TypeError, ValueError):
            return Response({'detail': 'due_in_days must be a whole number.'}, status=status.HTTP_400_BAD_REQUEST)
        invoice = create_invoice(company, plan, currency=request.data.get('currency') or None,
                                 notes=request.data.get('notes', ''), due_in_days=due_in_days)
        return Response(InvoiceSerializer(invoice).data, status=status.HTTP_201_CREATED)


class AdminPlanViewSet(ModelViewSet):
    queryset = Plan.objects.all()
    serializer_class = PlanSerializer
    permission_classes = ADMIN_PERMISSIONS
    pagination_class = None

    def destroy(self, request, *args, **kwargs):
        plan = self.get_object()
        if Company.objects.filter(plan=plan.code).exists() or Invoice.objects.filter(plan=plan.code).exists():
            return Response({'detail': 'This plan is in use. Turn it off (inactive) instead of deleting it.'},
                            status=status.HTTP_400_BAD_REQUEST)
        return super().destroy(request, *args, **kwargs)


class AdminDiscountViewSet(ModelViewSet):
    queryset = Discount.objects.all()
    serializer_class = DiscountSerializer
    permission_classes = ADMIN_PERMISSIONS
    pagination_class = None

    def destroy(self, request, *args, **kwargs):
        discount = self.get_object()
        if discount.accounts.exists():
            return Response({'detail': 'Companies use this discount. Turn it off instead of deleting it.'},
                            status=status.HTTP_400_BAD_REQUEST)
        return super().destroy(request, *args, **kwargs)


class AdminBillingSettingsView(APIView):
    permission_classes = ADMIN_PERMISSIONS

    def get(self, request):
        return Response(BillingSettingsSerializer(BillingSettings.load()).data)

    def patch(self, request):
        serializer = BillingSettingsSerializer(BillingSettings.load(), data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class AdminInvoiceViewSet(ModelViewSet):
    serializer_class = InvoiceSerializer
    permission_classes = ADMIN_PERMISSIONS
    http_method_names = ['get', 'patch', 'post', 'head', 'options']

    def get_queryset(self):
        invoices = Invoice.objects.select_related('company').prefetch_related('payments').order_by('-created_at')
        company = self.request.query_params.get('company')
        state = self.request.query_params.get('status')
        if company:
            invoices = invoices.filter(company_id=company)
        if state:
            invoices = invoices.filter(status=state)
        return invoices

    def create(self, request, *args, **kwargs):
        return Response({'detail': 'Issue invoices from a company: POST /companies/<id>/issue_invoice/.'},
                        status=status.HTTP_405_METHOD_NOT_ALLOWED)

    @action(detail=True, methods=['post'])
    def record_payment(self, request, pk=None):
        invoice = self.get_object()
        if invoice.status in (Invoice.Status.VOID, Invoice.Status.FAILED):
            return Response({'detail': 'This invoice is void or failed.'}, status=status.HTTP_400_BAD_REQUEST)
        serializer = InvoicePaymentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            serializer.save(invoice=invoice, recorded_by=request.user)
            invoice.refresh_status()
        return Response(InvoiceSerializer(self.get_queryset().get(pk=invoice.pk)).data)

    @action(detail=True, methods=['post'])
    def void(self, request, pk=None):
        invoice = self.get_object()
        if invoice.status == Invoice.Status.PAID:
            return Response({'detail': 'A paid invoice can\'t be voided.'}, status=status.HTTP_400_BAD_REQUEST)
        invoice.status = Invoice.Status.VOID
        invoice.save(update_fields=['status'])
        return Response(InvoiceSerializer(invoice).data)


class AdminInvoicePaymentViewSet(ModelViewSet):
    queryset = InvoicePayment.objects.select_related('invoice')
    serializer_class = InvoicePaymentSerializer
    permission_classes = ADMIN_PERMISSIONS
    http_method_names = ['patch', 'delete', 'head', 'options']

    def perform_update(self, serializer):
        with transaction.atomic():
            payment = serializer.save()
            payment.invoice.refresh_status()

    def perform_destroy(self, instance):
        invoice = instance.invoice
        with transaction.atomic():
            instance.delete()
            invoice.refresh_status()

    def update(self, request, *args, **kwargs):
        payment = self.get_object()
        serializer = self.get_serializer(payment, data=request.data, partial=kwargs.pop('partial', False))
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)
        return Response(InvoiceSerializer(Invoice.objects.prefetch_related('payments').get(pk=payment.invoice_id)).data)


class AdminFeedbackViewSet(ModelViewSet):
    queryset = Feedback.objects.all().order_by('-created_at')
    serializer_class = AdminFeedbackSerializer
    permission_classes = ADMIN_PERMISSIONS
