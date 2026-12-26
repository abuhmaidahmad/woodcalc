"""
Converts a 2020-Design DXF import summary (produced by the browser-side
dxf2020Analyze.js) into planner_data compatible with KitchenPlannerModule.

Coordinate conventions
----------------------
DXF world: mm, X right, Y up (north), Z up.
Planner canvas: X right, Y down (south).

The Y-axis is flipped on import so the layout reads the same way as the
2020 plan: sink wall A at the top, hob wall C on the right.

  canvas_x = dxf_x + ox          where  ox = MARGIN - min_x_dxf
  canvas_y = max_y_dxf - dxf_y + oy   where  oy = MARGIN

Cabinets are stored with the top-left of their UNROTATED bounding box, so
  x = canvas_cx - W/2
  y = canvas_cy - D/2

where canvas_cx/cy is the flipped world centre. After the flip rotations 0↔180
swap (front facing −Y DXF = south now faces +Y canvas = south again). Rotations
90 and 270 (X-direction walls) are unchanged.
"""

import math
from .layout_import import SCALE, MARGIN, WALL_THICKNESS, ICONS, PROJECT_DEFAULTS
from tenants.height_standards import BUILTIN_HEIGHT_STANDARDS, cabinet_height_stamp

FRONT_THICKNESS_DEFAULT = 18
PENINSULA_THRESHOLD_MM = 800   # panel further than this from every wall is an island
PANEL_SNAP_THRESHOLD_MM = 30   # max gap between panel and adjacent cabinet (DXF mm)
FLOOR_CATEGORIES = {'base', 'corner', 'tall'}  # categories that sit on legs/skirting

# ── Coordinate helpers ────────────────────────────────────────────────────

def _r(v):
    return round(v, 2)


def world_to_canvas_px(x_mm, y_mm, ox, oy, max_y_dxf):
    """DXF world mm → canvas pixels (Y-flipped)."""
    return _r((x_mm + ox) * SCALE), _r((max_y_dxf - y_mm + oy) * SCALE)


def world_to_planner_mm(x_mm, y_mm, ox, oy, max_y_dxf):
    """DXF world mm → planner mm-with-offset (Y-flipped, used for cabinet x/y)."""
    return _r(x_mm + ox), _r(max_y_dxf - y_mm + oy)


# ── Geometry helpers ──────────────────────────────────────────────────────

def _pt_to_seg_dist(px, py, ax, ay, bx, by):
    """Perpendicular distance from point (px,py) to segment (ax,ay)-(bx,by)."""
    dx, dy = bx - ax, by - ay
    if dx == 0 and dy == 0:
        return math.hypot(px - ax, py - ay)
    t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)
    t = max(0.0, min(1.0, t))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def _panel_is_island(cx, cy, walls, threshold=PENINSULA_THRESHOLD_MM):
    """Return True if the panel centre is > threshold mm from every wall line."""
    for w in walls:
        ax, ay = w['from']
        bx, by = w['to']
        if _pt_to_seg_dist(cx, cy, ax, ay, bx, by) <= threshold:
            return False
    return True


def _appliance_rotation(cx_dxf, cy_dxf, wall_meta, ox, oy, max_y_dxf):
    """
    Planner rotation for a floor appliance so it faces away from its nearest wall.
    After Y-flip, 'away from wall' means toward the room interior.
    """
    if not wall_meta:
        return 0
    best_wm, best_dist = None, float('inf')
    for wm in wall_meta.values():
        ax, ay = wm['from_mm']
        bx, by = wm['to_mm']
        d = _pt_to_seg_dist(cx_dxf, cy_dxf, ax, ay, bx, by)
        if d < best_dist:
            best_dist = d
            best_wm = wm

    # Wall and appliance centres in canvas-mm space (Y-flipped)
    ax_c = (best_wm['from_mm'][0] + best_wm['to_mm'][0]) / 2 + ox
    ay_c = max_y_dxf - (best_wm['from_mm'][1] + best_wm['to_mm'][1]) / 2 + oy
    cx_c = cx_dxf + ox
    cy_c = max_y_dxf - cy_dxf + oy

    vx, vy = cx_c - ax_c, cy_c - ay_c
    if abs(vy) >= abs(vx):
        return 0 if vy > 0 else 180
    else:
        return 270 if vx > 0 else 90


# ── Panel snapping helpers ────────────────────────────────────────────────

def _dxf_bbox(c):
    """DXF world-space XY bbox (minX, minY, maxX, maxY) for a cabinet/panel."""
    cx = float(c.get('cx', 0))
    cy = float(c.get('cy', 0))
    W  = float(c.get('W',  0))
    D  = float(c.get('D',  0))
    rot = int(c.get('rotation', 0))
    if rot in (90, 270):
        return (cx - D / 2, cy - W / 2, cx + D / 2, cy + W / 2)
    return (cx - W / 2, cy - D / 2, cx + W / 2, cy + D / 2)


