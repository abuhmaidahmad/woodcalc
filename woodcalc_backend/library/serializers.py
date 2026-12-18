import json
import re

from rest_framework import serializers

from .glb import GlbError, check_size, inspect_glb, proportion_warnings
from .models import CATEGORY_KINDS, DECOR_CATEGORIES, DEFAULT_MOUNT, MATERIAL_PRESETS, Model3D

MAX_THUMBNAIL_BYTES = 1024 * 1024
MAX_SIZE_MM = 10000
MAX_SLOTS = 16
HEX = re.compile(r'^#[0-9a-fA-F]{6}$')


class Model3DSerializer(serializers.ModelSerializer):
    is_favorite = serializers.BooleanField(read_only=True, default=False)
    is_global = serializers.SerializerMethodField()
    width_mm = serializers.IntegerField(min_value=1, max_value=MAX_SIZE_MM)
    height_mm = serializers.IntegerField(min_value=1, max_value=MAX_SIZE_MM)
    depth_mm = serializers.IntegerField(min_value=1, max_value=MAX_SIZE_MM)
    mount_height_mm = serializers.IntegerField(min_value=0, max_value=MAX_SIZE_MM, required=False, allow_null=True)
    drop_mm = serializers.IntegerField(min_value=0, max_value=MAX_SIZE_MM, required=False, allow_null=True)
    material_slots = serializers.JSONField(required=False)
    is_recent = serializers.SerializerMethodField()
    unit_price = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=0, required=False)
    mount_type = serializers.ChoiceField(choices=Model3D.Mount.choices, required=False)
    in_proposal = serializers.BooleanField(required=False)

    class Meta:
        model = Model3D
        fields = [
            'id', 'name', 'brand', 'category', 'kind', 'file', 'thumbnail', 'width_mm', 'height_mm', 'depth_mm',
            'mount_type', 'mount_height_mm', 'drop_mm', 'material_slots', 'lod_file', 'unit_price', 'in_proposal',
            'licence', 'source', 'file_size', 'triangle_count', 'checks', 'is_favorite', 'is_global', 'is_recent',
            'copied_from', 'created_at', 'updated_at',
        ]
        read_only_fields = ['file_size', 'triangle_count', 'checks', 'copied_from', 'created_at', 'updated_at']

    def get_is_global(self, obj):
        return obj.tenant_id is None

    def validate_file(self, value):
        try:
            check_size(value.size)
            value.seek(0)
            self._inspection = inspect_glb(value.read())
        except GlbError as e:
            raise serializers.ValidationError(e.message, code=e.code)
        finally:
            value.seek(0)
        name = (value.name or '').lower()
        if not name.endswith('.glb'):
            value.name = f'{name.rsplit(".", 1)[0] or "model"}.glb'
        return value

    def get_is_recent(self, obj):
        return getattr(obj, 'used_at', None) is not None

    def validate_lod_file(self, value):
        if not value:
            return value
        try:
            check_size(value.size)
            value.seek(0)
            inspect_glb(value.read())
        except GlbError as e:
            raise serializers.ValidationError(f'Low-detail copy: {e.message}', code=e.code)
        finally:
            value.seek(0)
        return value

    def validate_material_slots(self, value):
        if isinstance(value, str):
            try:
                value = json.loads(value or '[]')
            except ValueError:
                raise serializers.ValidationError('Material slots must be a list.')
        if not isinstance(value, list):
            raise serializers.ValidationError('Material slots must be a list.')
        if len(value) > MAX_SLOTS:
            raise serializers.ValidationError(f'At most {MAX_SLOTS} material slots.')
        out, seen = [], set()
        for slot in value:
            if not isinstance(slot, dict) or not isinstance(slot.get('name'), str) or not slot['name'].strip():
                raise serializers.ValidationError('Each material slot needs the material name from the model.')
            name = slot['name'].strip()[:100]
            if name in seen:
                raise serializers.ValidationError(f'The material "{name}" is listed twice.')
            seen.add(name)
            preset = slot.get('preset') or ''
            if preset and preset not in MATERIAL_PRESETS:
                raise serializers.ValidationError(f'"{preset}" is not a material type. Use one of: {", ".join(MATERIAL_PRESETS)}.')
            color = slot.get('color') or ''
            if color and not HEX.match(color):
                raise serializers.ValidationError(f'"{color}" is not a colour like #a1b2c3.')
            out.append({'name': name, 'label': str(slot.get('label') or name)[:60], 'preset': preset, 'color': color.lower()})
        return out

    def validate_thumbnail(self, value):
        if value and value.size > MAX_THUMBNAIL_BYTES:
            raise serializers.ValidationError('The thumbnail is larger than 1 MB.')
        return value

    def validate(self, attrs):
        instance = self.instance
        category = attrs.get('category', getattr(instance, 'category', None))
        kind = attrs.get('kind', getattr(instance, 'kind', ''))
        if category and kind and kind not in CATEGORY_KINDS.get(category, []):
            raise serializers.ValidationError({'kind': f'"{kind}" is not a type of {category}. Use one of: {", ".join(CATEGORY_KINDS.get(category, []))}.'})
        if instance is None:
            attrs.setdefault('mount_type', DEFAULT_MOUNT.get(category, Model3D.Mount.FLOOR))
            if 'in_proposal' not in self.initial_data:
                attrs['in_proposal'] = category not in DECOR_CATEGORIES
        inspection = getattr(self, '_inspection', None)
        checks = dict(inspection) if inspection else dict(getattr(instance, 'checks', None) or {})
        if checks.get('bbox_m'):
            size = [attrs.get(k, getattr(instance, k, 0)) for k in ('width_mm', 'height_mm', 'depth_mm')]
            base = [w for w in checks.get('warnings', []) if w.get('code') != 'proportions']
            checks['warnings'] = base + proportion_warnings(checks['bbox_m'], *size)
            attrs['checks'] = checks
        if inspection:
            attrs['file_size'] = inspection['file_size']
            attrs['triangle_count'] = inspection['triangles']
        return attrs
