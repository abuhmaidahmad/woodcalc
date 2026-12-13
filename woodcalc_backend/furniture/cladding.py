import math
import re

from .features import V_ANGLES, clean_features, cut_width, fmt, groove_length, is_number, r2, resolve_features
from .geometry import TOL, OutlineError
from .outlines import rectangle_source
from .source import resolve_source

CLADDING_KEY = 'cladding'
CLADDING_VERSION = 1
MODES = ('strips', 'sheet')
TREATMENTS = ('open', 'insert', 'vgroove')
SIDES = ('convex', 'concave')
CURVE_BY = ('depth', 'radius')
MAX_SIZE = 20000
MAX_PATTERN = 20
MAX_STRIPS = 300
MAX_GAP = 200
MAX_BIT_NAME = 60
DEFAULT_MIN_STRIP_MM = 40
BACKING_MM = 2
INSERT_RECESS_MM = 2
COLOR = re.compile(r'^#[0-9a-fA-F]{6}$')


def fail(message, field=None):
    raise OutlineError('bad_value', message, field=field) if field else OutlineError('bad_value', message)


def number(raw, key, where, positive=True, maximum=MAX_SIZE, required=True, default=None, minimum=None):
    v = raw.get(key) if isinstance(raw, dict) else None
    if v is None or v == '':
        if required:
            fail(f'{where}: {key} is required.', key)
        return default
    if not is_number(v):
        fail(f'{where}: {key} must be a number.', key)
    v = float(v)
    if positive and v <= 0:
        fail(f'{where}: {key} must be greater than 0.', key)
    if minimum is not None and v < minimum:
        fail(f'{where}: {key} must be at least {fmt(minimum)}.', key)
    if maximum is not None and v > maximum:
        fail(f'{where}: {key} must be at most {fmt(maximum)}.', key)
    return v


def text(raw, key, where):
    v = raw.get(key) or ''
    if not isinstance(v, str) or len(v) > MAX_BIT_NAME:
        fail(f'{where}: {key} must be a text of at most {MAX_BIT_NAME} characters.', key)
    return v.strip()


def obj(raw, key):
    v = raw.get(key)
    if v is None:
        return None
    if not isinstance(v, dict):
        fail(f'{key} must be an object.', key)
    return v


def clean_layout(raw):
    if not isinstance(raw, dict):
        fail('layout must be an object with widths or count.', 'layout')
    if raw.get('count') not in (None, ''):
        count = raw['count']
        if isinstance(count, bool) or not isinstance(count, int) or count < 1 or count > MAX_STRIPS:
            fail(f'Layout: count must be a whole number from 1 to {MAX_STRIPS}.', 'layout')
        return {'count': count}
    widths = raw.get('widths')
    if not isinstance(widths, list) or not widths:
        fail('Layout: enter at least one strip width, or a count.', 'layout')
    if len(widths) > MAX_PATTERN:
        fail(f'Layout: at most {MAX_PATTERN} widths in the pattern.', 'layout')
    out = []
    for i, w in enumerate(widths):
        if not is_number(w) or w <= 0 or w > 5000:
            fail(f'Layout: width {i + 1} must be a number from 1 to 5000 mm.', 'layout')
        out.append(float(w))
    return {'widths': out}


def clean_curve(raw, width):
    if raw is None:
        return None
    by = raw.get('by') or 'depth'
    if by not in CURVE_BY:
        fail('Curve: enter the arc depth or the radius.', 'curve')
    side = raw.get('side') or 'convex'
    if side not in SIDES:
        fail(f'Curve: side must be one of {", ".join(SIDES)}.', 'curve')
    if by == 'depth':
        depth = number(raw, 'depth', 'Curve')
        if depth > width / 2 + TOL:
            fail(f'Curve: the arc depth can be at most half the width ({fmt(width / 2)} mm).', 'curve')
        return {'by': 'depth', 'depth': min(depth, width / 2), 'side': side}
    radius = number(raw, 'radius', 'Curve', maximum=None)
    if radius < width / 2 - TOL:
        fail(f'Curve: the radius must be at least half the width ({fmt(width / 2)} mm).', 'curve')
    return {'by': 'radius', 'radius': max(radius, width / 2), 'side': side}