def _bbox_gap_xy(b1, b2):
    """XY gap between two (minX, minY, maxX, maxY) bboxes. 0 if overlapping."""
    gx = max(b1[0] - b2[2], b2[0] - b1[2], 0.0)
    gy = max(b1[1] - b2[3], b2[1] - b1[3], 0.0)
    return max(gx, gy)


def _panel_thin_along_x(panel_c):
    """Analyzer side panels: DXF rotation 90 = board thin along X (run along X)."""
    return int(panel_c.get('rotation', 0)) in (90, 270)


def _z_overlap(a, b):
    """Overlap in mm of two items' DXF z-ranges (z0 .. z0+H)."""
    a0, b0 = float(a.get('z0', 0)), float(b.get('z0', 0))
    a1, b1 = a0 + float(a.get('H', 0)), b0 + float(b.get('H', 0))
    return min(a1, b1) - max(a0, b0)


def _find_adjacent_cabinet(panel_c, cab_data):
    """
    Return (c, planner_cab) of the cabinet the side panel closes off: within
    PANEL_SNAP_THRESHOLD_MM in plan, overlapping in height, and running the
    same way (the cabinet's width axis is the panel's thin axis). Ties go to
    the larger height overlap.
    """
    pb = _dxf_bbox(panel_c)
    thin_x = _panel_thin_along_x(panel_c)
    best, best_key = None, None
    for c, cab in cab_data:
        if c.get('panel'):
            continue
        # Planner rotation 0/180 → cabinet width runs along canvas X = DXF X.
        if (cab.get('rotation', 0) in (0, 180)) != thin_x:
            continue
        overlap = _z_overlap(panel_c, c)
        if overlap <= 0:
            continue
        gap = _bbox_gap_xy(pb, _dxf_bbox(c))
        if gap >= PANEL_SNAP_THRESHOLD_MM:
            continue
        key = (gap, -overlap)
        if best_key is None or key < best_key:
            best, best_key = (c, cab), key
    return best


def _snap_panel(panel_c, panel_cab, adj_c, adj_cab, ox, oy, max_y_dxf):
    """
    Return (x, y, rotation) for a side panel snapped flush to the side of its
    adjacent cabinet.

    The panel takes the cabinet's rotation (like WoodCalc's own side panels).
    Its board (panel_cab['width'] = material thickness) is placed against the
    cabinet's side face along the run; along the depth it keeps the DXF
    position. Works in physical canvas footprints: the planner renders
    translate(x,y) rotate(rot, W/2, D/2), so a box's physical centre is
    (x+W/2, y+D/2) and at 90/270° it spans D in X and W in Y.
    """
    pb = _dxf_bbox(panel_c)
    cb = _dxf_bbox(adj_c)
    rotation = adj_cab['rotation']

    pW = panel_cab['width']   # board thickness
    pD = panel_cab['depth']   # panel depth
    if rotation in (90, 270):
        phys_w, phys_d = pD, pW
    else:
        phys_w, phys_d = pW, pD

    # Panel DXF centre in canvas space (kept on the non-snapped axis)
    cx_new = float(panel_c.get('cx', 0)) + ox
    cy_new = max_y_dxf - float(panel_c.get('cy', 0)) + oy

    cab_cx = adj_cab['x'] + adj_cab['width'] / 2
    cab_cy = adj_cab['y'] + adj_cab['depth'] / 2
    if adj_cab['rotation'] in (90, 270):
        half_w, half_d = adj_cab['depth'] / 2, adj_cab['width'] / 2
    else:
        half_w, half_d = adj_cab['width'] / 2, adj_cab['depth'] / 2

    if _panel_thin_along_x(panel_c):
        # Run along X: panel sits left or right of the cabinet.
        if abs(pb[2] - cb[0]) <= abs(pb[0] - cb[2]):   # panel right ≈ cabinet left
            cx_new = cab_cx - half_w - phys_w / 2
        else:
            cx_new = cab_cx + half_w + phys_w / 2
    else:
        # Run along Y. DXF north (max Y) is canvas top (min y).
        if abs(pb[1] - cb[3]) <= abs(pb[3] - cb[1]):   # panel south ≈ cabinet north → above
            cy_new = cab_cy - half_d - phys_d / 2
        else:
            cy_new = cab_cy + half_d + phys_d / 2

    return _r(cx_new - pW / 2), _r(cy_new - pD / 2), rotation


# ── Wall conversion ───────────────────────────────────────────────────────

