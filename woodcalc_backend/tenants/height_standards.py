"""Company cabinet height standards (CompanySettings.flags.height_standards).

A height standard is a preset of carcass heights (without the skirting) that the
kitchen planner stamps onto a room and its cabinets: base, skirting/legs, tall,
the list of wall unit heights and how wall units hang. A company with none saved
gets BUILTIN_HEIGHT_STANDARDS -- the two presets the planner has always had --
so nothing changes for it. docs/cabinet-height-standards-spec.md has the details.
"""
import re

MAX_HEIGHT_STANDARDS = 10
MAX_WALL_HEIGHTS = 20
WALL_MOUNTS = ('top_line', 'fixed_bottom')

BUILTIN_HEIGHT_STANDARDS = (
    {
        'id': 'h720', 'name': 'H720',
        'base_height_mm': 720, 'skirting_height_mm': 150, 'tall_height_mm': 2220,
        'wall_heights_mm': [180, 360, 540, 720, 900, 1080], 'default_wall_height_mm': 720,
        'wall_mount': 'fixed_bottom', 'wall_elevation_mm': 1470,
        'drawer_small_mm': 180, 'drawer_big_mm': 360,
    },
    {
        'id': 'h800', 'name': 'H800',
        'base_height_mm': 800, 'skirting_height_mm': 80, 'tall_height_mm': 2220,
        'wall_heights_mm': [200, 400, 600, 800, 1000, 1200], 'default_wall_height_mm': 800,
        'wall_mount': 'fixed_bottom', 'wall_elevation_mm': 1480,
        'drawer_small_mm': 200, 'drawer_big_mm': 400,
    },
)
DEFAULT_BUILTIN_ID = 'h720'

# (min, max) whole mm
RANGES = {
    'base_height_mm': (500, 1000),
    'skirting_height_mm': (0, 250),
    'tall_height_mm': (1500, 3000),
    'wall_height': (150, 1500),
    'wall_top_mm': (500, 3500),
    'wall_elevation_mm': (0, 3500),
    'drawer_small_mm': (50, 1000),
    'drawer_big_mm': (50, 1000),
}
ID_RE = re.compile(r'^[a-z0-9][a-z0-9_-]{0,39}$')


def _mm(value, field, low=None, high=None):
    """A whole number of mm (an int, or a float/str holding one) within [low, high]."""
    if isinstance(value, bool) or value is None:
        raise ValueError(f'{field} must be a whole number of mm.')
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise ValueError(f'{field} must be a whole number of mm.')
    if number != number or number in (float('inf'), float('-inf')) or not number.is_integer():
        raise ValueError(f'{field} must be a whole number of mm.')
    number = int(number)
    if low is not None and not (low <= number <= high):
        raise ValueError(f'{field} must be between {low} and {high} mm.')
    return number


def _clean_one(value, index):
    if not isinstance(value, dict):
        raise ValueError(f'Height standard {index + 1} must be an object.')
    sid = value.get('id')
    if not isinstance(sid, str) or not ID_RE.match(sid):
        raise ValueError(f'Height standard {index + 1}: id must be 1-40 lowercase letters, digits, "-" or "_".')
    label = f'Height standard "{sid}"'
    name = str(value.get('name') or '').strip()
    if not name or len(name) > 60:
        raise ValueError(f'{label}: name must be 1-60 characters.')

    def mm(field, required=True):
        if field not in value or value[field] in (None, ''):
            if required:
                raise ValueError(f'{label}: {field} is required.')
            return None
        low, high = RANGES[field]
        try:
            return _mm(value[field], field, low, high)
        except ValueError as e:
            raise ValueError(f'{label}: {e}')

    base = mm('base_height_mm')
    skirting = mm('skirting_height_mm')
    tall = mm('tall_height_mm')

    walls = value.get('wall_heights_mm')
    if not isinstance(walls, list) or not walls:
        raise ValueError(f'{label}: add at least one wall height.')
    if len(walls) > MAX_WALL_HEIGHTS:
        raise ValueError(f'{label}: at most {MAX_WALL_HEIGHTS} wall heights.')
    low, high = RANGES['wall_height']
    try:
        walls = sorted({_mm(w, 'Each wall height', low, high) for w in walls})
    except ValueError as e:
        raise ValueError(f'{label}: {e}')

    default_wall = value.get('default_wall_height_mm')
    try:
        default_wall = _mm(default_wall, 'default_wall_height_mm')
    except ValueError as e:
        raise ValueError(f'{label}: {e}')
    if default_wall not in walls:
        raise ValueError(f'{label}: the default wall height must be one of its wall heights.')

    mount = value.get('wall_mount') or 'top_line'
    if mount not in WALL_MOUNTS:
        raise ValueError(f'{label}: wall_mount must be one of {list(WALL_MOUNTS)}.')

    base_top = skirting + base
    clean = {
        'id': sid, 'name': name,
        'base_height_mm': base, 'skirting_height_mm': skirting, 'tall_height_mm': tall,
        'wall_heights_mm': walls, 'default_wall_height_mm': default_wall,
        'wall_mount': mount,
    }
    if mount == 'top_line':
        wall_top = mm('wall_top_mm', required=False)
        if wall_top is None:
            wall_top = skirting + tall
        lowest = wall_top - max(walls)
        if lowest < base_top:
            raise ValueError(
                f'{label}: a {max(walls)} mm wall unit hung from the {wall_top} mm top line would end at '
                f'{lowest} mm, below the base top at {base_top} mm.')
        clean['wall_top_mm'] = wall_top
    else:
        elevation = mm('wall_elevation_mm')
        if elevation < base_top:
            raise ValueError(f'{label}: wall units must hang at or above the base top ({base_top} mm).')
        clean['wall_elevation_mm'] = elevation

    small = mm('drawer_small_mm', required=False)
    big = mm('drawer_big_mm', required=False)
    small = base // 4 if small is None else small
    big = base // 2 if big is None else big
    if small * 2 > base:
        raise ValueError(f'{label}: two small drawers ({small} mm each) must fit in the {base} mm base.')
    if big > base:
        raise ValueError(f'{label}: the big drawer ({big} mm) must fit in the {base} mm base.')
    clean['drawer_small_mm'] = small
    clean['drawer_big_mm'] = big
    return clean