def clean_cladding(raw):
    if not isinstance(raw, dict):
        fail('The cladding settings must be an object.')
    width = number(raw, 'width', 'Cladding')
    height = number(raw, 'height', 'Cladding')
    mode = raw.get('mode') or 'strips'
    if mode not in MODES:
        fail(f'Cladding: mode must be one of {", ".join(MODES)}.', 'mode')
    material = raw.get('material')
    if material is not None and (isinstance(material, bool) or not isinstance(material, int)):
        fail('Cladding: material must be a material id.', 'material')
    gap_raw = obj(raw, 'gap') or {}
    treatment = gap_raw.get('treatment') or ('vgroove' if mode == 'sheet' else 'open')
    if treatment not in TREATMENTS:
        fail(f'Gap: treatment must be one of {", ".join(TREATMENTS)}.', 'gap')
    if mode == 'sheet' and treatment != 'vgroove':
        fail('Gap: one sheet shows its strips with V-grooves. Choose separate strips for open gaps or inserts.', 'gap')
    if mode == 'strips' and treatment == 'vgroove':
        fail('Gap: V-grooves need the one-sheet build mode.', 'gap')
    out = {
        'version': CLADDING_VERSION,
        'width': width,
        'height': height,
        'material': material,
        'thickness': number(raw, 'thickness', 'Cladding', maximum=200, required=False),
        'mode': mode,
        'layout': clean_layout(raw.get('layout')),
        'gap': {
            'width': 0.0 if mode == 'sheet' else number(gap_raw, 'width', 'Gap', positive=False, minimum=0, maximum=MAX_GAP, required=False, default=0.0),
            'treatment': treatment,
        },
        'vgroove': None,
        'curve': clean_curve(obj(raw, 'curve'), width),
        'flutes': None,
        'trim': {'top': None, 'bottom': None, 'returns': None},
        'gap_color': None,
    }
    if mode == 'sheet':
        v = obj(raw, 'vgroove') or {}
        angle = 90 if v.get('angle') is None else v['angle']
        if angle not in V_ANGLES:
            fail(f'V-groove: angle must be one of {", ".join(str(a) for a in V_ANGLES)}.', 'vgroove')
        out['vgroove'] = {'angle': angle, 'depth': number(v, 'depth', 'V-groove', maximum=200), 'bit': text(v, 'bit', 'V-groove')}
    flutes = obj(raw, 'flutes')
    if flutes is not None:
        f = {
            'pitch': number(flutes, 'pitch', 'Fluted band'),
            'width': number(flutes, 'width', 'Fluted band', maximum=500),
            'depth': number(flutes, 'depth', 'Fluted band', maximum=200),
            'bit': text(flutes, 'bit', 'Fluted band'),
            'start': number(flutes, 'start', 'Fluted band', positive=False, minimum=0, maximum=None, required=False, default=0.0),
            'end': number(flutes, 'end', 'Fluted band', maximum=None, required=False),
        }
        if f['width'] > f['pitch'] + TOL:
            fail('Fluted band: the flute width cannot be more than the pitch.', 'flutes')
        if f['end'] is not None and f['end'] <= f['start'] + TOL:
            fail('Fluted band: the end must be after the start.', 'flutes')
        out['flutes'] = f
    trim = obj(raw, 'trim') or {}
    for key in ('top', 'bottom', 'returns'):
        out['trim'][key] = number(trim, key, 'Trim', maximum=2000, required=False)
    color = raw.get('gap_color')
    if color not in (None, ''):
        if not isinstance(color, str) or not COLOR.match(color):
            fail('Gap colour must be a colour like #1c1917.', 'gap_color')
        out['gap_color'] = color.lower()
    return out


def curve_geometry(spec):
    width = spec['width']
    curve = spec['curve']
    if curve is None:
        return {'chord': width, 'depth': 0.0, 'radius': None, 'angle': 0.0, 'developed': width, 'side': None}
    if curve['by'] == 'depth':
        depth = curve['depth']
        radius = (width * width / 4 + depth * depth) / (2 * depth)
    else:
        radius = curve['radius']
        depth = radius - math.sqrt(max(radius * radius - width * width / 4, 0.0))
    angle = 2 * math.asin(min(width / (2 * radius), 1.0))
    return {'chord': width, 'depth': depth, 'radius': radius, 'angle': angle, 'developed': radius * angle, 'side': curve['side']}


def strip_runs(spec, total):
    gap = spec['gap']['width'] if spec['mode'] == 'strips' else 0.0
    layout = spec['layout']
    if 'count' in layout:
        n = layout['count']
        w = (total - (n - 1) * gap) / n
        if w <= TOL:
            fail(f'Layout: {n} strips with {fmt(gap)} mm gaps do not fit in {fmt(total)} mm.', 'layout')
        return [(i * (w + gap), w, w) for i in range(n)]
    widths = layout['widths']
    runs = []
    x = 0.0
    i = 0
    while x < total - TOL:
        if len(runs) >= MAX_STRIPS:
            fail(f'Layout: more than {MAX_STRIPS} strips. Use wider strips.', 'layout')
        nominal = widths[i % len(widths)]
        w = min(nominal, total - x)
        runs.append((x, w, nominal))
        x += w + gap
        i += 1
    return runs


