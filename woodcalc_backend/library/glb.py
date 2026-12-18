import json
import math
import struct

MAX_FILE_BYTES = 5 * 1024 * 1024
WARN_FILE_BYTES = 500 * 1024
MAX_TRIANGLES = 150_000
WARN_TRIANGLES = 50_000
PROPORTION_TOLERANCE = 0.10
MIN_EXTENT_M = 0.001
MAX_EXTENT_M = 20.0

GLB_MAGIC = b'glTF'
CHUNK_JSON = 0x4E4F534A
CHUNK_BIN = 0x004E4942
NORMALIZED_MAX = {5120: 127, 5121: 255, 5122: 32767, 5123: 65535}
SUPPORTED_EXTENSIONS = {
    'KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_mesh_quantization',
    'KHR_materials_transmission', 'KHR_materials_clearcoat', 'KHR_materials_ior', 'KHR_materials_specular',
    'KHR_materials_volume', 'KHR_materials_sheen', 'KHR_materials_emissive_strength', 'KHR_materials_unlit',
    'KHR_texture_transform', 'KHR_lights_punctual', 'KHR_materials_iridescence', 'KHR_materials_anisotropy',
}


class GlbError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code
        self.message = message

    def as_dict(self):
        return {'code': self.code, 'message': self.message}


def _mb(n):
    return f'{n / (1024 * 1024):.1f} MB'


def _kb(n):
    return f'{round(n / 1024)} KB'


def check_size(size):
    if size <= 0:
        raise GlbError('empty', 'The file is empty.')
    if size > MAX_FILE_BYTES:
        raise GlbError('too_large', f'The file is {_mb(size)}. The limit is {_mb(MAX_FILE_BYTES)}. Compress it (Draco or Meshopt) or simplify the model, then upload it again.')


def _chunks(data):
    if len(data) < 12 or data[:4] != GLB_MAGIC:
        raise GlbError('not_glb', 'This is not a GLB file. Export the model as binary glTF (.glb) and upload it again.')
    version, length = struct.unpack_from('<II', data, 4)
    if version != 2:
        raise GlbError('bad_version', f'This GLB is version {version}. Only glTF 2.0 is supported.')
    if length != len(data):
        raise GlbError('truncated', 'The GLB file is incomplete or damaged (its length does not match). Export it again.')
    offset = 12
    json_chunk = None
    bin_chunk = None
    while offset + 8 <= len(data):
        size, kind = struct.unpack_from('<II', data, offset)
        body = data[offset + 8:offset + 8 + size]
        if len(body) != size:
            raise GlbError('truncated', 'The GLB file is incomplete or damaged (a chunk is cut short). Export it again.')
        if kind == CHUNK_JSON and json_chunk is None:
            json_chunk = body
        elif kind == CHUNK_BIN and bin_chunk is None:
            bin_chunk = body
        offset += 8 + size
    if json_chunk is None:
        raise GlbError('no_json', 'The GLB file has no scene description. Export it again.')
    try:
        doc = json.loads(json_chunk.decode('utf-8'))
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise GlbError('bad_json', 'The scene description inside the GLB is damaged. Export it again.')
    if not isinstance(doc, dict):
        raise GlbError('bad_json', 'The scene description inside the GLB is damaged. Export it again.')
    return doc, bin_chunk


def _is_data_uri(uri):
    return isinstance(uri, str) and uri.startswith('data:')


def _check_resources(doc, bin_chunk):
    for i, buf in enumerate(doc.get('buffers') or []):
        uri = buf.get('uri')
        if uri is None:
            if bin_chunk is None:
                raise GlbError('missing_buffer', 'The GLB file has no binary data. Export it again with geometry embedded.')
        elif not _is_data_uri(uri):
            raise GlbError('missing_buffer', f'The model needs a separate file "{uri}" that is not inside the GLB. Export as a single .glb with everything embedded.')
    missing = [img.get('uri') for img in doc.get('images') or [] if img.get('bufferView') is None and not _is_data_uri(img.get('uri'))]
    if missing:
        names = ', '.join(sorted({str(m) for m in missing if m})) or 'unnamed images'
        raise GlbError('missing_textures', f'The model uses texture files that are not inside the GLB: {names}. Export as a single .glb with textures embedded.')
    images = len(doc.get('images') or [])
    for tex in doc.get('textures') or []:
        source = tex.get('source')
        ext = tex.get('extensions') or {}
        sources = [source] + [v.get('source') for v in ext.values() if isinstance(v, dict)]
        if not any(isinstance(s, int) and 0 <= s < images for s in sources):
            raise GlbError('missing_textures', 'A texture in the model points to an image that is missing. Export it again with textures embedded.')
    required = set(doc.get('extensionsRequired') or []) - SUPPORTED_EXTENSIONS
    if required:
        raise GlbError('unsupported', f'The model needs glTF extensions the planner cannot load: {", ".join(sorted(required))}.')


