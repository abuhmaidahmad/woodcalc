"""Quick Order API (docs/quick-order-spec.md, phase 2).

Orders are tenant-scoped and only reachable when platform staff switched the
`quick_order` feature on for the company. BOM and price are computed in the
browser by the planner's own formula engine and pricingEngine.js; this API
stores the order, its lines and the engine's totals.

Cost visibility: users without can_see_costs never receive cost_total,
original_cost, current_cost or any line_cost, and their writes to rates and
margin_pct are ignored (the order keeps the company default it was created with).
"""
from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.db.models import Count
from django.utils import timezone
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

from manufacturing.models import WorkOrder

from .models import Client, Project, QuickOrder, QuickOrderLine, QuickOrderLineAccessory, Room
from .quick_order_engine import EngineError, engine_inputs, engine_version, quote

ORDER_COST_FIELDS = ('cost_total', 'original_cost', 'current_cost')
LINE_COST_FIELDS = ('line_cost',)
COST_INPUT_FIELDS = ('rates', 'margin_pct')
MAX_LINES = 300
MAX_ACCESSORIES_PER_LINE = 20
# The browser's totals must match the server's to the cent.
TOTAL_TOLERANCE = Decimal('0.01')
SENT_TOTALS = ('price_total', 'vat_amount', 'cost_total')


