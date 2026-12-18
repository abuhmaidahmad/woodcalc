"""
Converts a 2020-Design DXF import summary (produced by the browser-side
dxf2020Analyze.js) into planner_data compatible with KitchenPlannerModule.

Coordinate conventions
----------------------
DXF world: mm, X right, Y into room, Z up.
Planner data:
  walls   – x1/y1/x2/y2 in canvas pixels = (mm + offset) * SCALE
  cabinets – x/y in mm-with-offset (canvas applies SCALE for rendering)
  elements – x/y in canvas pixels (same as walls)
"""

import hashlib
import math
from .layout_import import SCALE, MARGIN, WALL_THICKNESS, ICONS, PROJECT_DEFAULTS
from tenants.height_standards import BUILTIN_HEIGHT_STANDARDS, cabinet_height_stamp

FRONT_THICKNESS_DEFAULT = 18

# ── Coordinate helpers ────────────────────────────────────────────────────

def _r(v):
    return round(v, 2)


def world_to_canvas_px(x_mm, y_mm, ox, oy):
    """World mm → canvas pixels (used for walls and elements)."""
    return _r((x_mm + ox) * SCALE), _r((y_mm + oy) * SCALE)


def world_to_planner_mm(x_mm, y_mm, ox, oy):
    """World mm → planner mm-with-offset (used for cabinet x/y)."""
    return _r(x_mm + ox), _r(y_mm + oy)


# ── Wall conversion ───────────────────────────────────────────────────────

def build_planner_walls(walls_in, ox, oy):
    """
    walls_in: list of {from: [x,y], to: [x,y], thickness, id}
    Returns planner wall list (x1/y1/x2/y2 in canvas px) and an index
    mapping wall_id → {angle, index, n, u, from_mm, to_mm}.
    """
    planner_walls = []
    wall_meta = {}

    for w in walls_in:
        wid = w.get('id', str(len(planner_walls)))
        fx, fy = w['from']
        tx, ty = w['to']

        x1, y1 = world_to_canvas_px(fx, fy, ox, oy)
        x2, y2 = world_to_canvas_px(tx, ty, ox, oy)

        angle = round(math.degrees(math.atan2(y2 - y1, x2 - x1)), 2)
        entry = {'x1': x1, 'y1': y1, 'x2': x2, 'y2': y2, 'lengthMode': 'inner'}
        idx = len(planner_walls)
        planner_walls.append(entry)

        # unit vector along wall (in mm space)
        length = math.hypot(tx - fx, ty - fy)
        if length > 0:
            u = ((tx - fx) / length, (ty - fy) / length)
            # normal pointing "into the room" = left-hand normal (90° CCW)
            n = (-u[1], u[0])
        else:
            u, n = (1, 0), (0, 1)

        wall_meta[wid] = {
            'id': wid, 'index': idx, 'angle': angle,
            'from_mm': (fx, fy), 'to_mm': (tx, ty),
            'u': u, 'n': n,
        }

    return planner_walls, wall_meta


# ── Cabinet conversion ────────────────────────────────────────────────────

ICON_MAP = {
    ('base', 'Standard'):    'base_standard',
    ('base', 'Sink'):        'base_sink',
    ('base', 'Hob + Oven'):  'base_hob_oven',
    ('base', 'Drawers'):     'base_drawers',
    ('corner', 'Blind'):     'corner_blind',
    ('wall', 'Standard'):    'wall_standard',
    ('wall', 'Appliance'):   'wall_appliance',
    ('tall', 'Standard'):    'base_standard',
    ('accessories', 'Side Panel'): 'accessory_filler',
    ('accessories', 'Filler'):     'accessory_filler',
}


