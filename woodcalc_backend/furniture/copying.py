from .models import CustomDesign, DesignPart

COPIED_PART_FIELDS = (
    'label', 'group_id', 'material_id', 'thickness', 'width', 'height', 'position', 'rotation', 'mirror',
    'outline', 'outline_source', 'features', 'bend', 'edge_banding', 'grain_direction', 'part_role',
    'excluded_from_bom', 'sort_order',
)


def copy_room_designs(source_room, target_room):
    for design in CustomDesign.objects.filter(room=source_room).prefetch_related('parts'):
        copy = CustomDesign.objects.create(
            tenant_id=design.tenant_id, room=target_room, name=design.name,
            parameters=design.parameters, template_key=design.template_key,
        )
        DesignPart.objects.bulk_create([
            DesignPart(tenant_id=part.tenant_id, design=copy, **{f: getattr(part, f) for f in COPIED_PART_FIELDS})
            for part in design.parts.all()
        ])
