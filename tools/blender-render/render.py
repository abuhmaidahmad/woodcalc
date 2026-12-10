import argparse
import math
import os
import sys
import time
import json
import urllib.request

import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
ASSETS = os.path.join(HERE, "assets")
HDRI_NAME = "kloofendal_48d_partly_cloudy_puresky_2k.hdr"
HDRI_URL = "https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/" + HDRI_NAME
HDRI_FALLBACK = os.path.join(REPO, "woodcalc_frontend", "public", "lebombo_1k.hdr")


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser(prog="render.py")
    p.add_argument("input")
    p.add_argument("output")
    p.add_argument("--samples", type=int, default=64)
    p.add_argument("--noise-threshold", type=float, default=0.05)
    p.add_argument("--width", type=int, default=1920)
    p.add_argument("--height", type=int, default=1080)
    p.add_argument("--lens", type=float, default=35.0)
    p.add_argument("--hdri", default=None)
    p.add_argument("--hdri-strength", type=float, default=1.0)
    p.add_argument("--exposure", type=float, default=0.3)
    p.add_argument("--device", choices=["auto", "cpu", "gpu"], default="auto")
    p.add_argument("--save-blend", default=None)
    p.add_argument("--camera", default=None)
    p.add_argument("--target", default=None)
    p.add_argument("--eye-height", type=float, default=1.55)
    p.add_argument("--floor-texture", default="auto")
    p.add_argument("--wall-texture", default="auto")
    p.add_argument("--texture-res", default="2k")
    return p.parse_args(argv)


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_rgba(h, fallback=(0.8, 0.8, 0.8)):
    if not h or not isinstance(h, str) or len(h) != 7:
        return (*fallback, 1.0)
    return tuple(srgb_to_linear(int(h[i:i + 2], 16) / 255.0) for i in (1, 3, 5)) + (1.0,)


def luminance(rgba):
    return 0.2126 * rgba[0] + 0.7152 * rgba[1] + 0.0722 * rgba[2]


def wc_of(idblock):
    v = idblock.get("wc")
    if v is None:
        return None
    return v.to_dict() if hasattr(v, "to_dict") else dict(v)


def to_blender(v):
    return Vector((v[0], -v[2], v[1]))