def _triangles(doc):
    accessors = doc.get('accessors') or []
    meshes = doc.get('meshes') or []
    per_mesh = []
    for mesh in meshes:
        total = 0
        for prim in mesh.get('primitives') or []:
            mode = prim.get('mode', 4)
            idx = prim.get('indices')
            if isinstance(idx, int) and 0 <= idx < len(accessors):
                count = accessors[idx].get('count', 0)
            else:
                pos = (prim.get('attributes') or {}).get('POSITION')
                count = accessors[pos].get('count', 0) if isinstance(pos, int) and 0 <= pos < len(accessors) else 0
            if mode == 4:
                total += count // 3
            elif mode in (5, 6):
                total += max(0, count - 2)
        per_mesh.append(total)
    return per_mesh


def _mat_mul(a, b):
    return [sum(a[r * 4 + k] * b[k * 4 + c] for k in range(4)) for r in range(4) for c in range(4)]


def _node_matrix(node):
    m = node.get('matrix')
    if isinstance(m, list) and len(m) == 16:
        return [m[c * 4 + r] for r in range(4) for c in range(4)]
    tx, ty, tz = (node.get('translation') or [0, 0, 0])[:3]
    qx, qy, qz, qw = (node.get('rotation') or [0, 0, 0, 1])[:4]
    sx, sy, sz = (node.get('scale') or [1, 1, 1])[:3]
    rot = [
        1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qz * qw), 2 * (qx * qz + qy * qw),
        2 * (qx * qy + qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * qw),
        2 * (qx * qz - qy * qw), 2 * (qy * qz + qx * qw), 1 - 2 * (qx * qx + qy * qy),
    ]
    return [
        rot[0] * sx, rot[1] * sy, rot[2] * sz, tx,
        rot[3] * sx, rot[4] * sy, rot[5] * sz, ty,
        rot[6] * sx, rot[7] * sy, rot[8] * sz, tz,
        0, 0, 0, 1,
    ]


IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]


def _transform(m, p):
    x, y, z = p
    return (m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11])


def _scene_walk(doc):
    nodes = doc.get('nodes') or []
    scenes = doc.get('scenes') or []
    scene_index = doc.get('scene', 0)
    if scenes and isinstance(scene_index, int) and 0 <= scene_index < len(scenes):
        roots = scenes[scene_index].get('nodes') or []
    else:
        children = {c for n in nodes for c in n.get('children') or []}
        roots = [i for i in range(len(nodes)) if i not in children]
    stack = [(r, IDENTITY, 0) for r in roots if isinstance(r, int) and 0 <= r < len(nodes)]
    while stack:
        index, parent, depth = stack.pop()
        if depth > 64:
            raise GlbError('bad_json', 'The model hierarchy is too deep or loops back on itself.')
        node = nodes[index]
        world = _mat_mul(parent, _node_matrix(node))
        yield node, world
        for c in node.get('children') or []:
            if isinstance(c, int) and 0 <= c < len(nodes):
                stack.append((c, world, depth + 1))