def arc_frame(geo, s, thickness):
    radius = geo['radius']
    phi = (s - geo['developed'] / 2) / radius
    half = geo['angle'] / 2
    if geo['side'] == 'convex':
        point = (radius * math.sin(half) + radius * math.sin(phi), thickness + radius * math.cos(phi) - radius * math.cos(half))
        return point, (math.cos(phi), -math.sin(phi)), (math.sin(phi), math.cos(phi)), math.degrees(phi)
    point = (radius * math.sin(half) + radius * math.sin(phi), thickness + radius * math.cos(half) - radius * math.cos(phi))
    return point, (math.cos(phi), math.sin(phi)), (-math.sin(phi), math.cos(phi)), -math.degrees(phi)


def vec(x, y, z):
    return {'x': r2(x), 'y': r2(y), 'z': r2(z)}


def flat_placement(geo, x0, w, y, thickness):
    if geo['radius'] is None:
        return vec(x0, y, 0), vec(0, 0, 0)
    point, t, n, angle = arc_frame(geo, x0 + w / 2, thickness)
    px = point[0] - t[0] * w / 2 - n[0] * thickness
    pz = point[1] - t[1] * w / 2 - n[1] * thickness
    return vec(px, y, pz), vec(0, angle, 0)


def bend_of(geo, radius=None):
    if geo['radius'] is None:
        return {}
    return {'radius': geo['radius'] if radius is None else radius, 'side': geo['side']}


def bent_position(geo, radius, y, thickness):
    half = geo['angle'] / 2
    shift = (radius - geo['radius']) * math.cos(half)
    z = thickness + shift if geo['side'] == 'convex' else thickness - shift
    return vec(geo['chord'] / 2 - radius * math.sin(half), y, z)


def array(fid, positions, spacing, groove):
    return {'id': fid, 'type': 'flute_array', 'face': 'front', 'direction': 'vertical', 'spacing_along': 'straight',
            'spacing': spacing, 'offset': positions[0], 'count': len(positions), **groove}


def progressions(positions, spacing):
    runs = []
    for p in positions:
        if runs and abs(p - runs[-1][-1] - spacing) <= TOL:
            runs[-1].append(p)
        else:
            runs.append([p])
    return runs


def flute_groove(f):
    return {'profile': 'round', 'width': f['width'], 'depth': f['depth'], 'bit': f['bit']}


def band_of(spec, total):
    f = spec['flutes']
    if f is None:
        return None
    end = total if f['end'] is None else min(f['end'], total)
    if end <= f['start'] + TOL:
        return None
    return f['start'], end


def flute_positions(spec, total, lo, hi):
    f = spec['flutes']
    band = band_of(spec, total)
    if band is None:
        return []
    start, end = band
    out = []
    k = 0
    while True:
        x = start + f['pitch'] / 2 + k * f['pitch']
        if x + f['width'] / 2 > end + TOL:
            break
        if x - f['width'] / 2 >= lo - TOL and x + f['width'] / 2 <= hi + TOL:
            out.append(x - lo)
        k += 1
        if k > 20000:
            break
    return out


def sheet_features(spec, total):
    v = spec['vgroove']
    groove = {'profile': 'v', 'angle': v['angle'], 'depth': v['depth'], 'bit': v['bit']}
    cw = cut_width({'profile': 'v', 'angle': v['angle'], 'depth': v['depth']})
    band = band_of(spec, total)
    layout = spec['layout']
    if 'count' in layout:
        pitch = total / layout['count']
        classes = [[pitch * i for i in range(1, layout['count'])]]
        spacing = pitch
    else:
        widths = layout['widths']
        spacing = sum(widths)
        classes = []
        for j in range(len(widths)):
            first = sum(widths[:j + 1])
            classes.append([first + k * spacing for k in range(math.floor((total - first) / spacing + 1e-9) + 1)])
    features = []
    for positions in classes:
        keep = [x for x in positions if x - cw / 2 >= -TOL and x + cw / 2 <= total + TOL and x < total - TOL
                and not (band and band[0] - cw / 2 - TOL <= x <= band[1] + cw / 2 + TOL)]
        for run in progressions(keep, spacing):
            features.append(array(f'v{len(features) + 1}', run, spacing, groove))
    flutes = flute_positions(spec, total, 0.0, total)
    for run in progressions(flutes, spec['flutes']['pitch'] if flutes else 0):
        features.append(array(f'f{len(features) + 1}', run, spec['flutes']['pitch'], flute_groove(spec['flutes'])))
    return features


