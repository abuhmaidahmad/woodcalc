SHARE_SNAPSHOT_KEYS = (
    'name', 'brand', 'category', 'kind', 'mount_type', 'width_mm', 'height_mm', 'depth_mm', 'file', 'thumbnail',
    'mount_height_mm', 'drop_mm', 'lod_file', 'material_slots',
)
SHARE_ITEM_KEYS = ('id', 'modelId', 'x', 'y', 'z', 'rotation', 'attach', 'drop', 'materials', 'rowId', 'setId', 'lightOn')


def share_placed_models(items):
    if not isinstance(items, list):
        return []
    out = []
    for item in items:
        if not isinstance(item, dict) or item.get('hiddenInShare'):
            continue
        snapshot = item.get('snapshot') if isinstance(item.get('snapshot'), dict) else {}
        shared = {key: item.get(key) for key in SHARE_ITEM_KEYS if key in item}
        shared['snapshot'] = {key: snapshot.get(key) for key in SHARE_SNAPSHOT_KEYS if key in snapshot}
        out.append(shared)
    return out