def _base_cabinet_fields(category, subtype, materials, standard):
    pd = PROJECT_DEFAULTS.copy()
    mat = materials or {}
    fields = {
        'category':  category,
        'subtype':   subtype,
        'icon':      ICON_MAP.get((category, subtype), 'specialty_custom'),
        'material':  'Particleboard',
        # door style / handle
        'doorStyle':  pd.get('doorStyle', 'Push'),
        'golaColor':  pd.get('golaColor', 'black'),
        'handlePos':  pd.get('handlePos', 'bottom'),
        # carcass material — from the user's import-time picker
        'carcassColor':        mat.get('carcassColor', pd.get('carcassColor', '#F5F0E8')),
        'carcassMaterial':     mat.get('carcassMaterial', pd.get('carcassMaterial', 'matt')),
        'carcassMaterialCode': mat.get('carcassMaterialCode') or pd.get('carcassMaterialCode'),
        'carcassMaterialName': mat.get('carcassMaterialName') or pd.get('carcassMaterialName'),
        'carcassTextureUrl':   mat.get('carcassTextureUrl') or None,
        # front material
        'frontColor':          mat.get('frontColor', pd.get('frontColor', '#FFFFFF')),
        'frontMaterial':       mat.get('frontMaterial', pd.get('frontFinish', 'matt')),
        'frontMaterialCode':   mat.get('frontMaterialCode') or pd.get('frontMaterialCode'),
        'frontMaterialName':   mat.get('frontMaterialName') or None,
        'frontTextureUrl':     mat.get('frontTextureUrl') or None,
        'frontMaterialThickness': mat.get('frontMaterialThickness', FRONT_THICKNESS_DEFAULT),
        # drawer / skirting
        'drawerSystem':        pd.get('drawerSystem', 'Local Bearing'),
        'drawerBoxConstruction': pd.get('drawerBoxConstruction', 'wood_box'),
        'skirtingSides':       ['front'],
        'skirtingMaterial':    pd.get('skirtingMaterial', 'match_countertop'),
        'zonePreset':          None,
        **cabinet_height_stamp(standard),
        'elevation': 0,
    }
    return fields


def build_cabinet(c, ox, oy, materials, standard, next_id):
    """
    c: cabinet dict from dxf2020Analyze output
    Returns a planner cabinet dict.
    """
    category = c.get('category', 'base')
    subtype  = c.get('subtype') or c.get('mappedSubtype') or 'Standard'
    code     = c.get('code', '?')
    W = float(c.get('W', 0))
    H = float(c.get('H', 0))
    D = float(c.get('D', 0))
    z0 = float(c.get('z0', 0))

    # px = left edge, py = top edge of unrotated carcass bbox in world mm
    px = float(c.get('px', 0))
    py = float(c.get('py', 0))

    # Planner x/y: top-left of unrotated footprint in mm-with-offset
    cab_x, cab_y = world_to_planner_mm(px, py, ox, oy)

    rotation = int(c.get('rotation', 0))
    elevation = z0

    cab = {'id': next_id, 'label': f'{code} {subtype} {round(W)}'}
    cab.update(_base_cabinet_fields(category, subtype, materials, standard))
    cab.update({
        'width':    _r(W),
        'depth':    _r(D),
        'height':   _r(H),
        'x':        _r(cab_x),
        'y':        _r(cab_y),
        'rotation': rotation,
        'elevation': _r(elevation),
    })

    if category == 'wall' or elevation > 0:
        cab['skirtingSides'] = []
    if category == 'wall':
        cab['wallHeight'] = _r(H)

    # Carry door/drawer counts from DXF geometry
    if c.get('doorCount'):
        cab['doorCount'] = int(c['doorCount'])
    if c.get('drawerCount'):
        cab['drawerCount'] = int(c['drawerCount'])

    cab['importCode'] = code
    cab['importBlockName'] = c.get('blockName', '')
    return cab


# ── Opening/element conversion ─────────────────────────────────────────────

ROOM_ELEMENT_DEFAULTS = {
    'window': {'color': '#87CEEB', 'w': 900,  'h': 1200},
    'door':   {'color': '#DEB887', 'w': 900,  'h': 2300},
}


def build_element(op, wall_meta, ox, oy, next_id):
    """
    op: opening dict from dxf2020Analyze output
    Returns a planner element dict, or None if the wall is unknown.
    """
    etype = op.get('openingType', 'window')
    defaults = ROOM_ELEMENT_DEFAULTS.get(etype, ROOM_ELEMENT_DEFAULTS['window'])

    cx_mm = float(op.get('cx', 0))
    cy_mm = float(op.get('cy', 0))
    ex_px, ey_px = world_to_canvas_px(cx_mm, cy_mm, ox, oy)

    wall_id = op.get('wall')
    wm = wall_meta.get(wall_id) if wall_id else None

    return {
        'id': 100000 + next_id,
        'type': etype,
        'label': etype.capitalize(),
        'icon': etype,
        'color': defaults['color'],
        'w': int(op.get('W', defaults['w'])),
        'h': int(op.get('H', defaults['h'])),
        'x': ex_px,
        'y': ey_px,
        'elevation': int(op.get('sill', 0)),
        'wallAngle':     wm['angle']   if wm else 0,
        'wallThickness': WALL_THICKNESS,
        'embeddedInWall': True,
        'wallIndex':     wm['index']   if wm else 0,
    }


