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

    class Meta:
        model = CuttingJob
        fields = [
            'id', 'work_order', 'material', 'thickness', 'kerf',
            'trim_top', 'trim_left', 'trim_right', 'trim_bottom', 'status', 'created_at', 'parts', 'layouts',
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