def import_glb(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    meta = None
    for o in bpy.data.objects:
        if o.name.startswith("woodcalc_meta"):
            meta = wc_of(o)
    return meta or {}


def upstream(node, seen):
    if node in seen:
        return
    seen.add(node)
    for inp in node.inputs:
        for link in inp.links:
            upstream(link.from_node, seen)


def rebuild_material(mat, wc):
    nt = mat.node_tree
    old = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    base_socket = None
    keep = set()
    if old is not None and old.inputs["Base Color"].is_linked:
        base_socket = old.inputs["Base Color"].links[0].from_socket
        upstream(base_socket.node, keep)
    for n in list(nt.nodes):
        if n not in keep:
            nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (600, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (300, 0)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    i = bsdf.inputs
    kind = wc.get("kind", "matt")
    color = hex_rgba(wc.get("color"))
    rough = wc.get("roughness")
    rough = 0.5 if rough is None else float(rough)
    metal = float(wc.get("metalness") or 0.0)
    i["Base Color"].default_value = color
    i["Roughness"].default_value = rough
    i["Metallic"].default_value = metal
    if base_socket is not None:
        nt.links.new(base_socket, i["Base Color"])
    if wc.get("clearcoat"):
        i["Coat Weight"].default_value = float(wc["clearcoat"])
        i["Coat Roughness"].default_value = float(wc.get("clearcoatRoughness") or 0.03)

    if kind == "floor":
        i["Roughness"].default_value = 0.16
        i["Coat Weight"].default_value = 0.6
        i["Coat Roughness"].default_value = 0.04
    elif kind == "wall":
        i["Roughness"].default_value = 0.9
        i["Specular IOR Level"].default_value = 0.25
    elif kind == "gloss":
        i["Roughness"].default_value = 0.25
        i["Metallic"].default_value = 0.0
        i["Coat Weight"].default_value = 1.0
        i["Coat Roughness"].default_value = 0.02
        i["Coat IOR"].default_value = 1.5
    elif kind in ("metal", "stainless", "led_channel"):
        i["Metallic"].default_value = 1.0
        if luminance(color) > 0.2:
            i["Base Color"].default_value = (0.78, 0.78, 0.77, 1.0)
            i["Roughness"].default_value = 0.22 if kind != "led_channel" else 0.35
            i["Anisotropic"].default_value = 0.6
        else:
            i["Roughness"].default_value = max(rough, 0.25)
        i["Coat Weight"].default_value = 0.0
    elif kind == "hob":
        i["Base Color"].default_value = (0.006, 0.006, 0.007, 1.0)
        i["Metallic"].default_value = 0.0
        i["Roughness"].default_value = 0.04
        i["Coat Weight"].default_value = 0.0
    elif kind == "glass":
        clear = float(wc.get("transmission") or 0) >= 0.5 or float(wc.get("opacity", 1)) < 0.5
        if not clear:
            i["Base Color"].default_value = (0.004, 0.004, 0.004, 1.0)
            i["Roughness"].default_value = 0.03
            i["Metallic"].default_value = 0.0
        else:
            i["Base Color"].default_value = (0.95, 0.98, 0.98, 1.0)
            i["Transmission Weight"].default_value = 1.0
            i["Roughness"].default_value = 0.02
            i["IOR"].default_value = 1.5
            i["Metallic"].default_value = 0.0
    elif kind == "worktop":
        i["Roughness"].default_value = min(rough, 0.25)
        i["Coat Weight"].default_value = max(float(wc.get("clearcoat") or 0.0), 0.4)
        i["Coat Roughness"].default_value = 0.06
    elif kind in ("led_lens", "spot_lens", "emissive"):
        em = hex_rgba(wc.get("emissive") or wc.get("color"))
        i["Emission Color"].default_value = em
        strength = {"led_lens": 12.0, "spot_lens": 25.0}.get(kind, 2.0 * float(wc.get("emissiveIntensity") or 1.0))
        i["Emission Strength"].default_value = strength
        i["Base Color"].default_value = (0.9, 0.88, 0.85, 1.0)
        i["Roughness"].default_value = 0.6
        i["Metallic"].default_value = 0.0
    elif kind == "sink_composite":
        i["Roughness"].default_value = max(rough, 0.35)
    if wc.get("opacity", 1) < 0.99 and kind != "glass":
        i["Alpha"].default_value = float(wc["opacity"])
    return kind


def rebuild_materials():
    counts = {}
    for mat in bpy.data.materials:
        wc = wc_of(mat)
        if not wc or not mat.use_nodes:
            continue
        kind = rebuild_material(mat, wc)
        counts[kind] = counts.get(kind, 0) + 1
    return counts


def kelvin_rgb(hexcolor):
    c = hex_rgba(hexcolor, (1.0, 0.85, 0.7))
    m = max(c[:3])
    return tuple(v / m for v in c[:3])


def convert_lights():
    made = {"led": 0, "spot": 0}
    for o in list(bpy.data.objects):
        wc = wc_of(o) if o.type == "EMPTY" else None
        if not wc or "light" not in wc:
            continue
        M = o.matrix_world.to_3x3().normalized()
        loc = o.matrix_world.translation.copy()
        if wc["light"] == "led_light":
            x = (M @ Vector((1, 0, 0))).normalized()
            y = (M @ Vector((0, 0, 1))).normalized()
            z = (M @ Vector((0, -1, 0))).normalized()
            w, h = float(wc.get("width") or 0.015), float(wc.get("height") or 0.5)
            data = bpy.data.lights.new("led_strip", "AREA")
            data.shape = "RECTANGLE"
            data.size, data.size_y = w, h
            data.color = kelvin_rgb(wc.get("color"))
            data.energy = 9.0 * max(w, h)
            data.spread = math.radians(120)
            ob = bpy.data.objects.new("led_strip", data)
            ob.matrix_world = Matrix.Translation(loc - z * 0.0015) @ Matrix((x, y, z)).transposed().to_4x4()
            bpy.context.scene.collection.objects.link(ob)
            made["led"] += 1
        elif wc["light"] == "spot_light":
            data = bpy.data.lights.new("ceiling_spot", "SPOT")
            data.energy = 45.0
            data.spot_size = math.radians(95)
            data.spot_blend = 0.6
            data.shadow_soft_size = 0.04
            data.color = kelvin_rgb(wc.get("color"))
            ob = bpy.data.objects.new("ceiling_spot", data)
            ob.location = loc - Vector((0, 0, 0.02))
            bpy.context.scene.collection.objects.link(ob)
            made["spot"] += 1
    return made


def separate_worktops():
    k = 0
    for o in bpy.data.objects:
        if o.type == "MESH" and (wc_of(o) or {}).get("part") == "worktop":
            k += 1
            o.location.z += 0.0003 * (k % 7)
    return k


def hide_window_panes():
    n = 0
    for o in bpy.data.objects:
        if o.type == "MESH" and any(s.material and s.material.name.startswith("window_sky") for s in o.material_slots):
            o.hide_render = True
            n += 1
    return n


def room_bounds(meta):
    if meta.get("roomMin") and meta.get("roomMax"):
        a, b = to_blender(meta["roomMin"]), to_blender(meta["roomMax"])
        return Vector((min(a.x, b.x), min(a.y, b.y), 0.0)), Vector((max(a.x, b.x), max(a.y, b.y), max(a.z, b.z)))
    return world_bbox([o for o in bpy.data.objects if o.type == "MESH"])


def world_bbox(objs):
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        for c in o.bound_box:
            p = o.matrix_world @ Vector(c)
            lo = Vector((min(lo.x, p.x), min(lo.y, p.y), min(lo.z, p.z)))
            hi = Vector((max(hi.x, p.x), max(hi.y, p.y), max(hi.z, p.z)))
    return lo, hi


def add_ceiling(lo, hi, height):
    mesh = bpy.data.meshes.new("ceiling")
    z = height
    mesh.from_pydata([(lo.x, lo.y, z), (hi.x, lo.y, z), (hi.x, hi.y, z), (lo.x, hi.y, z)], [], [(0, 3, 2, 1)])
    ob = bpy.data.objects.new("ceiling", mesh)
    mat = bpy.data.materials.new("ceiling")
    mat.use_nodes = True
    b = mat.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.86, 0.85, 0.83, 1.0)
    b.inputs["Roughness"].default_value = 0.92
    mesh.materials.append(mat)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def cabinet_objects():
    out = []
    for o in bpy.data.objects:
        if o.type != "MESH" or o.hide_render:
            continue
        wc = wc_of(o)
        if wc and wc.get("cabinet"):
            out.append(o)
    return out


def wall_objects():
    return [o for o in bpy.data.objects if o.type == "MESH" and (wc_of(o) or {}).get("part") == "wall"]


def window_normal(room_lo, room_hi):
    center = (room_lo + room_hi) / 2
    for o in bpy.data.objects:
        if o.type == "MESH" and any(s.material and s.material.name.startswith("window_sky") for s in o.material_slots):
            p = o.matrix_world.translation
            d = Vector((p.x - center.x, p.y - center.y, 0))
            if d.length > 1e-3:
                return d.normalized()
    return None


def cabinet_groups():
    groups = {}
    for o in cabinet_objects():
        groups.setdefault(wc_of(o)["cabinet"], []).append(o)
    return {k: world_bbox(v) for k, v in groups.items()}


def parse_vec(text, n):
    vals = [float(v) for v in text.split(",")]
    if len(vals) < n:
        raise SystemExit(f"expected {n} comma-separated numbers, got {text!r}")
    return vals


def setup_camera(lens, aspect, room_lo, room_hi, cab_lo, cab_hi, eye_z=1.55, camera=None, target_override=None):
    cam_data = bpy.data.cameras.new("camera")
    cam_data.lens = lens
    cam_data.sensor_width = 36.0
    cam_data.sensor_fit = "HORIZONTAL"
    cam = bpy.data.objects.new("camera", cam_data)
    bpy.context.scene.collection.objects.link(cam)
    bpy.context.scene.camera = cam
    target = Vector(((cab_lo.x + cab_hi.x) / 2, (cab_lo.y + cab_hi.y) / 2, cab_hi.z * 0.5))
    if target_override:
        target = Vector(parse_vec(target_override, 3)[:3])
    inset = 0.25
    half_h = math.atan(18.0 / lens)
    half_v = math.atan(math.tan(half_h) / aspect)
    pts = [Vector((x, y, z)) for x in (cab_lo.x, cab_hi.x) for y in (cab_lo.y, cab_hi.y) for z in (0.0, cab_hi.z)]
    pts += [Vector(((cab_lo.x + cab_hi.x) / 2, y, z)) for y in (cab_lo.y, cab_hi.y) for z in (0.0, cab_hi.z)]
    pts += [Vector((x, (cab_lo.y + cab_hi.y) / 2, z)) for x in (cab_lo.x, cab_hi.x) for z in (0.0, cab_hi.z)]

    def coverage(pos):
        fwd = (target - pos).normalized()
        right = fwd.cross(Vector((0, 0, 1))).normalized()
        up = right.cross(fwd)
        seen = 0
        for p in pts:
            v = p - pos
            d = v.dot(fwd)
            if d > 0.1 and abs(math.atan2(v.dot(right), d)) <= half_h and abs(math.atan2(v.dot(up), d)) <= half_v:
                seen += 1
        return seen / len(pts)

    footprints = []
    for o in cabinet_objects():
        lo, hi = world_bbox([o])
        if hi.z - lo.z > 0.05 and lo.z < 1.8:
            footprints.append((lo.x - 0.6, lo.y - 0.6, hi.x + 0.6, hi.y + 0.6))
    room_c = Vector(((room_lo.x + room_hi.x) / 2, (room_lo.y + room_hi.y) / 2, 0))
    main = Vector((target.x - room_c.x, target.y - room_c.y, 0))
    main = main.normalized() if main.length > 0.05 else Vector((0, 1, 0))
    diag = (room_hi - room_lo).xy.length

    depsgraph = bpy.context.evaluated_depsgraph_get()
    groups = cabinet_groups()
    samples = []
    for lo, hi in groups.values():
        c = (lo + hi) / 2
        samples.append((c, lo, hi))
        samples.append((Vector((c.x, c.y, c.z + (hi.z - lo.z) * 0.3)), lo, hi))

    def in_frustum(pos, fwd, right, up, p):
        v = p - pos
        d = v.dot(fwd)
        return d > 0.1 and abs(math.atan2(v.dot(right), d)) <= half_h * 0.95 and abs(math.atan2(v.dot(up), d)) <= half_v * 0.95

    def visibility(pos):
        if not samples:
            return 0.0
        fwd = (target - pos).normalized()
        right = fwd.cross(Vector((0, 0, 1))).normalized()
        up = right.cross(fwd)
        seen = 0
        for p, lo, hi in samples:
            if not in_frustum(pos, fwd, right, up, p):
                continue
            v = p - pos
            hit, loc, *_ = bpy.context.scene.ray_cast(depsgraph, pos, v.normalized(), distance=v.length + 0.05)
            m = 0.03
            if not hit or (lo.x - m <= loc.x <= hi.x + m and lo.y - m <= loc.y <= hi.y + m and lo.z - m <= loc.z <= hi.z + m):
                seen += 1
        return seen / len(samples)

    def score(c):
        flat = Vector((target.x - c.x, target.y - c.y, 0))
        ang = math.degrees(flat.angle(main)) if flat.length > 0.1 else 90.0
        three_q = max(0.0, 1.0 - abs(ang - 35.0) / 35.0)
        return 1.5 * visibility(c) + 0.5 * coverage(c) + 0.2 * three_q + 0.4 * min(flat.length / diag, 1.0)

    candidates = []
    step = 0.2
    nx = max(1, int((room_hi.x - room_lo.x - 2 * inset) / step))
    ny = max(1, int((room_hi.y - room_lo.y - 2 * inset) / step))
    for ix in range(nx + 1):
        for iy in range(ny + 1):
            c = Vector((room_lo.x + inset + ix * step, room_lo.y + inset + iy * step, eye_z))
            if any(f[0] <= c.x <= f[2] and f[1] <= c.y <= f[3] for f in footprints):
                continue
            candidates.append(c)
    if camera:
        v = parse_vec(camera, 2)
        pos = Vector((v[0], v[1], v[2] if len(v) > 2 else eye_z))
        vis = visibility(pos)
    elif candidates:
        scored = sorted(((score(c), c) for c in candidates), key=lambda t: t[0], reverse=True)
        pos = scored[0][1]
        vis = visibility(pos)
    else:
        pos = Vector((room_c.x, room_c.y, eye_z)) - main * 2
        vis = visibility(pos)
    cam.location = pos
    look = Vector((target.x - pos.x, target.y - pos.y, 0)).normalized()
    cam.rotation_euler = (math.pi / 2, 0.0, math.atan2(look.y, look.x) - math.pi / 2)
    d = Vector((target.x - pos.x, target.y - pos.y, 0)).length
    sensor_h = 36.0 / aspect
    cam_data.shift_y = max(-0.3, min(0.3, (target.z - pos.z) / d * lens / sensor_h))
    hidden = 0
    center = (room_lo + room_hi) / 2
    for w in wall_objects():
        lo, hi = world_bbox([w])
        wc = (lo + hi) / 2
        thin_x = (hi.x - lo.x) < (hi.y - lo.y)
        inward = Vector((center.x - wc.x, 0, 0)) if thin_x else Vector((0, center.y - wc.y, 0))
        if inward.length < 1e-6:
            continue
        if (pos - wc).dot(inward.normalized()) < 0:
            w.visible_camera = False
            hidden += 1
    return cam, hidden, vis, target


def find_hdri(path):
    if path:
        return path
    cached = os.path.join(ASSETS, HDRI_NAME)
    if os.path.exists(cached):
        return cached
    try:
        os.makedirs(ASSETS, exist_ok=True)
        tmp = cached + ".part"
        urllib.request.urlretrieve(HDRI_URL, tmp)
        os.replace(tmp, cached)
        return cached
    except Exception as e:
        print(f"[render] Poly Haven download failed ({e}); using {HDRI_FALLBACK}")
        return HDRI_FALLBACK


PH_API = "https://api.polyhaven.com"
PH_HEADERS = {"User-Agent": "woodcalc-blender-render/0.1"}
FLOOR_TILES = {
    "white_large": {"color": "#f0eee9", "ids": ["large_floor_tiles_02", "floor_tiles_06"], "keywords": ["tiles"],
                    "detail": 0.25, "rough": (0.04, 0.14), "normal": 0.15, "coat": 0.7},
    "marble": {"color": "#e8e0d8", "ids": ["marble_01", "marble_tiles"], "keywords": ["marble"],
               "detail": 0.9, "rough": (0.03, 0.12), "normal": 0.1, "coat": 0.7},
    "dark_slate": {"color": "#3a3a3a", "ids": ["slate_floor", "floor_tiles_06"], "keywords": ["slate", "tiles"],
                   "detail": 0.8, "rough": (0.3, 0.6), "normal": 0.6, "coat": 0.15},
    "wood_parquet": {"color": "#c8a96e", "ids": ["herringbone_parquet", "laminate_floor_02", "wood_floor_deck"], "keywords": ["parquet", "wood"],
                     "detail": 1.0, "rough": (0.2, 0.45), "normal": 0.4, "coat": 0.35},
    "terracotta": {"color": "#c4703a", "ids": ["floor_tiles_02", "terracotta_tiles"], "keywords": ["terracotta", "tiles"],
                   "detail": 0.8, "rough": (0.45, 0.75), "normal": 0.5, "coat": 0.0},
    "concrete": {"color": "#9e9e9e", "ids": ["concrete_floor_02", "concrete_floor_worn_001"], "keywords": ["concrete"],
                 "detail": 0.7, "rough": (0.35, 0.65), "normal": 0.4, "coat": 0.2},
}
WALL_FINISHES = {
    "plaster_white": {"color": "#efebe5", "ids": ["painted_plaster_wall", "white_plaster_02"], "keywords": ["plaster"],
                      "detail": 0.35, "rough": (0.75, 0.95), "normal": 0.25},
    "paint_warm_grey": {"color": "#cbc4ba", "ids": ["painted_plaster_wall", "white_plaster_02"], "keywords": ["plaster"],
                        "detail": 0.3, "rough": (0.7, 0.9), "normal": 0.2},
    "concrete": {"color": "#b8b4ad", "ids": ["concrete_wall_008", "concrete_wall_004"], "keywords": ["concrete"],
                 "detail": 0.8, "rough": (0.6, 0.9), "normal": 0.5},
    "brick_white": {"color": "#ebe7e1", "ids": ["painted_brick", "white_brick_wall"], "keywords": ["brick"],
                    "detail": 0.45, "rough": (0.7, 0.95), "normal": 0.8},
    "brick_red": {"color": "#a05a45", "ids": ["red_brick_03", "brick_wall_02"], "keywords": ["brick"],
                  "detail": 1.0, "rough": (0.7, 0.95), "normal": 0.8},
    "tiles_white": {"color": "#f4f3f0", "ids": ["white_tiles", "tiles_white"], "keywords": ["tiles"],
                    "detail": 0.4, "rough": (0.05, 0.25), "normal": 0.5},
}
TEXTURE_MAPS = {"diff": "Diffuse", "rough": "Rough", "nor_gl": "nor_gl"}


def ph_json(path):
    req = urllib.request.Request(PH_API + path, headers=PH_HEADERS)
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def ph_download(url, dest):
    req = urllib.request.Request(url, headers=PH_HEADERS)
    tmp = dest + ".part"
    with urllib.request.urlopen(req, timeout=120) as r, open(tmp, "wb") as f:
        f.write(r.read())
    os.replace(tmp, dest)


def ph_texture(asset_id, res):
    folder = os.path.join(ASSETS, "textures", asset_id)
    meta_path = os.path.join(folder, "meta.json")
    if os.path.exists(meta_path):
        with open(meta_path) as f:
            return json.load(f)
    files = ph_json(f"/files/{asset_id}")
    info = ph_json(f"/info/{asset_id}")
    os.makedirs(folder, exist_ok=True)
    meta = {"id": asset_id, "dimensions_mm": info.get("dimensions") or [2000, 2000], "maps": {}}
    for key, api_key in TEXTURE_MAPS.items():
        entry = files.get(api_key, {}).get(res, {})
        url = (entry.get("jpg") or entry.get("png") or {}).get("url")
        if not url:
            continue
        dest = os.path.join(folder, f"{asset_id}_{key}_{res}{os.path.splitext(url)[1]}")
        ph_download(url, dest)
        meta["maps"][key] = dest
    if "diff" not in meta["maps"]:
        raise RuntimeError(f"{asset_id} has no diffuse map at {res}")
    with open(meta_path, "w") as f:
        json.dump(meta, f)
    return meta


def ph_search(category, keywords):
    assets = ph_json(f"/assets?t=textures&c={category}")
    for kw in keywords:
        for asset_id, a in assets.items():
            words = " ".join([asset_id, a.get("name", "")] + a.get("tags", []) + a.get("categories", [])).lower()
            if kw in words:
                return asset_id
    return None


def resolve_texture(choice, candidates, category, keywords, res):
    if choice == "none":
        return None, "disabled"
    ids = [choice] if choice != "auto" else list(candidates)
    errors = []
    for asset_id in ids:
        try:
            return ph_texture(asset_id, res), asset_id
        except Exception as e:
            errors.append(f"{asset_id}: {e}")
    if choice == "auto":
        try:
            found = ph_search(category, keywords)
            if found:
                return ph_texture(found, res), found
        except Exception as e:
            errors.append(f"search {category}: {e}")
    print("[render] texture unavailable (" + "; ".join(errors) + ")")
    return None, "unavailable"


def nearest_floor_tile(hexcolor):
    c = hex_rgba(hexcolor)
    def dist(item):
        t = hex_rgba(item[1]["color"])
        return sum((a - b) ** 2 for a, b in zip(c[:3], t[:3]))
    return min(FLOOR_TILES.items(), key=dist)[0]


def image_mean(img):
    w, h = img.size
    px = np.empty(w * h * img.channels, dtype=np.float32)
    img.pixels.foreach_get(px)
    rgb = px.reshape(-1, img.channels)[:, :3]
    if not img.is_float and img.colorspace_settings.name.lower().startswith("srgb"):
        rgb = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    return max(float(rgb.mean()), 1e-3)


def texture_material(mat, tex, size_m, detail, rough_range, normal_strength, box, base_color=None):
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    base = tuple(bsdf.inputs["Base Color"].default_value) if base_color is None else base_color
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (1.0 / size_m[0], 1.0 / size_m[1], 1.0 / size_m[0])
    if box:
        coords = nt.nodes.new("ShaderNodeTexCoord")
        nt.links.new(coords.outputs["Object"], mapping.inputs["Vector"])
    else:
        geo = nt.nodes.new("ShaderNodeNewGeometry")
        nt.links.new(geo.outputs["Position"], mapping.inputs["Vector"])

    def image(path, non_color):
        node = nt.nodes.new("ShaderNodeTexImage")
        node.image = bpy.data.images.load(path, check_existing=True)
        if non_color:
            node.image.colorspace_settings.name = "Non-Color"
        if box:
            node.projection = "BOX"
            node.projection_blend = 0.15
        nt.links.new(mapping.outputs["Vector"], node.inputs["Vector"])
        return node

    diff = image(tex["maps"]["diff"], False)
    scale = nt.nodes.new("ShaderNodeVectorMath")
    scale.operation = "SCALE"
    scale.inputs["Scale"].default_value = 1.0 / image_mean(diff.image)
    nt.links.new(diff.outputs["Color"], scale.inputs[0])
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = detail
    mix.inputs["A"].default_value = base
    nt.links.new(scale.outputs["Vector"], mix.inputs["B"])
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    if "rough" in tex["maps"]:
        rough = image(tex["maps"]["rough"], True)
        rng = nt.nodes.new("ShaderNodeMapRange")
        rng.inputs["To Min"].default_value = rough_range[0]
        rng.inputs["To Max"].default_value = rough_range[1]
        nt.links.new(rough.outputs["Color"], rng.inputs["Value"])
        nt.links.new(rng.outputs["Result"], bsdf.inputs["Roughness"])
    if "nor_gl" in tex["maps"] and normal_strength > 0:
        nor = image(tex["maps"]["nor_gl"], True)
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = normal_strength
        nt.links.new(nor.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])


