import base64
import json
import struct

PNG_1PX = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==')


def _pad(data, fill=b'\x00'):
    return data + fill * ((4 - len(data) % 4) % 4)


def box_glb(size=(0.3, 0.4, 0.3), texture=None, triangle_count=None, node=None, external_buffer=False):
    w, h, d = size
    xs, zs = (-w / 2, w / 2), (-d / 2, d / 2)
    verts = [(x, y, z) for y in (0.0, h) for z in zs for x in xs]
    faces = [
        (0, 1, 3), (0, 3, 2), (4, 6, 7), (4, 7, 5), (0, 4, 5), (0, 5, 1),
        (2, 3, 7), (2, 7, 6), (0, 2, 6), (0, 6, 4), (1, 5, 7), (1, 7, 3),
    ]
    positions = b''.join(struct.pack('<fff', *v) for v in verts)
    indices = _pad(b''.join(struct.pack('<HHH', *f) for f in faces))
    image = PNG_1PX if texture == 'embedded' else b''
    binary = positions + indices + _pad(image)
    views = [
        {'buffer': 0, 'byteOffset': 0, 'byteLength': len(positions)},
        {'buffer': 0, 'byteOffset': len(positions), 'byteLength': 36 * 2},
    ]
    index_count = 3 * triangle_count if triangle_count else 36
    doc = {
        'asset': {'version': '2.0', 'generator': 'woodcalc-test'},
        'scene': 0,
        'scenes': [{'nodes': [0]}],
        'nodes': [{'mesh': 0, **(node or {})}],
        'meshes': [{'primitives': [{'attributes': {'POSITION': 0}, 'indices': 1, 'material': 0}]}],
        'materials': [{'pbrMetallicRoughness': {'baseColorFactor': [0.8, 0.8, 0.8, 1], 'metallicFactor': 0, 'roughnessFactor': 0.6}}],
        'accessors': [
            {'bufferView': 0, 'componentType': 5126, 'count': 8, 'type': 'VEC3', 'min': [-w / 2, 0, -d / 2], 'max': [w / 2, h, d / 2]},
            {'bufferView': 1, 'componentType': 5123, 'count': index_count, 'type': 'SCALAR'},
        ],
        'bufferViews': views,
        'buffers': [{'byteLength': len(binary)} if not external_buffer else {'byteLength': len(binary), 'uri': 'model.bin'}],
    }
    if texture:
        doc['materials'][0]['pbrMetallicRoughness']['baseColorTexture'] = {'index': 0}
        doc['textures'] = [{'source': 0}]
        if texture == 'embedded':
            views.append({'buffer': 0, 'byteOffset': len(positions) + len(indices), 'byteLength': len(image)})
            doc['images'] = [{'bufferView': 2, 'mimeType': 'image/png'}]
        else:
            doc['images'] = [{'uri': 'wood.png'}]
    body = _pad(json.dumps(doc, separators=(',', ':')).encode(), b' ')
    chunks = struct.pack('<II', len(body), 0x4E4F534A) + body
    if not external_buffer:
        chunks += struct.pack('<II', len(binary), 0x004E4942) + binary
    return b'glTF' + struct.pack('<II', 2, 12 + len(chunks)) + chunks