def build_planner_walls(walls_in, ox, oy, max_y_dxf):
    """
    walls_in: list of {from: [x,y], to: [x,y], thickness, id}
    Returns planner wall list (x1/y1/x2/y2 in canvas px) and an index
    mapping wall_id → {angle, index, u, n, x1_px, y1_px, x2_px, y2_px}.
    u and n are unit vectors in canvas-mm space (after Y-flip).
    """
    planner_walls = []
    wall_meta = {}

    for w in walls_in:
        wid = w.get('id', str(len(planner_walls)))
        fx, fy = w['from']
        tx, ty = w['to']

        x1, y1 = world_to_canvas_px(fx, fy, ox, oy, max_y_dxf)
        x2, y2 = world_to_canvas_px(tx, ty, ox, oy, max_y_dxf)

        angle = round(math.degrees(math.atan2(y2 - y1, x2 - x1)), 2)
        entry = {'x1': x1, 'y1': y1, 'x2': x2, 'y2': y2, 'lengthMode': 'inner'}
        idx = len(planner_walls)
        planner_walls.append(entry)

        # Canvas-mm coordinates for unit-vector computation (Y flipped)
        cx_from = fx + ox
        cy_from = max_y_dxf - fy + oy
        cx_to   = tx + ox
        cy_to   = max_y_dxf - ty + oy
        length = math.hypot(cx_to - cx_from, cy_to - cy_from)
        if length > 0:
            u = ((cx_to - cx_from) / length, (cy_to - cy_from) / length)
            n = (-u[1], u[0])
        else:
            u, n = (1, 0), (0, 1)

        wall_meta[wid] = {
            'id': wid, 'index': idx, 'angle': angle,
            'from_mm': (fx, fy), 'to_mm': (tx, ty),
            'x1_px': x1, 'y1_px': y1, 'x2_px': x2, 'y2_px': y2,
            'u': u, 'n': n,
        }

    return planner_walls, wall_meta


def wall_segments(payload):
    """
    Room-face wall runs {from, to, thickness, out} in DXF mm. `out` is the unit
    vector from the room face into the wall body. Falls back to the labelled
    centre-line walls, taking the side away from the cabinets as the body.
    """
    segments = payload.get('wallSegments')
    if segments:
        return segments
    walls = payload.get('walls') or []
    items = payload.get('cabinets') or [{'cx': p[0], 'cy': p[1]} for w in walls for p in (w['from'], w['to'])]
    if not walls or not items:
        return []
    mx = sum(float(c.get('cx', 0)) for c in items) / len(items)
    my = sum(float(c.get('cy', 0)) for c in items) / len(items)
    result = []
    for w in walls:
        (fx, fy), (tx, ty) = w['from'], w['to']
        length = math.hypot(tx - fx, ty - fy)
        if not length:
            continue
        thickness = float(w.get('thickness') or WALL_THICKNESS)
        nx, ny = -(ty - fy) / length, (tx - fx) / length
        if (mx - fx) * nx + (my - fy) * ny > 0:
            nx, ny = -nx, -ny
        half = thickness / 2
        result.append({'from': [fx - nx * half, fy - ny * half], 'to': [tx - nx * half, ty - ny * half],
                       'thickness': thickness, 'out': [nx, ny]})
    return result


def build_face_walls(segments, ox, oy, max_y_dxf):
    """
    Planner walls in its current model (wallGeometry.js): x1..y2 = the room face
    in canvas px, `thickness` in mm and `thicknessSide` = the side of the body
    seen along x1 -> x2. No lengthMode, or the planner would take them for old
    centre-line walls and move them.
    """
    result = []
    for i, seg in enumerate(segments):
        x1, y1 = ((seg['from'][0] + ox) * SCALE, (max_y_dxf - seg['from'][1] + oy) * SCALE)
        x2, y2 = ((seg['to'][0] + ox) * SCALE, (max_y_dxf - seg['to'][1] + oy) * SCALE)
        out_x, out_y = seg['out'][0], -seg['out'][1]
        right = out_x * (y2 - y1) - out_y * (x2 - x1) >= 0
        result.append({
            'id': f'w-2020-{i + 1}',
            'x1': round(x1, 4), 'y1': round(y1, 4), 'x2': round(x2, 4), 'y2': round(y2, 4),
            'thickness': _r(float(seg['thickness'])),
            'thicknessSide': 'right' if right else 'left',
        })
    return result


# ── Drawer layout ─────────────────────────────────────────────────────────

def drawer_zone_preset(c):
    """
    The planner's interior layout (formulaEngine buildZonePresets) for an
    imported drawer unit, from its 2020 fronts, sized to its own height: a small
    drawer is a quarter of the carcass and a big one half. None when the fronts
    don't match a drawer stack; the planner then uses its default.
    """
    height = float(c.get('H') or 0)
    fronts = [f for f in c.get('frontSizes') or [] if f.get('kind') != 'fixed']
    count = int(c.get('drawerCount') or 0)
    if height <= 0 or count != len(fronts):
        return None
    small, big = _r(height / 4), _r(height / 2)
    if count == 3:
        heights = sorted(float(f.get('H') or 0) for f in fronts)
        if heights[2] < 1.5 * heights[1]:
            return None
    presets = {
        1: ('1_big_drawer', 'preset1BigDrawer', [height]),
        2: ('2_drawers', 'preset2Drawers', [big, big]),
        3: ('2_small_1_big_drawer', 'preset2Small1BigDrawer', [small, small, big]),
        4: ('4_drawers', 'preset4Drawers', [small] * 4),
    }
    if count not in presets:
        return None
    preset_id, label, zones = presets[count]
    return {'id': preset_id, 'labelKey': f'zonePresetPicker.{label}',
            'zones': [{'type': 'drawer', 'h': h} for h in zones]}


