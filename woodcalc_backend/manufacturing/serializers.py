from tenants.permissions import can_see_costs
from rest_framework import serializers
from .models import ProductionStation, WorkOrder, WorkOrderItem, StationLog, MaterialConsumption
from .models import StockSheet, CuttingJob, CuttingPart, CuttingLayout, PartPlacement


class ProductionStationSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductionStation
        fields = '__all__'
        extra_kwargs = {'tenant': {'read_only': True}}


class WorkOrderItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = WorkOrderItem
        fields = '__all__'


class WorkOrderItemBulkSerializer(serializers.ModelSerializer):
    """One cut-list line for WorkOrderViewSet.add_items -- the work order comes from
    the URL, so it isn't a field here."""
    class Meta:
        model = WorkOrderItem
        fields = ['description', 'quantity', 'unit']


class WorkOrderSerializer(serializers.ModelSerializer):
    items = WorkOrderItemSerializer(many=True, read_only=True)
    quick_order = serializers.SerializerMethodField()

    def get_quick_order(self, obj):
        """The Quick Order a factory work order came from: its reference and
        whether the cut list was edited; the locked price and the original and
        current cost only for users who can see costs."""
        if obj.source != 'quick_order':
            return None
        order = obj.quick_orders.first()
        if order is None:
            return None
        out = {'id': order.id, 'reference': order.reference, 'bom_edits': obj.bom_edits.count()}
        request = self.context.get('request')
        membership = getattr(request, 'membership', None) if request else None
        if can_see_costs(membership):
            net_price = (order.price_locked or 0) - (order.vat_amount or 0)
            out.update({
                'price_locked': str(order.price_locked) if order.price_locked is not None else None,
                'net_price': str(net_price),
                'original_cost': str(order.original_cost) if order.original_cost is not None else None,
                'current_cost': str(order.current_cost) if order.current_cost is not None else None,
            })
        return out

    class Meta:
        model = WorkOrder
        fields = '__all__'
        extra_kwargs = {'tenant': {'read_only': True}}
        # The number is given by the server: WO<next> for the company.
        read_only_fields = ['revision_changed_after_start', 'status_reason', 'order_number', 'sequence', 'legacy_number',
                            # Set by the server when a Quick Order is sent; never by a client.
                            'source', 'bom_pieces']


class StationLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = StationLog
        fields = '__all__'


class MaterialConsumptionSerializer(serializers.ModelSerializer):
    class Meta:
        model = MaterialConsumption
        fields = '__all__'


class StockSheetSerializer(serializers.ModelSerializer):
    class Meta:
        model = StockSheet
        fields = '__all__'
        extra_kwargs = {'tenant': {'read_only': True}}


class CuttingPartSerializer(serializers.ModelSerializer):
    class Meta:
        model = CuttingPart
        fields = ['id', 'label', 'width', 'height', 'quantity', 'grain_locked', 'irregular', 'piece_id', 'cabinet', 'edge_banding']

    def validate(self, attrs):
        if attrs.get('piece_id') and attrs.get('quantity', 1) != 1:
            raise serializers.ValidationError({'quantity': 'A piece with an ID is one piece: quantity must be 1.'})
        return attrs


class PartPlacementSerializer(serializers.ModelSerializer):
    part = CuttingPartSerializer(read_only=True)

    class Meta:
        model = PartPlacement
        fields = ['id', 'part', 'x', 'y', 'width', 'height', 'rotated']


class CuttingLayoutSerializer(serializers.ModelSerializer):
    placements = PartPlacementSerializer(many=True, read_only=True)

    class Meta:
        model = CuttingLayout
        fields = ['id', 'sheet', 'sheet_index', 'waste_percent', 'placements']


class CuttingJobSerializer(serializers.ModelSerializer):
    parts = CuttingPartSerializer(many=True)
    layouts = CuttingLayoutSerializer(many=True, read_only=True)
    # The Quick Order cut list was edited after this job was made: run it again.
    bom_changed_since = serializers.SerializerMethodField()

    def get_bom_changed_since(self, obj):
        from .bom_edit import job_bom_changed
        return job_bom_changed(obj)

    class Meta:
        model = CuttingJob
        fields = [
            'id', 'work_order', 'material', 'thickness', 'kerf',
            'trim_top', 'trim_left', 'trim_right', 'trim_bottom', 'status', 'created_at', 'parts', 'layouts',
            'bom_changed_since',
        ]
        read_only_fields = ['status', 'created_at']

    def validate_parts(self, parts):
        ids = [p['piece_id'] for p in parts if p.get('piece_id')]
        dupes = sorted({i for i in ids if ids.count(i) > 1})
        if dupes:
            raise serializers.ValidationError(f'Piece IDs must be unique in a job: {", ".join(dupes)}')
        return parts

    def create(self, validated_data):
        parts_data = validated_data.pop('parts', [])
        job = CuttingJob.objects.create(**validated_data)
        for part_data in parts_data:
            CuttingPart.objects.create(job=job, **part_data)
        return job