def strip_features(spec, total, x0, w):
    flutes = flute_positions(spec, total, x0, x0 + w)
    return [array(f'f{i + 1}', run, spec['flutes']['pitch'], flute_groove(spec['flutes']))
            for i, run in enumerate(progressions(flutes, spec['flutes']['pitch'] if flutes else 0))]


def make_part(kind, label, role, w, h, t, grain, position, rotation, bend=None, features=None):
    return {
        'kind': kind, 'label': label, 'part_role': role,
        'width': r2(w), 'height': r2(h), 'thickness': r2(t),
        'grain_direction': grain, 'features': clean_features(features or []),
        'position': position, 'rotation': rotation, 'bend': bend or {},
    }


def board_fits(w, h, material):
    bw, bh = material.get('board_width'), material.get('board_height')
    if not bw or not bh:
        return True
    return (w <= bw + TOL and h <= bh + TOL) or (w <= bh + TOL and h <= bw + TOL)


def build_cladding(spec, material=None, min_strip=DEFAULT_MIN_STRIP_MM):
    material = material or {}
    thickness = spec['thickness'] or (float(material['board_thickness']) if material.get('board_thickness') else None)
    if not thickness:
        fail('Cladding: enter a thickness, or pick a material with a board thickness.', 'thickness')
    grain = 'height' if material.get('has_grain') else 'none'
    rail_grain = 'width' if material.get('has_grain') else 'none'
    geo = curve_geometry(spec)
    total = r2(geo['developed'])
    trim = spec['trim']
    gap = spec['gap']['width']
    body_y = (trim['bottom'] + gap) if trim['bottom'] else 0.0
    body_h = spec['height'] - body_y - ((trim['top'] + gap) if trim['top'] else 0.0)
    if body_h <= TOL:
        fail('Trim: the rails leave no height for the cladding.', 'trim')
    warnings = []
    parts = []
    extras = []
    bend = bend_of(geo)
    flat = vec(0, 0, 0)

    def long_position(y):
        return vec(0, y, 0) if geo['radius'] is None else bent_position(geo, geo['radius'], y, thickness)

    if spec['mode'] == 'sheet':
        position, rotation = long_position(body_y), flat
        parts.append(make_part('sheet', 'Sheet', 'decor', total, body_h, thickness, grain, position, rotation, bend, sheet_features(spec, total)))
        runs = []
    else:
        runs = strip_runs(spec, total)
        bit = spec['flutes']['width'] if spec['flutes'] else None
        for i, (x0, w, nominal) in enumerate(runs):
            position, rotation = flat_placement(geo, x0, w, body_y, thickness)
            label = f'Strip {i + 1}'
            parts.append(make_part('strip', label, 'decor', w, body_h, thickness, grain, position, rotation, None, strip_features(spec, total, x0, w)))
            if w < nominal - TOL:
                warnings.append({'code': 'remainder', 'part': label, 'message': f'{label} is cut down to {fmt(w)} mm to finish the width.'})
            if w < min_strip - TOL:
                warnings.append({'code': 'narrow_strip', 'part': label, 'message': f'{label} is {fmt(w)} mm wide, under the {fmt(min_strip)} mm minimum strip.'})
            if bit is not None and w < bit - TOL:
                warnings.append({'code': 'narrower_than_bit', 'part': label, 'message': f'{label} is {fmt(w)} mm wide, narrower than the {fmt(bit)} mm flute bit.'})
    if spec['mode'] == 'sheet':
        cw = cut_width({'profile': 'v', **spec['vgroove']})
        layout = spec['layout']
        narrow = min(layout['widths']) if 'widths' in layout else total / layout['count']
        if narrow < cw - TOL:
            warnings.append({'code': 'narrower_than_bit', 'part': 'Sheet', 'message': f'Strips of {fmt(narrow)} mm are narrower than the {fmt(cw)} mm V-groove cut.'})
    if trim['bottom']:
        parts.append(make_part('bottom_rail', 'Bottom rail', 'trim', total, trim['bottom'], thickness, rail_grain, long_position(0), flat, bend))
    if trim['top']:
        parts.append(make_part('top_rail', 'Top rail', 'trim', total, trim['top'], thickness, rail_grain, long_position(spec['height'] - trim['top']), flat, bend))
    if trim['returns']:
        parts.append(make_part('left_return', 'Left return', 'trim', trim['returns'], spec['height'], thickness, grain, vec(0, 0, 0), vec(0, -90, 0)))
        parts.append(make_part('right_return', 'Right return', 'trim', trim['returns'], spec['height'], thickness, grain, vec(spec['width'], 0, trim['returns']), vec(0, 90, 0)))
    oversize = {}
    for p in parts:
        if not board_fits(p['width'], p['height'], material):
            oversize.setdefault((p['width'], p['height']), []).append(p['label'])
    for (w, h), labels in oversize.items():
        who = f'{labels[0]} is' if len(labels) == 1 else f'{len(labels)} parts ({labels[0]} and others) are'
        warnings.append({'code': 'board_limit', 'part': labels[0],
                         'message': f"{who} {fmt(w)} x {fmt(h)} mm, larger than the board {fmt(material['board_width'])} x {fmt(material['board_height'])} mm."})
    resolved = []
    for p in parts:
        if not p['features']:
            continue
        outline = resolve_source(rectangle_source(p['width'], p['height']))[0]
        try:
            resolved.append((p, resolve_features(p['features'], outline, p['thickness'])))
        except OutlineError as e:
            raise OutlineError(e.code, f"{p['label']}: {e.message}", field='grooves')
    if spec['mode'] == 'strips' and spec['gap']['treatment'] == 'insert' and gap > TOL:
        for x0, w, _ in runs[:-1]:
            position, rotation = flat_placement(geo, x0 + w, gap, body_y, thickness - INSERT_RECESS_MM)
            extras.append({'kind': 'insert', 'size': vec(gap, body_h, thickness - INSERT_RECESS_MM), 'position': position, 'rotation': rotation, 'bend': {}})
    if spec['gap_color'] and spec['mode'] == 'strips':
        if geo['radius'] is None:
            extras.insert(0, {'kind': 'backing', 'size': vec(total, body_h, BACKING_MM), 'position': vec(0, body_y, -BACKING_MM), 'rotation': flat, 'bend': {}})
        else:
            radius = geo['radius'] - thickness if geo['side'] == 'convex' else geo['radius'] + thickness
            extras.insert(0, {'kind': 'backing', 'size': vec(radius * geo['angle'], body_h, BACKING_MM),
                              'position': bent_position(geo, radius, body_y, thickness), 'rotation': flat, 'bend': bend_of(geo, radius)})
    return {
        'geometry': {
            'chord': r2(geo['chord']), 'depth': r2(geo['depth']), 'radius': None if geo['radius'] is None else r2(geo['radius']),
            'angle': r2(math.degrees(geo['angle'])), 'developed': total, 'side': geo['side'],
            'thickness': r2(thickness), 'body_y': r2(body_y), 'body_height': r2(body_h),
        },
        'strips': [{'x': r2(x0), 'width': r2(w)} for x0, w, _ in runs],
        'parts': parts,
        'extras': extras,
        'warnings': warnings,
        'bom': bom(spec, parts, resolved, runs, body_h),
    }