def apply_surface_textures(args, meta):
    used = {}
    floors = [m for m in bpy.data.materials if (wc_of(m) or {}).get("kind") == "floor"]
    walls = [m for m in bpy.data.materials if (wc_of(m) or {}).get("kind") == "wall"]
    if floors:
        tile = meta.get("floorTile")
        if tile not in FLOOR_TILES:
            tile = nearest_floor_tile(wc_of(floors[0]).get("color"))
        p = FLOOR_TILES[tile]
        tex, name = resolve_texture(args.floor_texture, p["ids"], "floor", p["keywords"], args.texture_res)
        used["floor"] = f"{tile}->{name}"
        for m in floors:
            b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
            b.inputs["Coat Weight"].default_value = p["coat"]
            if tex:
                dims = [d / 1000.0 for d in tex["dimensions_mm"][:2]]
                texture_material(m, tex, dims, p["detail"], p["rough"], p["normal"], False)
    if walls:
        finish = meta.get("wallFinish") if meta.get("wallFinish") in WALL_FINISHES else "plaster_white"
        p = WALL_FINISHES[finish]
        tex, name = resolve_texture(args.wall_texture, p["ids"], "wall", p["keywords"], args.texture_res)
        used["wall"] = f"{finish}->{name}"
        color = hex_rgba(p["color"])
        for m in walls:
            b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
            b.inputs["Base Color"].default_value = color
            if tex:
                dims = [d / 1000.0 for d in tex["dimensions_mm"][:2]]
                texture_material(m, tex, dims, p["detail"], p["rough"], p["normal"], True, color)
    return used


