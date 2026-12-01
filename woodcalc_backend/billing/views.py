from decimal import Decimal, InvalidOperation

from django.db import transaction
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from tenants.models import CompanyMembership
from tenants.permissions import BlocksAuditorWrites
from tenants.utils import get_company_for_user, get_membership_for_user

from .crypto import encrypt_token
from .models import BillingAccount, BillingSettings, Invoice, InvoicePayment, PaymentMethod, Plan
from .paytabs_client import PayTabsError, create_hosted_payment, query_transaction
from .pricing import create_invoice, get_plan, quote
from .serializers import InvoiceSerializer, PublicPlanSerializer

BILLING_ROLES = (CompanyMembership.Role.OWNER, CompanyMembership.Role.ADMIN)


@api_view(["GET"])
@permission_classes([AllowAny])
def public_plans(request):
    billing_settings = BillingSettings.load()
    plans = Plan.objects.filter(is_active=True, is_public=True)
    return Response({
        "currency": billing_settings.default_currency,
        "tax_name": billing_settings.tax_name,
        "tax_rate_percent": str(billing_settings.tax_rate_percent),
        "trial_days": billing_settings.trial_days,
        "plans": PublicPlanSerializer(plans, many=True).data,
    })


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def my_billing(request):
    membership = get_membership_for_user(request.user)
    if membership is None or membership.role not in BILLING_ROLES:
        return Response({"detail": "Only the company owner or an admin can see billing."},
                        status=status.HTTP_403_FORBIDDEN)
    company = membership.company
    account = BillingAccount.for_company(company)
    billing_settings = BillingSettings.load()
    plan = get_plan(company.plan, active_only=False)
    invoices = company.invoices.exclude(status=Invoice.Status.VOID).prefetch_related("payments").order_by("-created_at")[:50]
    return Response({
        "plan": company.plan,
        "plan_name": plan.name_en if plan else company.plan,
        "plan_name_ar": plan.name_ar if plan else company.plan,
        "status": company.status,
        "trial_ends_at": company.trial_ends_at,
        "subscription_ends_at": company.subscription_ends_at,
        "max_users": company.max_users,
        "member_count": company.memberships.count(),
        "currency": account.currency,
        "renewal_quote": _quote_payload(company, plan) if plan else None,
        "payment_instructions": billing_settings.invoice_footer_text,
        "invoices": InvoiceSerializer(invoices, many=True).data,
    })


def _quote_payload(company, plan):
    q = quote(company, plan)
    return {
        "subtotal": str(q["subtotal"]), "discount_amount": str(q["discount_amount"]),
        "tax_name": q["tax_name"], "tax_rate_percent": str(q["tax_rate_percent"]),
        "tax_amount": str(q["tax_amount"]), "total": str(q["total"]), "currency": q["currency"],
    }


@api_view(["POST"])
@permission_classes([IsAuthenticated, BlocksAuditorWrites])
def checkout(request):
    company = get_company_for_user(request.user)
    if company is None:
        return Response({"detail": "No company found for this account."}, status=status.HTTP_400_BAD_REQUEST)

    plan = get_plan(request.data.get("plan"))
    if plan is None:
        return Response({"detail": f"Unknown plan '{request.data.get('plan')}'."}, status=status.HTTP_400_BAD_REQUEST)

    expected = quote(company, plan)
    invoice = (
        Invoice.objects.filter(company=company, plan=plan.code, status=Invoice.Status.PENDING,
                               amount=expected["total"], currency=expected["currency"], payments__isnull=True)
        .order_by("-created_at").first()
    ) or create_invoice(company, plan)

    return_url = request.build_absolute_uri("/").rstrip("/") + "/billing/return"
    callback_url = request.build_absolute_uri("/api/billing/webhook/")

    try:
        redirect_url = create_hosted_payment(company, invoice, return_url, callback_url, request.user.email)
    except (PayTabsError, ValueError) as e:
        return Response({"detail": str(e)}, status=status.HTTP_502_BAD_GATEWAY)

    return Response({"redirect_url": redirect_url, "invoice": invoice.number})


def _invoice_from_cart(cart_id):
    if cart_id.startswith("invoice-"):
        pk = cart_id[len("invoice-"):]
        return Invoice.objects.filter(pk=pk).first() if pk.isdigit() else None
    try:
        company_id, plan = cart_id.replace("renewal-", "").replace("company-", "").rsplit("-", 1)
    except ValueError:
        return None
    return Invoice.objects.filter(company_id=company_id, plan=plan, status=Invoice.Status.PENDING).order_by("-created_at").first()


def _paid_amount(data, invoice):
    try:
        amount = Decimal(str(data.get("cart_amount")))
    except (InvalidOperation, TypeError):
        amount = None
    return amount if amount and amount > 0 else invoice.balance_due() or invoice.amount


def record_card_payment(invoice, data, tran_ref):
    token = data.get("token")
    if token:
        PaymentMethod.objects.filter(company=invoice.company, is_active=True).update(is_active=False)
        PaymentMethod.objects.create(
            company=invoice.company,
            encrypted_token=encrypt_token(token),
            card_last4=(data.get("payment_info", {}) or {}).get("last_4_digits", ""),
            card_brand=(data.get("payment_info", {}) or {}).get("card_scheme", ""),
        )
    with transaction.atomic():
        if not invoice.payments.filter(method=InvoicePayment.Method.CARD, reference=tran_ref).exists():
            InvoicePayment.objects.create(
                invoice=invoice, method=InvoicePayment.Method.CARD, amount=_paid_amount(data, invoice),
                reference=tran_ref,
            )
        invoice.paytabs_tran_ref = tran_ref
        invoice.save(update_fields=["paytabs_tran_ref"])
        invoice.refresh_status()


@api_view(["POST"])
@permission_classes([AllowAny])
def webhook(request):
    """PayTabs IPN callback. The callback body itself is not trusted — it only tells us
    to go re-fetch the transaction's real status directly from PayTabs before acting."""
    tran_ref = request.data.get("tran_ref")
    if not tran_ref:
        return Response(status=status.HTTP_400_BAD_REQUEST)

    try:
        data = query_transaction(tran_ref)
    except (PayTabsError, ValueError):
        return Response(status=status.HTTP_502_BAD_GATEWAY)

    if data.get("payment_result", {}).get("response_status") != "A":
        return Response(status=status.HTTP_200_OK)

    invoice = _invoice_from_cart(data.get("cart_id", ""))
    if invoice is None or invoice.status in (Invoice.Status.VOID, Invoice.Status.FAILED):
        return Response(status=status.HTTP_200_OK)

    record_card_payment(invoice, data, tran_ref)
    return Response(status=status.HTTP_200_OK)