def clean_height_standards(value):
    """The validated list of height standards; raises ValueError with a readable message."""
    if not isinstance(value, list) or not value:
        raise ValueError('Add at least one height standard.')
    if len(value) > MAX_HEIGHT_STANDARDS:
        raise ValueError(f'At most {MAX_HEIGHT_STANDARDS} height standards.')
    clean = [_clean_one(v, i) for i, v in enumerate(value)]
    ids = [s['id'] for s in clean]
    if len(set(ids)) != len(ids):
        raise ValueError('Each height standard needs its own id.')
    return clean


def height_standards_for(flags):
    """(standards, default_id) for a company's flags -- the built-ins when none are saved."""
    saved = flags.get('height_standards')
    standards = list(saved) if isinstance(saved, list) and saved else [dict(s) for s in BUILTIN_HEIGHT_STANDARDS]
    ids = [s.get('id') for s in standards]
    default_id = flags.get('default_height_standard')
    if default_id not in ids:
        default_id = DEFAULT_BUILTIN_ID if DEFAULT_BUILTIN_ID in ids else ids[0]
    return standards, default_id


def default_height_standard(company):
    """The company's default height standard (a built-in when it has none saved)."""
    from .models import CompanySettings
    settings = CompanySettings.objects.filter(company=company).first() if company is not None else None
    standards, default_id = height_standards_for(settings.flags if settings else {})
    return next(s for s in standards if s.get('id') == default_id)


def wall_elevation_mm(standard, height_mm):
    """Floor-to-bottom height of a wall unit of height_mm hung per the standard's wall_mount."""
    if standard.get('wall_mount') == 'top_line':
        return standard['wall_top_mm'] - height_mm
    return standard['wall_elevation_mm']


def cabinet_height_stamp(standard):
    """Fields stamped on every planner cabinet (heights.js cabinetHeightStamp)."""
    return {
        'baseHeight': standard['base_height_mm'],
        'skirtingHeight': standard['skirting_height_mm'],
        'tallHeight': standard['tall_height_mm'],
        'heightStandardId': standard['id'],
        'drawerSmall': standard['drawer_small_mm'],
        'drawerBig': standard['drawer_big_mm'],
    }


def project_height_fields(standard):
    """Fields stamped on a room's projectDefaults (heights.js projectHeightFields)."""
    out = {k: v for k, v in cabinet_height_stamp(standard).items() if k not in ('drawerSmall', 'drawerBig')}
    out['wallMount'] = standard.get('wall_mount') or 'fixed_bottom'
    out['heightStandard'] = dict(standard)
    if out['wallMount'] == 'top_line':
        out['wallTop'] = standard['wall_top_mm']
    else:
        out['wallElevation'] = standard['wall_elevation_mm']
    return out


def room_height_standard(planner_data):
    """The height standard a room was set up with (the snapshot the planner stamps on
    projectDefaults.heightStandard), validated; None when the room has none."""
    defaults = planner_data.get('projectDefaults') if isinstance(planner_data, dict) else None
    snapshot = defaults.get('heightStandard') if isinstance(defaults, dict) else None
    if not isinstance(snapshot, dict):
        return None
    try:
        return clean_height_standards([snapshot])[0]
    except ValueError:
        return None