def sun_direction(img):
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    lum = px.reshape(h, w, 4)[:, :, :3].sum(axis=2)
    y, x = np.unravel_index(np.argmax(lum), lum.shape)
    u, v = (x + 0.5) / w, (y + 0.5) / h
    phi = (u - 0.5) * 2 * math.pi
    theta = (v - 0.5) * math.pi
    return phi, theta


def setup_world(hdri_path, strength, win_n):
    world = bpy.data.worlds.new("world")
    bpy.context.scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    bg = nt.nodes.new("ShaderNodeBackground")
    out = nt.nodes.new("ShaderNodeOutputWorld")
    env.image = bpy.data.images.load(hdri_path)
    bg.inputs["Strength"].default_value = strength
    nt.links.new(coord.outputs["Generated"], mapping.inputs["Vector"])
    nt.links.new(mapping.outputs["Vector"], env.inputs["Vector"])
    nt.links.new(env.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])
    rot = 0.0
    elev = None
    if win_n is not None:
        phi, theta = sun_direction(env.image)
        elev = math.degrees(theta)
        want = math.atan2(win_n.y, win_n.x)
        rot = -phi - want - math.pi * 0.15
    mapping.inputs["Rotation"].default_value = (0.0, 0.0, rot)
    return rot, elev


def setup_render(args):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    cy = sc.cycles
    device = "CPU"
    if args.device in ("auto", "gpu"):
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for backend in ("METAL", "OPTIX", "CUDA", "HIP", "ONEAPI"):
            try:
                prefs.compute_device_type = backend
                prefs.refresh_devices()
            except TypeError:
                continue
            gpus = [d for d in prefs.devices if d.type != "CPU"]
            if gpus:
                for d in prefs.devices:
                    d.use = d.type != "CPU"
                device = f"GPU ({backend}: {', '.join(d.name for d in gpus)})"
                cy.device = "GPU"
                break
    if device == "CPU":
        cy.device = "CPU"
    cy.samples = args.samples
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = args.noise_threshold
    cy.use_denoising = True
    cy.denoiser = "OPENIMAGEDENOISE"
    cy.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    cy.max_bounces = 6
    cy.diffuse_bounces = 3
    cy.glossy_bounces = 3
    cy.transmission_bounces = 8
    cy.caustics_reflective = False
    cy.caustics_refractive = False
    cy.sample_clamp_indirect = 8.0
    cy.light_sampling_threshold = 0.01
    sc.render.resolution_x = args.width
    sc.render.resolution_y = args.height
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGB"
    sc.render.image_settings.color_depth = "8"
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Base Contrast"
    sc.view_settings.exposure = args.exposure
    return device