# ── Cabinet conversion ────────────────────────────────────────────────────

ICON_MAP = {
    ('base', 'Standard'):    'base_standard',
    ('base', 'Sink'):        'base_sink',
    ('base', 'Hob + Oven'):  'base_hob_oven',
    ('base', 'Drawers'):     'base_drawers',
    ('base', 'Glass Door'):  'wall_glass',
    ('wall', 'Glass Door'):  'wall_glass',
    ('tall', 'Glass Door'):  'wall_glass',
    ('tall', 'Oven Tower'):  'tall_oven',
    ('corner', 'L-Shape'):   'corner_l',
    ('corner', 'Blind'):     'corner_blind',
    ('wall', 'Standard'):    'wall_standard',
    ('wall', 'Appliance'):   'wall_appliance',
    ('tall', 'Standard'):    'base_standard',
    ('accessories', 'Side Panel'):           'accessory_filler',
    ('accessories', 'Filler'):               'accessory_filler',
    ('accessories', 'Freestanding Fridge'):  'accessory_gap_fridge',
    ('accessories', 'Freestanding Dishwasher'): 'accessory_gap_dish',
}


def _base_cabinet_fields(category, subtype, materials, standard):
    pd = PROJECT_DEFAULTS.copy()
    mat = materials or {}
    fields = {
        'category':  category,
        'subtype':   subtype,
        'icon':      ICON_MAP.get((category, subtype), 'specialty_custom'),
        'material':  'Particleboard',
        'doorStyle':  mat.get('doorStyle') or pd.get('doorStyle', 'Push'),
        'golaColor':  pd.get('golaColor', 'black'),
        'handlePos':  pd.get('handlePos', 'bottom'),
        'carcassColor':        mat.get('carcassColor', pd.get('carcassColor', '#F5F0E8')),
        'carcassMaterial':     mat.get('carcassMaterial', pd.get('carcassMaterial', 'matt')),
        'carcassMaterialCode': mat.get('carcassMaterialCode') or pd.get('carcassMaterialCode'),
        'carcassMaterialName': mat.get('carcassMaterialName') or pd.get('carcassMaterialName'),
        'carcassTextureUrl':   mat.get('carcassTextureUrl') or None,
        'frontColor':          mat.get('frontColor', pd.get('frontColor', '#FFFFFF')),
        'frontMaterial':       mat.get('frontMaterial', pd.get('frontFinish', 'matt')),
        'frontMaterialCode':   mat.get('frontMaterialCode') or pd.get('frontMaterialCode'),
        'frontMaterialName':   mat.get('frontMaterialName') or None,
        'frontTextureUrl':     mat.get('frontTextureUrl') or None,
        'frontMaterialThickness': mat.get('frontMaterialThickness', FRONT_THICKNESS_DEFAULT),
        'drawerSystem':        pd.get('drawerSystem', 'Local Bearing'),
        'drawerBoxConstruction': pd.get('drawerBoxConstruction', 'wood_box'),
        'skirtingSides':       ['front'],
        'skirtingMaterial':    pd.get('skirtingMaterial', 'match_countertop'),
        'zonePreset':          None,
        **cabinet_height_stamp(standard),
        'elevation': 0,
    }
    return fields


def _flip_rotation(rotation):
    """After Y-flip, 0↔180 swap. 90 and 270 are unchanged."""
    if rotation == 0:
        return 180
    if rotation == 180:
        return 0
    return rotation