def bom(spec, parts, resolved, runs, body_h):
    body = [p for p in parts if p['part_role'] == 'decor']
    area = sum(p['width'] * p['height'] for p in body) / 1e6
    grooves = {}
    for part, rs in resolved:
        for r in rs:
            f = r['feature']
            size = f"V{f['angle']}" if f['profile'] == 'v' else f"R{fmt(f['width'])}"
            key = (f['bit'] or size, f['profile'], f['depth'])
            row = grooves.setdefault(key, {'bit': f['bit'] or size, 'profile': f['profile'], 'depth': r2(f['depth']), 'count': 0, 'length': 0.0})
            row['count'] += len(r['grooves'])
            row['length'] += groove_length(r)
    trim = []
    for p in parts:
        if p['part_role'] == 'trim':
            run = p['width'] if p['kind'] in ('top_rail', 'bottom_rail') else p['height']
            trim.append({'label': p['label'], 'length_m': r2(run / 1000)})
    inserts = 0.0
    if spec['mode'] == 'strips' and spec['gap']['treatment'] == 'insert' and spec['gap']['width'] > TOL:
        inserts = max(len(runs) - 1, 0) * body_h / 1000
    return {
        'pieces': len(body),
        'area_m2': r2(area),
        'grooves': [{k: v for k, v in row.items() if k != 'length'} | {'length_m': r2(row['length'] / 1000)} for row in grooves.values()],
        'trim': trim,
        'trim_m': r2(sum(t['length_m'] for t in trim)),
        'insert_m': r2(inserts),
    }