# ── Main conversion ───────────────────────────────────────────────────────

def dxf_summary_to_planner_data(payload, standard=None):
    """
    Takes the JSON payload sent by the browser and returns (planner_data, stats).

    payload keys: cabinets, walls, openings, appliances, plinth, materials,
                  file_name, file_size, sha256, parser_version,
                  skipped_count, warnings, mapping_used
    """
    if standard is None:
        standard = BUILTIN_HEIGHT_STANDARDS[0]

    materials = payload.get('materials') or {}
    warnings_out = list(payload.get('warnings') or [])

    # ── Bounding box of all world-space items for MARGIN calculation ──
    all_xs, all_ys = [], []
    for c in payload.get('cabinets') or []:
        px = float(c.get('px', c.get('cx', 0)))
        py = float(c.get('py', c.get('cy', 0)))
        all_xs.append(px)
        all_ys.append(py)
        all_xs.append(px + float(c.get('W', 0)))
        all_ys.append(py + float(c.get('D', 0)))
    for w in payload.get('walls') or []:
        all_xs += [w['from'][0], w['to'][0]]
        all_ys += [w['from'][1], w['to'][1]]
    for op in payload.get('openings') or []:
        all_xs.append(float(op.get('cx', 0)))
        all_ys.append(float(op.get('cy', 0)))

    min_x = min(all_xs) if all_xs else 0
    min_y = min(all_ys) if all_ys else 0
    ox = MARGIN - min_x
    oy = MARGIN - min_y

    # ── Walls ──
    planner_walls, wall_meta = build_planner_walls(payload.get('walls') or [], ox, oy)

    if not planner_walls:
        # Synthesise a bounding-box wall set so the canvas isn't empty
        warnings_out.append('No walls reconstructed from DXF — drawing a placeholder boundary. Draw walls manually.')
        max_x = max(all_xs) if all_xs else 4000
        max_y = max(all_ys) if all_ys else 3000
        synth = [
            {'id': 'A', 'from': [min_x, min_y], 'to': [max_x, min_y], 'thickness': 120},
            {'id': 'B', 'from': [max_x, min_y], 'to': [max_x, max_y], 'thickness': 120},
            {'id': 'C', 'from': [max_x, max_y], 'to': [min_x, max_y], 'thickness': 120},
            {'id': 'D', 'from': [min_x, max_y], 'to': [min_x, min_y], 'thickness': 120},
        ]
        planner_walls, wall_meta = build_planner_walls(synth, ox, oy)

    # ── Cabinets ──
    planner_cabinets = []
    next_cab_id = 1
    for c in payload.get('cabinets') or []:
        category = c.get('category') or 'base'
        subtype  = c.get('subtype')  or 'Standard'
        if not category or not subtype:
            warnings_out.append(f'Skipped {c.get("code","?")} — no WoodCalc type mapping')
            continue
        try:
            cab = build_cabinet(c, ox, oy, materials, standard, next_cab_id)
            planner_cabinets.append(cab)
            next_cab_id += 1
        except Exception as exc:
            warnings_out.append(f'Error converting {c.get("code","?")}: {exc}')

    # ── Openings / elements ──
    planner_elements = []
    next_el_id = 1
    for op in payload.get('openings') or []:
        try:
            el = build_element(op, wall_meta, ox, oy, next_el_id)
            if el:
                planner_elements.append(el)
                next_el_id += 1
        except Exception as exc:
            warnings_out.append(f'Error converting opening {op.get("code","?")}: {exc}')

    # ── Room bounding box (from canvas extents) ──
    if planner_walls:
        all_wall_xs = [w['x1'] for w in planner_walls] + [w['x2'] for w in planner_walls]
        all_wall_ys = [w['y1'] for w in planner_walls] + [w['y2'] for w in planner_walls]
        room_w = round((max(all_wall_xs) - min(all_wall_xs)) / SCALE)
        room_d = round((max(all_wall_ys) - min(all_wall_ys)) / SCALE)
    else:
        room_w, room_d = 4000, 3000

    # ── Skirting height from plinth ──
    plinth = payload.get('plinth') or {}
    skirting_h = plinth.get('height') or standard.get('skirting_height_mm', 150)

    # Build base projectDefaults from materials + standard
    base_height = standard.get('base_height_mm', 720)

    planner_data = {
        'room': {'width': room_w, 'depth': room_d, 'ceilingHeight': 2800},
        'walls': planner_walls,
        'wallThickness': WALL_THICKNESS,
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