def build_cabinet(c, ox, oy, max_y_dxf, materials, standard, next_id, skirting_h=0):
    """
    c: cabinet dict from dxf2020Analyze output.
    Returns a planner cabinet dict (x/y = top-left of UNROTATED box in mm-offset).
    skirting_h: plinth/leg height from the DXF (e.g. 130 mm).
    """
    category = c.get('category', 'base')
    subtype  = c.get('subtype') or c.get('mappedSubtype') or 'Standard'
    code     = c.get('code', '?')
    W = float(c.get('W', 0))
    H = float(c.get('H', 0))
    D = float(c.get('D', 0))
    z0 = float(c.get('z0', 0))

    # DXF world-space centre of the carcass bbox
    cx_dxf = float(c.get('cx', 0))
    cy_dxf = float(c.get('cy', 0))

    # Canvas centre after Y-flip
    canvas_cx = cx_dxf + ox
    canvas_cy = max_y_dxf - cy_dxf + oy

    # Planner x,y = top-left of UNROTATED bounding box
    # (planner renders: translate(x,y) rotate(rot, W/2, D/2))
    cab_x = _r(canvas_cx - W / 2)
    cab_y = _r(canvas_cy - D / 2)

    # Rotation: 0↔180 swap due to Y-flip; 90/270 unchanged
    rotation = _flip_rotation(int(c.get('rotation', 0)))

    is_panel = bool(c.get('panel'))
    mat = materials or {}

    if is_panel:
        # Side panels are stored like WoodCalc's own acc_sidepanel_*:
        #   width = board thickness (front material), depth = panel depth,
        #   rotated with the run like a cabinet.
        # The analyzer sends W = the panel's long horizontal size and D = the
        # 2020 thickness (20/25), which is ignored. Provisional rotation from
        # the panel's orientation (DXF rotation 90 = thin along X, so the run
        # goes along X → planner 0); _snap_panel replaces it with the adjacent
        # cabinet's rotation. x/y stay centred on the DXF panel centre: the
        # planner rotates about the box centre, so this holds for any rotation.
        span = W
        W = float(mat.get('frontMaterialThickness') or FRONT_THICKNESS_DEFAULT)
        D = span
        rotation = 0 if int(c.get('rotation', 0)) in (90, 270) else 90
        cab_x = _r(canvas_cx - W / 2)
        cab_y = _r(canvas_cy - D / 2)

    # Elevation:
    #   floor categories  → subtract skirting so stacked boxes float, base units don't
    #   accessories/panels → 0 when at floor zone (z0 ≤ skirting_h), else absolute z0
    #   wall and others   → absolute z0
    if category in FLOOR_CATEGORIES:
        elevation = max(0.0, z0 - skirting_h)
    elif is_panel:
        elevation = 0.0 if z0 <= skirting_h else z0
    else:
        elevation = z0

    cab = {'id': next_id, 'label': f'{code} {subtype} {round(D if is_panel else W)}'}
    cab.update(_base_cabinet_fields(category, subtype, materials, standard))
    cab.update({
        'width':    _r(W),
        'depth':    _r(D),
        'height':   _r(H),
        'x':        cab_x,
        'y':        cab_y,
        'rotation': rotation,
        'elevation': _r(elevation),
    })

    if category == 'wall' or elevation > 0 or is_panel:
        cab['skirtingSides'] = []
    if category == 'wall':
        cab['wallHeight'] = _r(H)

    if c.get('doorCount'):
        cab['doorCount'] = int(c['doorCount'])
    if c.get('drawerCount'):
        cab['drawerCount'] = int(c['drawerCount'])
    if c.get('shelfCount') is not None and subtype in ('Standard', 'Glass Door', 'L-Shape'):
        cab['shelfCount'] = int(c['shelfCount'])
    if subtype == 'Sink':
        cab['sinkKind'] = 'double' if c.get('sinkKind') == 'double' else 'single'
    if subtype == 'Oven Tower':
        # The planner puts the oven at baseHeight: keep the oven where 2020 has
        # it, right above the door under it.
        lower = next((float(f.get('H') or 0) for f in c.get('frontSizes') or [] if f.get('kind') == 'door'), 0)
        if lower >= 300 and lower + 3 + 595 <= H:
            cab['baseHeight'] = _r(lower + 3)
    if subtype == 'Drawers':
        cab['zonePreset'] = drawer_zone_preset(c)
        cab['drawerSmall'], cab['drawerBig'] = _r(H / 4), _r(H / 2)

    if c.get('corner'):
        if c.get('legDepth'):
            cab['legDepth'] = float(c['legDepth'])
        if c.get('blindSide') in ('left', 'right'):
            cab['blindSide'] = c['blindSide']

    cab['importCode'] = code
    cab['importBlockName'] = c.get('blockName', '')
    return cab


# ── Opening/element conversion ─────────────────────────────────────────────

ROOM_ELEMENT_DEFAULTS = {
    'window': {'color': '#87CEEB', 'w': 900,  'h': 1200},
    'door':   {'color': '#DEB887', 'w': 900,  'h': 2300},
}


