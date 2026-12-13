from decimal import Decimal

from rest_framework import serializers

from crm.locking import ensure_room_unlocked
from inventory.models import Material

from tenants.models import CompanySettings

from .cladding import CLADDING_KEY, DEFAULT_MIN_STRIP_MM, build_cladding, clean_cladding
from .features import validate_features
from .geometry import OutlineError, measure, normalize_outline
from .models import CustomDesign, DesignPart
from .outlines import rectangle_source
from .source import resolve_source, source_from_outline

CLADDING_GROUP = 'cladding'
CLADDING_RESULT_KEYS = ('geometry', 'strips', 'warnings', 'bom', 'extras')

AXES = ('x', 'y', 'z')


def company_of(serializer):
    request = serializer.context.get('request')
    return getattr(request, 'company', None)


def clean_vector(value, kind):
    if value in (None, ''):
        value = {}
    if not isinstance(value, dict):
        raise serializers.ValidationError('Must be an object with x, y and z.')
    out = {}
    for axis in AXES:
        v = value.get(axis, False if kind == 'bool' else 0)
        if kind == 'bool':
            if not isinstance(v, bool):
                raise serializers.ValidationError(f'{axis} must be true or false.')
            out[axis] = v
        else:
            if isinstance(v, bool) or not isinstance(v, (int, float)):
                raise serializers.ValidationError(f'{axis} must be a number.')
            out[axis] = float(v)
    return out


def min_strip_of(company):
    flags = CompanySettings.objects.filter(company=company).values_list('flags', flat=True).first() or {}
    value = flags.get('cladding_min_strip_mm')
    return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else DEFAULT_MIN_STRIP_MM


def material_info(material):
    if material is None:
        return {}
    return {
        'id': material.id, 'board_thickness': material.board_thickness, 'board_width': material.board_width,
        'board_height': material.board_height, 'has_grain': material.has_grain,
    }


def cladding_result(parameters, company):
    spec = clean_cladding(parameters)
    material = None
    if spec['material'] is not None:
        material = Material.objects.filter(tenant=company, id=spec['material']).first()
        if material is None:
            raise OutlineError('bad_value', 'Cladding: pick one of your materials.', field='material')
    return spec, material, build_cladding(spec, material_info(material), min_strip_of(company))


def outline_errors(field, error):
    return serializers.ValidationError({field: [error.message], f'{field}_error': error.as_dict()})


def resolved_outline(source, outline):
    if source:
        try:
            outline, source = resolve_source(source)
        except OutlineError as e:
            raise outline_errors('outline_source', e)
    else:
        try:
            outline, _ = normalize_outline(outline)
        except OutlineError as e:
            raise outline_errors('outline', e)
        source = source_from_outline(outline)
    box = measure(outline)['bbox']
    return {
        'outline': outline,
        'outline_source': source,
        'width': Decimal(str(box['width'])),
        'height': Decimal(str(box['height'])),
    }


