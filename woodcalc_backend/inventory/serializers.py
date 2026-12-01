from rest_framework import serializers
from .models import CoreMaterial, Material, Supplier, StockMovement, StockAlert, DrawerSystem, Sink, CabinetTemplate, Accessory


class SupplierSerializer(serializers.ModelSerializer):
    class Meta:
        model = Supplier
        fields = '__all__'
        extra_kwargs = {'tenant': {'read_only': True}}


class CoreMaterialSerializer(serializers.ModelSerializer):
    class Meta:
        model = CoreMaterial
        fields = ['id', 'name', 'created_at']

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError('Name is required.')
        return value


class MaterialSerializer(serializers.ModelSerializer):
    supplier_name = serializers.CharField(source='supplier.name', read_only=True, default=None)

    class Meta:
        model = Material
        fields = '__all__'
        extra_kwargs = {'tenant': {'read_only': True}}


class StockMovementSerializer(serializers.ModelSerializer):
    class Meta:
        model = StockMovement
        fields = '__all__'


class StockAlertSerializer(serializers.ModelSerializer):
    class Meta:
        model = StockAlert
        fields = '__all__'



class DrawerSystemSerializer(serializers.ModelSerializer):
    class Meta:
        model = DrawerSystem
        fields = '__all__'
        extra_kwargs = {'tenant': {'read_only': True}}


class SinkSerializer(serializers.ModelSerializer):
    class Meta:
        model = Sink
        fields = '__all__'
        extra_kwargs = {'tenant': {'read_only': True}}


class CabinetTemplateSerializer(serializers.ModelSerializer):
    class Meta:
        model = CabinetTemplate
        fields = '__all__'
        extra_kwargs = {
            'tenant': {'read_only': True},
            'created_by': {'read_only': True},
            'status': {'read_only': True},
            'reviewed_by': {'read_only': True},
            'reviewed_at': {'read_only': True},
        }


class AccessorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Accessory
        fields = '__all__'
        extra_kwargs = {'tenant': {'read_only': True}}

    def validate_compatible_cabinet_types(self, value):
        if not isinstance(value, list) or any(v not in Accessory.CABINET_TYPES for v in value):
            raise serializers.ValidationError(
                f"Must be a list using only: {', '.join(Accessory.CABINET_TYPES)}")
        return value

    def validate_fixed_widths(self, value):
        if not isinstance(value, list) or any(not isinstance(v, int) or v <= 0 for v in value):
            raise serializers.ValidationError('Must be a list of positive whole numbers (mm)')
        return sorted(set(value))

    def validate_hardware_lines(self, value):
        if not isinstance(value, list):
            raise serializers.ValidationError('Must be a list of {name, qty}')
        cleaned = []
        for line in value:
            if not isinstance(line, dict) or not str(line.get('name', '')).strip():
                raise serializers.ValidationError('Each line needs a name')
            qty = line.get('qty', 1)
            if not isinstance(qty, (int, float)) or qty <= 0:
                raise serializers.ValidationError(f"Quantity for '{line['name']}' must be above 0")
            cleaned.append({'name': str(line['name']).strip(), 'qty': qty})
        return cleaned

    def validate(self, attrs):
        for low, high in (('min_width', 'max_width'), ('min_height', 'max_height')):
            lo = attrs.get(low, getattr(self.instance, low, None))
            hi = attrs.get(high, getattr(self.instance, high, None))
            if lo is not None and hi is not None and lo > hi:
                raise serializers.ValidationError({low: f'Must not be more than {high.replace("_", " ")}'})
        return attrs