def build_element(op, planner_walls, ox, oy, max_y_dxf, next_id):
    """
    op: opening dict from dxf2020Analyze output.
    Places the opening on the nearest planner wall, centred across its thickness
    like a hand-placed one (wallGeometry.js getWallMidlinePoint). x/y are in
    planner mm-with-offset.
    """
    etype = op.get('openingType', 'window')
    defaults = ROOM_ELEMENT_DEFAULTS.get(etype, ROOM_ELEMENT_DEFAULTS['window'])

    ex_mm, ey_mm = world_to_planner_mm(float(op.get('cx', 0)), float(op.get('cy', 0)), ox, oy, max_y_dxf)
    best = None
    for index, w in enumerate(planner_walls):
        x1, y1, x2, y2 = (w[k] / SCALE for k in ('x1', 'y1', 'x2', 'y2'))
        length = math.hypot(x2 - x1, y2 - y1)
        if not length:
            continue
        ux, uy = (x2 - x1) / length, (y2 - y1) / length
        side = 1 if w['thicknessSide'] == 'right' else -1
        half = w['thickness'] / 2
        mx, my = x1 + uy * side * half, y1 - ux * side * half
        t = max(0.0, min(length, (ex_mm - mx) * ux + (ey_mm - my) * uy))
        px, py = mx + ux * t, my + uy * t
        dist = math.hypot(ex_mm - px, ey_mm - py)
        if best is None or dist < best[0]:
            best = (dist, index, px, py, round(math.degrees(math.atan2(uy, ux)), 2), w['thickness'])
    if best:
        _, wall_index, px, py, angle, thickness = best
        ex_mm, ey_mm = _r(px), _r(py)
    else:
        wall_index, angle, thickness = 0, 0, WALL_THICKNESS

    return {
        'id': 100000 + next_id,
        'type': etype,
        'label': etype.capitalize(),
        'icon': etype,
        'color': defaults['color'],
        'w': int(op.get('W', defaults['w'])),
        'h': int(op.get('H', defaults['h'])),
        'x': ex_mm,
        'y': ey_mm,
        'elevation': int(op.get('sill', 0)),
        'wallAngle':     angle,
        'wallThickness': thickness,
        'embeddedInWall': True,
        'wallIndex':     wall_index,
    }


# ── Appliance conversion ───────────────────────────────────────────────────

APP_SUBTYPE = {
    'dishwasher': ('accessories', 'Freestanding Dishwasher'),
    'fridge':     ('accessories', 'Freestanding Fridge'),
}


def build_appliance_cabinet(app, ox, oy, max_y_dxf, materials, standard, next_id,
                            wall_meta=None, skirting_h=None):
    """
    Place a standalone dishwasher or fridge as a planner accessory cabinet.
    """
    app_type = app.get('appType', '')
    pair = APP_SUBTYPE.get(app_type)
    if not pair:
        return None

    category, subtype = pair
    code = app.get('code', app_type)
    W = float(app.get('W', 600))
    H = float(app.get('H', 870))
    D = float(app.get('D', 580))
    z0 = float(app.get('z0', 0))

    # Dishwashers: the DXF height runs floor-to-worktop-underside, but
    # WoodCalc treats a Freestanding Dishwasher like a base unit and adds
    # the skirting on top of the given height. Subtract the skirting so the
    # carcass height matches the neighbouring base units and the top aligns.
    if app_type == 'dishwasher' and skirting_h and H > skirting_h:
        H = H - skirting_h

    cx_dxf = float(app.get('cx', 0))
    cy_dxf = float(app.get('cy', 0))
    canvas_cx = cx_dxf + ox
    canvas_cy = max_y_dxf - cy_dxf + oy

    # Rotate appliance to face away from its wall into the room.
    rotation = _appliance_rotation(cx_dxf, cy_dxf, wall_meta, ox, oy, max_y_dxf)

    # Floor appliances: subtract skirting so they align with adjacent base units.
    elevation = max(0.0, z0 - skirting_h) if skirting_h else z0

    cab = {'id': next_id, 'label': f'{code} {subtype}'}
    cab.update(_base_cabinet_fields(category, subtype, materials, standard))
    cab.update({
        'width':    _r(W),
        'depth':    _r(D),
        'height':   _r(H),
        'x':        _r(canvas_cx - W / 2),
        'y':        _r(canvas_cy - D / 2),
        'rotation': rotation,
        'elevation': _r(elevation),
        'skirtingSides': [],
        'importCode': code,
        'importBlockName': app.get('blockName', ''),
    })
    return cab


# ── Main conversion ───────────────────────────────────────────────────────