def _bom_changed(obj):
    """Whether the factory has edited the order's cut list since it was sent."""
    count = getattr(obj, 'bom_edit_count', None)
    if count is not None:
        return count > 0
    return bool(obj.work_order_id) and obj.work_order.bom_edits.exists()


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

    # The editor checks sizes before saving (with the allowed range per cabinet
    # type, translated); these are the server's backup: no zero sizes. A blank
    # height or depth is still accepted from older drafts and API clients; the
    # engine refuses it on send.
    def validate_width(self, value):
        if not value:
            raise serializers.ValidationError('Width must be more than 0 mm.')
        return value

    def validate_height(self, value):
        if value is not None and value <= 0:
            raise serializers.ValidationError('Height must be more than 0 mm.')
        return value

    def validate_depth(self, value):
        if value is not None and value <= 0:
            raise serializers.ValidationError('Depth must be more than 0 mm.')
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
    bom_changed = serializers.SerializerMethodField()

    class Meta:
        model = QuickOrder
        fields = ['id', 'reference', 'status', 'client', 'client_name', 'project', 'project_name',
                  'price_total', 'cost_total', 'vat_amount', 'price_locked', 'original_cost', 'current_cost',
                  'line_count', 'bom_changed', 'created_at', 'updated_at', 'sent_at']

    def get_bom_changed(self, obj):
        return _bom_changed(obj)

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
    bom_changed = serializers.SerializerMethodField()
    work_order_number = serializers.CharField(source='work_order.order_number', read_only=True, default='')

    def get_bom_changed(self, obj):
        return _bom_changed(obj)

    class Meta:
        model = QuickOrder
        fields = [
            'bom_changed', 'work_order_number',
            'id', 'reference', 'status', 'client', 'client_name', 'project', 'project_name',
            'carcass_material', 'front_material', 'opening_style', 'drawer_system', 'handle_sku', 'height_standard_id',
            'countertop_material', 'countertop_meters', 'skirting_meters', 'extras',
            'rates', 'margin_pct', 'discount',
            'price_total', 'cost_total', 'vat_amount',
            'price_locked', 'original_cost', 'current_cost', 'work_order',
            'notes', 'created_by', 'confirmed_by', 'confirmed_at', 'sent_by', 'sent_at', 'created_at', 'updated_at', 'lines',
        ]
        read_only_fields = ['reference', 'status', 'price_locked', 'original_cost', 'current_cost', 'work_order',
                            'created_by', 'confirmed_by', 'confirmed_at', 'sent_by', 'sent_at', 'created_at', 'updated_at']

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
    queryset = (QuickOrder.objects.select_related('client', 'project', 'work_order')
                .prefetch_related('lines__accessories__accessory')
                .annotate(bom_edit_count=Count('work_order__bom_edits')))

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

    # Most recent planner rooms counted for usage: enough to know what a
    # company builds, without reading every room it ever drew.
    USAGE_ROOMS = 300

    @action(detail=False, methods=['get'], url_path='cabinet-usage')
    def cabinet_usage(self, request):
        """How often the company uses each catalog cabinet, so the order
        editor's cabinet box can list the most used first: Quick Order lines by
        template id (times qty), planner rooms by category and label."""
        templates = {}
        lines = QuickOrderLine.objects.filter(order__tenant=request.company).values_list('options', 'qty')
        for options, qty in lines:
            tid = (options or {}).get('templateId')
            if tid:
                templates[tid] = templates.get(tid, 0) + max(1, qty or 1)
        labels = {}
        rooms = (Room.objects.filter(project__client__tenant=request.company)
                 .order_by('-updated_at').values_list('planner_data', flat=True)[:self.USAGE_ROOMS])
        for data in rooms:
            for cab in (data or {}).get('cabinets') or []:
                if isinstance(cab, dict) and cab.get('category') and cab.get('label'):
                    key = f"{cab['category']}|{cab['label']}"
                    labels[key] = labels.get(key, 0) + 1
        return Response({'templates': templates, 'labels': labels})

    @action(detail=False, methods=['get'], url_path='engine-inputs')
    def engine_inputs(self, request):
        """What the pricing engine needs about the company. The editor prices
        from this; the server prices from the same function on send."""
        return Response({**engine_inputs(request.company, request), 'engine_version': engine_version()})

    def _engine_outdated(self, request):
        """A page loaded before the app was updated prices with the old engine:
        say so, rather than reporting its totals as a price mismatch."""
        server_version = engine_version()
        if server_version is not None and request.data.get('engine_version') == server_version:
            return None
        return Response({'code': 'engine_outdated',
                         'detail': 'WoodCalc was updated since this page was opened. Refresh the page, check the order and try again.'},
                        status=status.HTTP_409_CONFLICT)

    def _quote(self, order, wo_number=None):
        """(result, None) from the server's engine, or (None, error response)."""
        try:
            result = quote(QuickOrderSerializer(order).data, engine_inputs(order.tenant),
                           **({'wo_number': wo_number} if wo_number else {}))
        except EngineError as e:
            return None, Response({'detail': str(e)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        if result.get('engine_version') != engine_version():
            return None, Response({'detail': 'The pricing engine on the server does not match its version file (rebuild it).'},
                                  status=status.HTTP_503_SERVICE_UNAVAILABLE)
        if result.get('issues'):
            return None, Response({'code': 'issues', 'detail': 'The order is not complete.', 'issues': result['issues']},
                                  status=status.HTTP_400_BAD_REQUEST)
        return result, None

    @action(detail=True, methods=['post'])
    def confirm(self, request, pk=None):
        """The customer accepted the proposal and signed the contract, like
        Confirm & Lock on a kitchen. The server prices the saved order again with
        the same engine; the totals the user saw must match it. Then the price is
        locked and the order can be sent to the factory."""
        try:
            shown = {k: Decimal(str(request.data[k])) for k in SENT_TOTALS}
        except (KeyError, InvalidOperation, TypeError):
            return Response({'detail': 'Send the totals shown in the editor.'}, status=status.HTTP_400_BAD_REQUEST)
        order = self.get_object()
        outdated = self._engine_outdated(request)
        if outdated:
            return outdated
        with transaction.atomic():
            order = QuickOrder.objects.select_for_update().get(pk=order.pk)
            if order.status != QuickOrder.Status.DRAFT:
                return Response({'code': 'already_confirmed', 'detail': 'This order has already been confirmed.'},
                                status=status.HTTP_409_CONFLICT)
            result, error = self._quote(order)
            if error:
                return error
            # Materials with no price of their own are quoted at the generic
            # rate: a cost user must confirm that; anyone else asks an admin.
            unpriced = result.get('unpriced') or []
            if unpriced and not can_see_costs(getattr(request, 'membership', None)):
                return Response({'code': 'unpriced_blocked', 'materials': unpriced,
                                 'detail': 'Some materials have no price yet. Ask an admin to price them or to confirm this order.'},
                                status=status.HTTP_403_FORBIDDEN)
            if unpriced and request.data.get('accept_unpriced') is not True:
                return Response({'code': 'unpriced_materials', 'materials': unpriced,
                                 'detail': 'Some materials have no price and are quoted at the default rate. Accept that to confirm the order.'},
                                status=status.HTTP_409_CONFLICT)
            server = {'price_total': Decimal(str(result['price'])), 'vat_amount': Decimal(str(result['vat'])),
                      'cost_total': Decimal(str(result['cost']))}
            mismatched = sorted(k for k in SENT_TOTALS if abs(server[k] - shown[k]) > TOTAL_TOLERANCE)
            if mismatched:
                return Response({'code': 'price_mismatch', 'fields': mismatched, 'price_total': str(server['price_total']),
                                 'detail': 'The price on the server does not match the one shown. Reload the order and check it.'},
                                status=status.HTTP_409_CONFLICT)
            line_results = result.get('lines') or {}
            for line in order.lines.all():
                r = line_results.get(str(line.id))
                if r:
                    line.line_price, line.line_cost = Decimal(str(r['price'])), Decimal(str(r['cost']))
                    line.save(update_fields=['line_price', 'line_cost'])
            order.price_total = order.price_locked = server['price_total']
            order.vat_amount = server['vat_amount']
            order.cost_total = server['cost_total']
            order.status = QuickOrder.Status.CONFIRMED
            order.confirmed_by, order.confirmed_at = request.user, timezone.now()
            order.save()
        return self._order_response(order)

    @action(detail=True, methods=['post'])
    def reopen(self, request, pk=None):
        """Back to draft, to change a confirmed order the factory doesn't have
        yet: it needs a new confirmation. Owners and admins only."""
        if request.membership.role not in ('owner', 'admin'):
            raise PermissionDenied('Only owner or admin can do this.')
        order = self.get_object()
        with transaction.atomic():
            order = QuickOrder.objects.select_for_update().get(pk=order.pk)
            if order.status != QuickOrder.Status.CONFIRMED:
                return Response({'detail': 'Only a confirmed order that is not at the factory can be reopened.'},
                                status=status.HTTP_409_CONFLICT)
            order.status = QuickOrder.Status.DRAFT
            order.price_locked = order.confirmed_by = order.confirmed_at = None
            order.save()
        return self._order_response(order)

    def _order_response(self, order):
        order = self.get_queryset().get(pk=order.pk)
        return Response(QuickOrderSerializer(order, context=self.get_serializer_context()).data)

    @action(detail=True, methods=['post'])
    def send(self, request, pk=None):
        """Send a confirmed order to the factory: a work order is created with the
        order's cut list frozen in it, and the cost now is recorded. The price
        stays the one the customer confirmed."""
        order = self.get_object()
        outdated = self._engine_outdated(request)
        if outdated:
            return outdated
        with transaction.atomic():
            order = QuickOrder.objects.select_for_update().select_related('client').get(pk=order.pk)
            if order.status == QuickOrder.Status.DRAFT:
                return Response({'code': 'not_confirmed', 'detail': 'The customer has to confirm the order first (proposal and contract).'},
                                status=status.HTTP_409_CONFLICT)
            if order.status != QuickOrder.Status.CONFIRMED:
                return Response({'code': 'already_sent', 'detail': 'This order has already been sent.'}, status=status.HTTP_409_CONFLICT)
            work_order = WorkOrder.objects.create(
                tenant=order.tenant, product_name=f'Quick Order {order.reference}',
                customer_name=order.client.name, source='quick_order', notes=order.notes or '')
            result, error = self._quote(order, wo_number=work_order.order_number)
            if error:
                transaction.set_rollback(True)
                return error
            work_order.quantity = max(1, int(result.get('cabinetCount') or 1))
            work_order.bom_pieces = result.get('pieces') or []
            work_order.save(update_fields=['quantity', 'bom_pieces'])
            order.cost_total = order.original_cost = order.current_cost = Decimal(str(result['cost']))
            order.status = QuickOrder.Status.SENT_TO_FACTORY
            order.sent_by, order.sent_at = request.user, timezone.now()
            order.work_order = work_order
            order.save()
        return self._order_response(order)