class DesignPartSerializer(serializers.ModelSerializer):
    material = serializers.PrimaryKeyRelatedField(queryset=Material.objects.all(), allow_null=True, required=False)
    material_sku = serializers.CharField(source='material.sku', read_only=True, default=None)
    material_name = serializers.CharField(source='material.name', read_only=True, default=None)
    thickness = serializers.DecimalField(max_digits=7, decimal_places=2, required=False, min_value=Decimal('0.1'))
    width = serializers.DecimalField(max_digits=9, decimal_places=2, required=False, min_value=Decimal('1'))
    height = serializers.DecimalField(max_digits=9, decimal_places=2, required=False, min_value=Decimal('1'))
    grain_direction = serializers.ChoiceField(choices=DesignPart.GrainDirection.choices, required=False)

    class Meta:
        model = DesignPart
        fields = [
            'id', 'design', 'label', 'group_id', 'material', 'material_sku', 'material_name',
            'thickness', 'width', 'height', 'position', 'rotation', 'mirror',
            'outline', 'outline_source', 'features', 'bend', 'edge_banding', 'grain_direction',
            'part_role', 'excluded_from_bom', 'sort_order', 'created_at', 'updated_at',
        ]
        read_only_fields = ['bend', 'created_at', 'updated_at']

    def get_fields(self):
        fields = super().get_fields()
        if self.instance is not None and not isinstance(self.instance, (list, tuple)) and hasattr(self.instance, 'pk'):
            fields['design'].read_only = True
        company = company_of(self)
        fields['design'].queryset = CustomDesign.objects.filter(tenant=company) if company else CustomDesign.objects.none()
        fields['material'].queryset = Material.objects.filter(tenant=company) if company else Material.objects.none()
        return fields

    def validate_position(self, value):
        return clean_vector(value, 'number')

    def validate_rotation(self, value):
        return clean_vector(value, 'number')

    def validate_mirror(self, value):
        return clean_vector(value, 'bool')

    def validate_edge_banding(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError('Must be an object keyed by edge id.')
        return value

    def validate(self, attrs):
        instance = self.instance
        design = attrs.get('design') or (instance.design if instance else None)
        if design is not None:
            ensure_room_unlocked(design.room)
            if design.template_key == CLADDING_KEY:
                raise serializers.ValidationError({'design': 'These parts are made by the cladding unit. Edit the cladding unit instead.'})
        material = attrs['material'] if 'material' in attrs else (instance.material if instance else None)

        if 'thickness' not in attrs and instance is None:
            board = getattr(material, 'board_thickness', None)
            if not board:
                raise serializers.ValidationError({'thickness': 'Required when the material has no board thickness.'})
            attrs['thickness'] = Decimal(board)

        if 'grain_direction' not in attrs and instance is None:
            has_grain = material is not None and material.has_grain
            attrs['grain_direction'] = DesignPart.GrainDirection.HEIGHT if has_grain else DesignPart.GrainDirection.NONE

        if instance is not None and ('width' in attrs or 'height' in attrs):
            raise serializers.ValidationError({'width': 'Width and height follow the outline. Change the outline instead.'})

        source = attrs.get('outline_source')
        outline = attrs.get('outline')
        if instance is None and not source and not outline:
            width, height = attrs.get('width'), attrs.get('height')
            if width is None or height is None:
                raise serializers.ValidationError({'width': 'Width and height are required without an outline.'})
            source = rectangle_source(width, height)
        if source or outline:
            attrs.update(resolved_outline(source, outline))
        self.check_features(attrs)
        return attrs

    def check_features(self, attrs):
        instance = self.instance
        touched = any(k in attrs for k in ('features', 'outline', 'thickness'))
        if not touched:
            return
        raw = attrs['features'] if 'features' in attrs else (instance.features if instance else [])
        if not raw and 'features' not in attrs:
            return
        outline = attrs.get('outline') or (instance.outline if instance else None)
        thickness = attrs.get('thickness') if 'thickness' in attrs else (instance.thickness if instance else None)
        if not outline or thickness is None:
            return
        try:
            features, _ = validate_features(raw, outline, thickness)
        except OutlineError as e:
            raise outline_errors('features', e)
        if 'features' in attrs:
            attrs['features'] = features


class CustomDesignSerializer(serializers.ModelSerializer):
    parts = DesignPartSerializer(many=True, read_only=True)
    cladding = serializers.SerializerMethodField()

    class Meta:
        model = CustomDesign
        fields = ['id', 'room', 'name', 'parameters', 'template_key', 'parts', 'cladding', 'created_at', 'updated_at']
        read_only_fields = ['created_at', 'updated_at']

    def get_fields(self):
        fields = super().get_fields()
        if self.instance is not None and hasattr(self.instance, 'pk'):
            fields['room'].read_only = True
            fields['template_key'].read_only = True
        company = company_of(self)
        from crm.models import Room
        fields['room'].queryset = Room.objects.filter(project__client__tenant=company) if company else Room.objects.none()
        return fields

    def validate_parameters(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError('Must be an object.')
        return value

    def validate(self, attrs):
        room = attrs.get('room') or (self.instance.room if self.instance else None)
        ensure_room_unlocked(room)
        key = self.instance.template_key if self.instance is not None else attrs.get('template_key')
        if key == CLADDING_KEY and (self.instance is None or 'parameters' in attrs):
            company = company_of(self) or room.project.client.tenant
            try:
                spec, material, result = cladding_result(attrs.get('parameters') or {}, company)
            except OutlineError as e:
                raise outline_errors('parameters', e)
            attrs['parameters'] = spec
            self._cladding = (material, result)
        return attrs

    def create(self, validated_data):
        design = super().create(validated_data)
        self.sync_cladding(design)
        return design

    def update(self, instance, validated_data):
        design = super().update(instance, validated_data)
        self.sync_cladding(design)
        return design

    def sync_cladding(self, design):
        cladding = getattr(self, '_cladding', None)
        if cladding is None:
            return
        material, result = cladding
        design.parts.all().delete()
        parts = []
        for i, p in enumerate(result['parts']):
            outline, source = resolve_source(rectangle_source(p['width'], p['height']))
            parts.append(DesignPart(
                tenant=design.tenant, design=design, label=p['label'], group_id=CLADDING_GROUP, material=material,
                thickness=Decimal(str(p['thickness'])), width=Decimal(str(p['width'])), height=Decimal(str(p['height'])),
                position=p['position'], rotation=p['rotation'], outline=outline, outline_source=source,
                features=p['features'], bend=p['bend'], grain_direction=p['grain_direction'], part_role=p['part_role'],
                sort_order=i,
            ))
        DesignPart.objects.bulk_create(parts)

    def get_cladding(self, obj):
        if obj.template_key != CLADDING_KEY:
            return None
        try:
            _, _, result = cladding_result(obj.parameters or {}, obj.tenant)
        except OutlineError as e:
            return {'error': e.as_dict()}
        return {k: result[k] for k in CLADDING_RESULT_KEYS}


class BomPartSerializer(serializers.ModelSerializer):
    material_sku = serializers.CharField(source='material.sku', read_only=True, default=None)
    material_name = serializers.CharField(source='material.name', read_only=True, default=None)

    class Meta:
        model = DesignPart
        fields = [
            'id', 'label', 'group_id', 'material', 'material_sku', 'material_name', 'thickness', 'width', 'height',
            'outline', 'edge_banding', 'grain_direction', 'part_role', 'excluded_from_bom', 'sort_order',
        ]
        read_only_fields = fields


class BomDesignSerializer(serializers.ModelSerializer):
    parts = BomPartSerializer(many=True, read_only=True)

    class Meta:
        model = CustomDesign
        fields = ['id', 'name', 'parts']
        read_only_fields = fields