def setup_grading():
    sc = bpy.context.scene
    sc.use_nodes = True
    nt = sc.node_tree
    nt.nodes.clear()
    rl = nt.nodes.new("CompositorNodeRLayers")
    glare = nt.nodes.new("CompositorNodeGlare")
    glare.glare_type = "FOG_GLOW"
    glare.quality = "HIGH"
    glare.mix = -0.92
    glare.threshold = 1.2
    glare.size = 7
    bal = nt.nodes.new("CompositorNodeColorBalance")
    bal.correction_method = "LIFT_GAMMA_GAIN"
    bal.lift = (0.995, 1.0, 1.01)
    bal.gamma = (0.99, 1.0, 1.02)
    bal.gain = (0.98, 1.0, 1.03)
    curve = nt.nodes.new("CompositorNodeCurveRGB")
    c = curve.mapping.curves[3]
    c.points.new(0.25, 0.23)
    c.points.new(0.75, 0.77)
    curve.mapping.update()
    hs = nt.nodes.new("CompositorNodeHueSat")
    hs.inputs["Saturation"].default_value = 1.06
    comp = nt.nodes.new("CompositorNodeComposite")
    nt.links.new(rl.outputs["Image"], glare.inputs["Image"])
    nt.links.new(glare.outputs["Image"], bal.inputs["Image"])
    nt.links.new(bal.outputs["Image"], curve.inputs["Image"])
    nt.links.new(curve.outputs["Image"], hs.inputs["Image"])
    nt.links.new(hs.outputs["Image"], comp.inputs["Image"])


