"""Quick Order API (docs/quick-order-spec.md, phase 2).

Orders are tenant-scoped and only reachable when platform staff switched the
`quick_order` feature on for the company. BOM and price are computed in the
browser by the planner's own formula engine and pricingEngine.js; this API
stores the order, its lines and the engine's totals.

Cost visibility: users without can_see_costs never receive cost_total,
original_cost, current_cost or any line_cost, and their writes to rates and
margin_pct are ignored (the order keeps the company default it was created with).
"""
from django.db import transaction
from rest_framework import serializers, status
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.viewsets import ModelViewSet

from inventory.models import Accessory, DrawerSystem, Material
from tenants.mixins import TenantScopedMixin
from tenants.models import CompanySettings
from tenants.permissions import FeatureEnabled, HasActiveCompany, can_see_costs
from tenants.utils import get_membership_for_user

from .models import Client, Project, QuickOrder, QuickOrderLine, QuickOrderLineAccessory

ORDER_COST_FIELDS = ('cost_total', 'original_cost', 'current_cost')
LINE_COST_FIELDS = ('line_cost',)
COST_INPUT_FIELDS = ('rates', 'margin_pct')
MAX_LINES = 300
MAX_ACCESSORIES_PER_LINE = 20


def _membership(context):
    request = context.get('request')
    if request is None:
        return None
    return getattr(request, 'membership', None) or get_membership_for_user(request.user)


def _company(context):
    request = context.get('request')
    return getattr(request, 'company', None) if request is not None else None


def _same_tenant(obj, company, field, label):
    if obj is not None and obj.tenant_id != getattr(company, 'pk', None):
        raise serializers.ValidationError({field: f'{label} not found.'})


class QuickOrderLineAccessorySerializer(serializers.ModelSerializer):
    accessory_name = serializers.CharField(source='accessory.name', read_only=True)

    class Meta:
        model = QuickOrderLineAccessory
        fields = ['id', 'accessory', 'accessory_name', 'qty', 'spec', 'options']
        read_only_fields = ['id']


class QuickOrderLineSerializer(serializers.ModelSerializer):
    id = serializers.IntegerField(required=False)
    accessories = QuickOrderLineAccessorySerializer(many=True, required=False)

    class Meta:
        model = QuickOrderLine
        fields = [
            'id', 'line_no', 'item_type', 'category', 'subtype', 'width', 'height', 'depth', 'qty', 'options',
            'carcass_material', 'front_material', 'opening_style', 'drawer_system',
            'hinge_side', 'lighting', 'notes', 'line_price', 'line_cost', 'accessories',
        ]

    def validate_qty(self, value):
        if value < 1 or value > 500:
            raise serializers.ValidationError('Quantity must be between 1 and 500.')
        return value

    def validate_accessories(self, value):
        if len(value) > MAX_ACCESSORIES_PER_LINE:
            raise serializers.ValidationError(f'At most {MAX_ACCESSORIES_PER_LINE} accessories per line.')
        return value

    def validate(self, attrs):
        company = _company(self.context)
        for field, label in (('carcass_material', 'Material'), ('front_material', 'Material'),
                             ('drawer_system', 'Drawer system')):
            _same_tenant(attrs.get(field), company, field, label)
        for acc in attrs.get('accessories') or []:
            _same_tenant(acc.get('accessory'), company, 'accessories', 'Accessory')
            if acc.get('qty', 1) < 1:
                raise serializers.ValidationError({'accessories': 'Accessory quantity must be at least 1.'})
        return attrs


class QuickOrderListSerializer(serializers.ModelSerializer):
    client_name = serializers.CharField(source='client.name', read_only=True)
    project_name = serializers.CharField(source='project.name', read_only=True, default='')
    line_count = serializers.SerializerMethodField()

    class Meta:
        model = QuickOrder
        fields = ['id', 'reference', 'status', 'client', 'client_name', 'project', 'project_name',
                  'price_total', 'cost_total', 'vat_amount', 'price_locked', 'original_cost', 'current_cost',
                  'line_count', 'created_at', 'updated_at', 'sent_at']

    def get_line_count(self, obj):
        return sum(line.qty for line in obj.lines.all())

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if not can_see_costs(_membership(self.context)):
            for field in ORDER_COST_FIELDS:
                data.pop(field, None)
        return data