def _bounds(doc, per_mesh):
    accessors = doc.get('accessors') or []
    meshes = doc.get('meshes') or []
    lo = [math.inf] * 3
    hi = [-math.inf] * 3
    triangles = 0
    for node, world in _scene_walk(doc):
        mi = node.get('mesh')
        if not isinstance(mi, int) or not 0 <= mi < len(meshes):
            continue
        triangles += per_mesh[mi]
        for prim in meshes[mi].get('primitives') or []:
            pos = (prim.get('attributes') or {}).get('POSITION')
            if not isinstance(pos, int) or not 0 <= pos < len(accessors):
                continue
            acc = accessors[pos]
            amin, amax = acc.get('min'), acc.get('max')
            if not (isinstance(amin, list) and isinstance(amax, list) and len(amin) >= 3 and len(amax) >= 3):
                raise GlbError('no_bounds', 'The model geometry has no size information (POSITION min/max). Export it again from a standard glTF exporter.')
            unit = NORMALIZED_MAX.get(acc.get('componentType')) if acc.get('normalized') else None
            if unit:
                amin = [max(v / unit, -1.0) for v in amin]
                amax = [max(v / unit, -1.0) for v in amax]
            for corner in ((x, y, z) for x in (amin[0], amax[0]) for y in (amin[1], amax[1]) for z in (amin[2], amax[2])):
                p = _transform(world, corner)
                for k in range(3):
                    lo[k] = min(lo[k], p[k])
                    hi[k] = max(hi[k], p[k])
    if triangles == 0 or lo[0] == math.inf:
        raise GlbError('empty_model', 'The model has no visible geometry.')
    return lo, hi, triangles


def _material_names(doc):
    names = []
    for i, m in enumerate(doc.get('materials') or []):
        name = m.get('name') if isinstance(m, dict) else None
        name = name.strip() if isinstance(name, str) and name.strip() else f'Material {i + 1}'
        if name not in names:
            names.append(name)
    return names


def inspect_glb(data):
    check_size(len(data))
    doc, bin_chunk = _chunks(data)
    _check_resources(doc, bin_chunk)
    lo, hi, triangles = _bounds(doc, _triangles(doc))
    if triangles > MAX_TRIANGLES:
        raise GlbError('too_many_triangles', f'The model has {triangles:,} triangles. The limit is {MAX_TRIANGLES:,}. Simplify it (decimate) and upload it again.')
    size = [round(hi[k] - lo[k], 6) for k in range(3)]
    if max(size) < MIN_EXTENT_M:
        raise GlbError('empty_model', 'The model has no size: all of its geometry sits in one point.')
    warnings = []
    if len(data) > WARN_FILE_BYTES:
        warnings.append({'code': 'large_file', 'message': f'The file is {_kb(len(data))}. Models under {_kb(WARN_FILE_BYTES)} load faster; compress it with Draco or Meshopt if you can.'})
    if triangles > WARN_TRIANGLES:
        warnings.append({'code': 'many_triangles', 'message': f'The model has {triangles:,} triangles. Under {WARN_TRIANGLES:,} keeps the planner fast.'})
    if max(size) > MAX_EXTENT_M or max(size) < 0.01:
        warnings.append({'code': 'units', 'message': f'The model is {max(size):g} units across, so it was probably not exported in metres. It will still be scaled to the real size you enter.'})
    return {
        'file_size': len(data),
        'triangles': triangles,
        'bbox_m': size,
        'textures': len(doc.get('images') or []),
        'materials': _material_names(doc),
        'compression': sorted(set(doc.get('extensionsUsed') or []) & {'KHR_draco_mesh_compression', 'EXT_meshopt_compression'}),
        'warnings': warnings,
    }


def proportion_warnings(bbox_m, width_mm, height_mm, depth_mm):
    real = [width_mm, height_mm, depth_mm]
    pairs = [(b, r) for b, r in zip(bbox_m, real) if b > MIN_EXTENT_M and r > 0]
    if len(pairs) < 2:
        return []
    ratios = [r / (b * 1000) for b, r in pairs]
    mean = sum(ratios) / len(ratios)
    if all(abs(x / mean - 1) <= PROPORTION_TOLERANCE for x in ratios):
        return []
    w, h, d = (round(v * 1000) for v in bbox_m)
    return [{'code': 'proportions', 'message': f'The model is shaped {w} x {h} x {d} (width x height x depth) but the real size is {width_mm} x {height_mm} x {depth_mm} mm, so it will be stretched by more than {round(PROPORTION_TOLERANCE * 100)}%. Check the size or the model.'}]