def main():
    args = parse_args()
    t0 = time.time()
    meta = import_glb(os.path.abspath(args.input))
    t_import = time.time() - t0
    kinds = rebuild_materials()
    surfaces = apply_surface_textures(args, meta)
    panes = hide_window_panes()
    worktops = separate_worktops()
    lights = convert_lights()
    room_lo, room_hi = room_bounds(meta)
    ceiling_h = float(meta.get("ceilingHeightM") or (room_hi.z or 2.8))
    add_ceiling(room_lo, room_hi, ceiling_h)
    cabs = cabinet_objects()
    cab_lo, cab_hi = world_bbox(cabs) if cabs else (room_lo, room_hi)
    cam, hidden_walls, cam_vis, cam_target = setup_camera(args.lens, args.width / args.height, room_lo, room_hi, cab_lo, cab_hi,
                                                          args.eye_height, args.camera, args.target)
    hdri = find_hdri(args.hdri)
    rot, sun_elev = setup_world(hdri, args.hdri_strength, window_normal(room_lo, room_hi))
    device = setup_render(args)
    setup_grading()
    if args.save_blend:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(args.save_blend))
    bpy.context.scene.render.filepath = os.path.abspath(args.output)
    t1 = time.time()
    bpy.ops.render.render(write_still=True)
    t_render = time.time() - t1
    report = {
        "blender": bpy.app.version_string,
        "device": device,
        "samples": args.samples,
        "noise_threshold": args.noise_threshold,
        "resolution": f"{args.width}x{args.height}",
        "lens_mm": args.lens,
        "hdri": os.path.basename(hdri),
        "surfaces": surfaces,
        "hdri_rotation_deg": round(math.degrees(rot), 1),
        "sun_elevation_deg": None if sun_elev is None else round(sun_elev, 1),
        "glb_mb": round(os.path.getsize(args.input) / 1048576, 2),
        "cabinets": meta.get("cabinetCount"),
        "materials": kinds,
        "lights": lights,
        "window_panes_hidden": panes,
        "worktops_separated": worktops,
        "walls_hidden_from_camera": hidden_walls,
        "camera": ",".join(f"{v:.2f}" for v in cam.location),
        "target": ",".join(f"{v:.2f}" for v in cam_target),
        "cabinets_visible": f"{cam_vis:.0%}",
        "import_s": round(t_import, 1),
        "render_s": round(t_render, 1),
        "total_s": round(time.time() - t0, 1),
    }
    print("[render] " + " | ".join(f"{k}={v}" for k, v in report.items()))


if __name__ == "__main__":
    main()