class QuickOrderSerializer(serializers.ModelSerializer):
    lines = QuickOrderLineSerializer(many=True, required=False)
    client_name = serializers.CharField(source='client.name', read_only=True)
    project_name = serializers.CharField(source='project.name', read_only=True, default='')

    class Meta:
        model = QuickOrder
        fields = [
            'id', 'reference', 'status', 'client', 'client_name', 'project', 'project_name',
            'carcass_material', 'front_material', 'opening_style', 'drawer_system', 'handle_sku', 'height_standard_id',
            'countertop_material', 'countertop_meters', 'skirting_meters', 'extras',
            'rates', 'margin_pct', 'discount',
            'price_total', 'cost_total', 'vat_amount',
            'price_locked', 'original_cost', 'current_cost', 'work_order',
            'notes', 'created_by', 'sent_by', 'sent_at', 'created_at', 'updated_at', 'lines',
        ]
        read_only_fields = ['reference', 'status', 'price_locked', 'original_cost', 'current_cost', 'work_order',
                            'created_by', 'sent_by', 'sent_at', 'created_at', 'updated_at']

    def validate_lines(self, value):
        if len(value) > MAX_LINES:
            raise serializers.ValidationError(f'At most {MAX_LINES} lines per order.')
        return value

    def validate_extras(self, value):
        if not isinstance(value, list) or len(value) > 100:
            raise serializers.ValidationError('extras must be a list of up to 100 items.')
        for item in value:
            if not isinstance(item, dict):
                raise serializers.ValidationError('Each extra needs label, qty and unitPrice.')
        return value

    def validate(self, attrs):
        company = _company(self.context)
        client = attrs.get('client') or getattr(self.instance, 'client', None)
        _same_tenant(attrs.get('client'), company, 'client', 'Client')
        project = attrs.get('project')
        if project is not None and (client is None or project.client_id != client.pk):
            raise serializers.ValidationError({'project': 'Project not found for this client.'})
        for field in ('carcass_material', 'front_material', 'countertop_material'):
            _same_tenant(attrs.get(field), company, field, 'Material')
        _same_tenant(attrs.get('drawer_system'), company, 'drawer_system', 'Drawer system')
        if not can_see_costs(_membership(self.context)):
            # Only users who can see costs may override the order's rates/margin.
            for field in COST_INPUT_FIELDS:
                attrs.pop(field, None)
        if 'margin_pct' in attrs and not (0 <= attrs['margin_pct'] <= 100):
            raise serializers.ValidationError({'margin_pct': 'Margin must be between 0 and 100.'})
        return attrs

    def _save_lines(self, order, lines):
        order.lines.all().delete()
        for i, line in enumerate(lines):
            accessories = line.pop('accessories', None) or []
            line.pop('id', None)
            line.setdefault('line_no', i + 1)
            created = QuickOrderLine.objects.create(order=order, **line)
            for acc in accessories:
                QuickOrderLineAccessory.objects.create(line=created, **acc)

    @transaction.atomic
    def create(self, validated_data):
        lines = validated_data.pop('lines', [])
        company = validated_data['tenant']
        defaults = (CompanySettings.objects.filter(company=company).values_list('flags', flat=True).first() or {}) \
            .get('proposal_defaults') or {}
        validated_data.setdefault('rates', defaults.get('prices') or {})
        if 'margin_pct' not in validated_data and defaults.get('margin') is not None:
            validated_data['margin_pct'] = defaults['margin']
        order = QuickOrder.objects.create(**validated_data)
        self._save_lines(order, lines)
        return order

    @transaction.atomic
    def update(self, instance, validated_data):
        if instance.status != QuickOrder.Status.DRAFT:
            raise PermissionDenied('Only a draft order can be changed.')
        lines = validated_data.pop('lines', None)
        for field, value in validated_data.items():
            setattr(instance, field, value)
        instance.save()
        if lines is not None:
            self._save_lines(instance, lines)
        return instance

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if not can_see_costs(_membership(self.context)):
            for field in ORDER_COST_FIELDS:
                data.pop(field, None)
            for line in data.get('lines') or []:
                for field in LINE_COST_FIELDS:
                    line.pop(field, None)
        return data


class QuickOrderViewSet(TenantScopedMixin, ModelViewSet):
    permission_classes = [IsAuthenticated, HasActiveCompany, FeatureEnabled('quick_order')]
    queryset = (QuickOrder.objects.select_related('client', 'project')
                .prefetch_related('lines__accessories__accessory'))

    def get_serializer_class(self):
        return QuickOrderListSerializer if self.action == 'list' else QuickOrderSerializer

    def get_queryset(self):
        qs = super().get_queryset()
        params = self.request.query_params
        if params.get('client'):
            qs = qs.filter(client_id=params['client'])
        if params.get('project'):
            qs = qs.filter(project_id=params['project'])
        if params.get('status'):
            qs = qs.filter(status=params['status'])
        return qs

    def perform_create(self, serializer):
        serializer.save(tenant=self.request.company, created_by=self.request.user)

    def perform_destroy(self, instance):
        if instance.status != QuickOrder.Status.DRAFT:
            raise PermissionDenied('Only a draft order can be deleted.')
        instance.delete()

    @action(detail=True, methods=['post'])
    def duplicate(self, request, pk=None):
        """A new draft copy of the order (lines and accessories included)."""
        source = self.get_object()
        data = QuickOrderSerializer(source, context=self.get_serializer_context()).data
        copy = {k: v for k, v in data.items() if k not in ('id', 'reference', 'lines')}
        copy['lines'] = [{k: v for k, v in line.items() if k != 'id'} for line in data['lines']]
        for line in copy['lines']:
            line['accessories'] = [{k: v for k, v in a.items() if k not in ('id', 'accessory_name')}
                                   for a in line['accessories']]
        serializer = QuickOrderSerializer(data=copy, context=self.get_serializer_context())
        serializer.is_valid(raise_exception=True)
        order = serializer.save(tenant=request.company, created_by=request.user,
                                rates=source.rates, margin_pct=source.margin_pct)
        return Response(QuickOrderSerializer(order, context=self.get_serializer_context()).data,
                        status=status.HTTP_201_CREATED)