def dxf_summary_to_planner_data(payload, standard=None):
    """
    Takes the JSON payload sent by the browser and returns (planner_data, stats,
    warnings).

    payload keys: cabinets, walls, openings, appliances, plinth, materials,
                  file_name, file_size, sha256, parser_version,
                  skipped_count, warnings, mapping_used
    """
    if standard is None:
        standard = BUILTIN_HEIGHT_STANDARDS[0]

    materials = payload.get('materials') or {}
    material_overrides = payload.get('material_overrides') or {}  # blockName → per-cab fields
    door_style = (payload.get('door_style') or 'Gola').strip()
    materials = {**materials, 'doorStyle': door_style}
    warnings_out = list(payload.get('warnings') or [])
    not_imported = []

    # ── Bounding box of all DXF world-space items ─────────────────────────
    all_xs, all_ys = [], []
    for c in payload.get('cabinets') or []:
        cx = float(c.get('cx', 0))
        cy = float(c.get('cy', 0))
        rot = int(c.get('rotation', 0))
        W = float(c.get('W', 0))
        D = float(c.get('D', 0))
        # Y-extent of DXF bbox depends on rotation
        half_y = W / 2 if rot in (90, 270) else D / 2
        half_x = D / 2 if rot in (90, 270) else W / 2
        all_xs += [cx - half_x, cx + half_x]
        all_ys += [cy - half_y, cy + half_y]
    for w in payload.get('walls') or []:
        all_xs += [w['from'][0], w['to'][0]]
        all_ys += [w['from'][1], w['to'][1]]
    for w in payload.get('wallSegments') or []:
        all_xs += [w['from'][0], w['to'][0]]
        all_ys += [w['from'][1], w['to'][1]]
    for op in payload.get('openings') or []:
        all_xs.append(float(op.get('cx', 0)))
        all_ys.append(float(op.get('cy', 0)))
    for app in payload.get('appliances') or []:
        all_xs.append(float(app.get('cx', 0)))
        all_ys.append(float(app.get('cy', 0)))

    min_x = min(all_xs) if all_xs else 0
    max_y_dxf = max(all_ys) if all_ys else 0

    ox = MARGIN - min_x
    oy = MARGIN   # fixed top margin after Y-flip

    # ── Walls ──
    synth = []
    planner_walls, wall_meta = build_planner_walls(payload.get('walls') or [], ox, oy, max_y_dxf)

    if not planner_walls:
        warnings_out.append('No walls reconstructed from DXF — drawing a placeholder boundary. Draw walls manually.')
        min_y_dxf = min(all_ys) if all_ys else 0
        max_x = max(all_xs) if all_xs else 4000
        synth = [
            {'id': 'A', 'from': [min_x, max_y_dxf], 'to': [max_x, max_y_dxf], 'thickness': 120},
            {'id': 'B', 'from': [max_x, max_y_dxf], 'to': [max_x, min_y_dxf], 'thickness': 120},
            {'id': 'C', 'from': [max_x, min_y_dxf], 'to': [min_x, min_y_dxf], 'thickness': 120},
            {'id': 'D', 'from': [min_x, min_y_dxf], 'to': [min_x, max_y_dxf], 'thickness': 120},
        ]
        planner_walls, wall_meta = build_planner_walls(synth, ox, oy, max_y_dxf)

    # ── Skirting height from plinth (needed for appliance height correction) ──
    plinth = payload.get('plinth') or {}
    skirting_h = plinth.get('height') or standard.get('skirting_height_mm', 150)
    base_height = standard.get('base_height_mm', 720)

    planner_walls = build_face_walls(
        wall_segments({**payload, 'walls': payload.get('walls') or synth}), ox, oy, max_y_dxf)

    # ── Cabinets (two passes: non-panels first, then panels for snapping) ──
    planner_cabinets = []
    next_cab_id = 1
    cab_dxf_list = []   # (c_dict, planner_cab) for non-panel cabinets
    panel_sources = []  # panel c_dicts deferred to pass 2

    for c in payload.get('cabinets') or []:
        category = c.get('category') or 'base'
        subtype  = c.get('subtype')  or 'Standard'
        if not category or not subtype:
            warnings_out.append(f'Skipped {c.get("code","?")} — no WoodCalc type mapping')
            continue

        if c.get('panel'):
            pk = c.get('panelKind', '')
            if pk in ('bulkhead', 'shelf', 'cladding'):
                not_imported.append(
                    f'{c.get("code","?")} ({pk} {c.get("W","?")}×{c.get("H","?")}×{c.get("D","?")}mm '
                    f'z={c.get("z0","?")} wall {c.get("wall","?")})'
                )
                continue
            if pk == 'side_panel' and _panel_is_island(
                    float(c.get('cx', 0)), float(c.get('cy', 0)),
                    payload.get('walls') or []):
                not_imported.append(
                    f'{c.get("code","?")} (peninsula waterfall end, add with the worktop)')
                continue
            panel_sources.append(c)
            continue

        try:
            block_name = c.get('blockName', '')
            cab_mat = {**materials, **material_overrides.get(block_name, {})}
            cab = build_cabinet(c, ox, oy, max_y_dxf, cab_mat, standard, next_cab_id,
                                skirting_h=skirting_h)
            planner_cabinets.append(cab)
            cab_dxf_list.append((c, cab))
            next_cab_id += 1
        except Exception as exc:
            warnings_out.append(f'Error converting {c.get("code","?")}: {exc}')

    # Pass 1b: appliances — build before panel snap so WTESP panels can snap to them.
    for app in payload.get('appliances') or []:
        if app.get('appType') not in APP_SUBTYPE:
            continue
        try:
            cab = build_appliance_cabinet(
                app, ox, oy, max_y_dxf, materials, standard, next_cab_id,
                wall_meta=wall_meta, skirting_h=skirting_h,
            )
            if cab:
                planner_cabinets.append(cab)
                # Expose the appliance to panel snap using its DXF-space bbox.
                # _dxf_bbox uses cx/cy/W/D/rotation from the dict; appliances
                # are axis-aligned in DXF space (rotation field absent → 0).
                app_as_c = {
                    'cx': app.get('cx', 0), 'cy': app.get('cy', 0),
                    'W':  app.get('W',  0), 'D':  app.get('D',  0),
                    'z0': app.get('z0', 0), 'H': app.get('H', 0),
                    'rotation': 0,
                }
                cab_dxf_list.append((app_as_c, cab))
                next_cab_id += 1
        except Exception as exc:
            warnings_out.append(f'Error converting appliance {app.get("code","?")}: {exc}')

    # Pass 2: panels — build then snap rotation and position to adjacent cabinet.
    for c in panel_sources:
        try:
            block_name = c.get('blockName', '')
            cab_mat = {**materials, **material_overrides.get(block_name, {})}
            cab = build_cabinet(c, ox, oy, max_y_dxf, cab_mat, standard, next_cab_id,
                                skirting_h=skirting_h)
            adj = _find_adjacent_cabinet(c, cab_dxf_list)
            if adj:
                adj_c, adj_cab = adj
                px, py, prot = _snap_panel(c, cab, adj_c, adj_cab, ox, oy, max_y_dxf)
                cab['x'], cab['y'], cab['rotation'] = px, py, prot
                # Height and elevation stay as the DXF gives them (build_cabinet).
            else:
                warnings_out.append(
                    f'{c.get("code","?")} side panel: no cabinet within '
                    f'{PANEL_SNAP_THRESHOLD_MM} mm — placed from DXF position')
            planner_cabinets.append(cab)
            next_cab_id += 1
        except Exception as exc:
            warnings_out.append(f'Error converting {c.get("code","?")}: {exc}')

    # ── Openings / elements ──
    planner_elements = []
    next_el_id = 1
    for op in payload.get('openings') or []:
        try:
            el = build_element(op, planner_walls, ox, oy, max_y_dxf, next_el_id)
            if el:
                planner_elements.append(el)
                next_el_id += 1
        except Exception as exc:
            warnings_out.append(f'Error converting opening {op.get("code","?")}: {exc}')

    if not_imported:
        warnings_out.append('Not imported (add by hand): ' + '; '.join(not_imported))

    # ── Room bounding box ──
    if planner_walls:
        all_wall_xs = [w['x1'] for w in planner_walls] + [w['x2'] for w in planner_walls]
        all_wall_ys = [w['y1'] for w in planner_walls] + [w['y2'] for w in planner_walls]
        room_w = round((max(all_wall_xs) - min(all_wall_xs)) / SCALE)
        room_d = round((max(all_wall_ys) - min(all_wall_ys)) / SCALE)
    else:
        room_w, room_d = 4000, 3000

    planner_data = {
        'room': {'width': room_w, 'depth': room_d, 'ceilingHeight': int(payload.get('ceilingHeight') or 0) or 2800},
        'walls': planner_walls,
        'wallThickness': planner_walls[0]['thickness'] if planner_walls else WALL_THICKNESS,
        'elements': planner_elements,
        'cabinets': planner_cabinets,
        'baseHeight': base_height,
        'projectDefaults': {
            **PROJECT_DEFAULTS,
            **{
                'carcassColor':        materials.get('carcassColor', '#F5F0E8'),
                'carcassMaterial':     materials.get('carcassMaterial', 'matt'),
                'carcassMaterialCode': materials.get('carcassMaterialCode'),
                'carcassMaterialName': materials.get('carcassMaterialName'),
                'frontColor':          materials.get('frontColor', '#FFFFFF'),
                'frontFinish':         materials.get('frontMaterial', 'matt'),
                'frontMaterialCode':   materials.get('frontMaterialCode'),
                'frontMaterialThickness': materials.get('frontMaterialThickness', FRONT_THICKNESS_DEFAULT),
                'skirtingMaterial':    'match_countertop',
                **cabinet_height_stamp(standard),
            },
        },
        'grandTotal': 0,
        'countertopThickness': 40,
        'backsplashSegments': [],
        'backsplashHeight': 50,
        'backsplashThickness': 20,
        'projectName': payload.get('file_name', 'Imported from 2020').replace('.dxf', ''),
    }

    stats = {
        'cabinet_count':   len(planner_cabinets),
        'wall_count':      len(planner_walls),
        'element_count':   len(planner_elements),
        'appliance_count': len(payload.get('appliances') or []),
        'skipped_count':   payload.get('skipped_count', 0),
        'warning_count':   len(warnings_out),
    }

    return planner_data, stats, warnings_out
