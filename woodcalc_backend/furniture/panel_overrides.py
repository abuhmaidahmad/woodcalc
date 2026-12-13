import re

from .features import fmt, is_number, r2, validate_features
from .geometry import OutlineError, bbox, parse_loop
from .source import apply_corners, parse_treatments, resolve_source

OVERRIDE_VERSION = 1
ROLE = re.compile(r'^[A-Za-z0-9][A-Za-z0-9_/-]{0,39}$')
MAX_ROLES = 80
MAX_SIZE = 6000
MAX_THICKNESS = 100
FIT_TOL = 0.05


def fail(message, role, field=None):
    detail = {'role': role}
    if field:
        detail['field'] = field
    raise OutlineError('bad_override', message, **detail)


def size_value(raw, key, where, role, maximum):
    v = raw.get(key) if isinstance(raw, dict) else None
    if not is_number(v) or v <= 0 or v > maximum:
        fail(f'{where}: {key} must be a number above 0 and at most {maximum} mm.', role, key)
    return r2(float(v))


def clean_size(raw, where, role):
    if not isinstance(raw, dict):
        fail(f'{where}: size must be an object with width and height.', role, 'size')
    return {'width': size_value(raw, 'width', where, role, MAX_SIZE), 'height': size_value(raw, 'height', where, role, MAX_SIZE)}


def source_box(source):
    base = parse_loop(source.get('contour'), 'Outline')
    contour = apply_corners(base, parse_treatments(source.get('corner_treatments'), len(base)))
    return bbox(contour)


def check_fit(source, size, where, role):
    x0, y0, x1, y1 = source_box(source)
    w, h = size['width'], size['height']
    if abs(x0) > FIT_TOL or abs(y0) > FIT_TOL or abs(x1 - w) > FIT_TOL or abs(y1 - h) > FIT_TOL:
        fail(f'{where}: the outline must keep the full panel size of {fmt(w)} x {fmt(h)} mm '
             f'(it measures {fmt(x1 - x0)} x {fmt(y1 - y0)} mm from {fmt(x0)}, {fmt(y0)}).', role, 'source')


def wrap(error, where, role):
    detail = {k: v for k, v in error.detail.items()}
    return OutlineError(error.code, f'{where}: {error.message}', role=role, **detail)


def clean_override(raw, role):
    where = f'Panel {role}'
    if not isinstance(raw, dict):
        fail(f'{where}: the edit must be an object.', role)
    version = raw.get('version', OVERRIDE_VERSION)
    if version != OVERRIDE_VERSION:
        fail(f'{where}: unknown version {version}.', role, 'version')
    size = clean_size(raw.get('size'), where, role)
    thickness = size_value(raw, 'thickness', where, role, MAX_THICKNESS)
    source = raw.get('source')
    if not isinstance(source, dict):
        fail(f'{where}: source must be an outline source.', role, 'source')
    try:
        check_fit(source, size, where, role)
        outline, source = resolve_source(source)
    except OutlineError as e:
        if e.code == 'bad_override':
            raise
        raise wrap(e, where, role)
    try:
        features, _ = validate_features(raw.get('features') or [], outline, thickness)
    except OutlineError as e:
        raise wrap(e, where, role)
    out = {'version': OVERRIDE_VERSION, 'size': size, 'thickness': thickness, 'source': source, 'outline': outline, 'features': features}
    follows = raw.get('follows')
    if follows is not None:
        if not isinstance(follows, str) or not ROLE.match(follows):
            fail(f'{where}: follows must name another panel.', role, 'follows')
        out['follows'] = follows
    stale = raw.get('stale')
    if stale is not None:
        out['stale'] = clean_size(stale, f'{where} stale size', role)
    return out


def clean_panel_overrides(raw):
    if raw is None:
        return None
    if not isinstance(raw, dict):
        raise OutlineError('bad_override', 'panelOverrides must be an object keyed by panel.')
    if len(raw) > MAX_ROLES:
        raise OutlineError('bad_override', f'At most {MAX_ROLES} edited panels on one unit.')
    out = {}
    for role in sorted(raw):
        if not isinstance(role, str) or not ROLE.match(role):
            raise OutlineError('bad_override', f'"{role}" is not a panel name.', role=str(role))
        out[role] = clean_override(raw[role], role)
    return out


def unit_lists(planner_data):
    if not isinstance(planner_data, dict):
        return []
    found = []
    cabinets = planner_data.get('cabinets')
    if isinstance(cabinets, list):
        found += [('cabinets', i, c) for i, c in enumerate(cabinets) if isinstance(c, dict)]
    design = planner_data.get('design')
    if isinstance(design, dict):
        found.append(('design', None, design))
        closet = design.get('closet')
        units = closet.get('units') if isinstance(closet, dict) else None
        if isinstance(units, list):
            found += [('units', i, u) for i, u in enumerate(units) if isinstance(u, dict)]
    return found


def clean_planner_overrides(planner_data):
    for kind, index, unit in unit_lists(planner_data):
        if 'panelOverrides' not in unit:
            continue
        try:
            cleaned = clean_panel_overrides(unit['panelOverrides'])
        except OutlineError as e:
            e.detail = {**e.detail, 'unit': kind if index is None else f'{kind}[{index}]'}
            raise
        if cleaned:
            unit['panelOverrides'] = cleaned
        else:
            unit.pop('panelOverrides')
    return planner_data
