import math

from .geometry import (
    TOL, Arc, Line, OutlineError, add, circle_circle, cross, dist, infinite_line_circle,
    loop_to_json, mul, normalize_loops, parse_loop, sub,
)
from .outlines import OUTLINE_VERSION

HOLE_TYPES = ('rect', 'slot', 'circle', 'free')
CORNER_TYPES = ('round', 'chamfer')
PARALLEL = 1e-6


def number(spec, key, where, minimum=None, default=None, positive=False):
    v = spec.get(key, default)
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        raise OutlineError('bad_value', f'{where}: {key} must be a number.')
    v = float(v)
    if positive and v <= 0:
        raise OutlineError('bad_value', f'{where}: {key} must be greater than 0.')
    if minimum is not None and v < minimum:
        raise OutlineError('bad_value', f'{where}: {key} must be at least {minimum:g}.')
    return v


def meet(a, b):
    if a is None or b is None:
        return []
    if isinstance(a, Line) and isinstance(b, Line):
        d1, d2 = sub(a.p1, a.p0), sub(b.p1, b.p0)
        den = cross(d1, d2)
        if abs(den) < PARALLEL * dist(a.p0, a.p1) * dist(b.p0, b.p1):
            return []
        t = cross(sub(b.p0, a.p0), d2) / den
        return [add(a.p0, mul(d1, t))]
    if isinstance(a, Line):
        return infinite_line_circle(a.p0, sub(a.p1, a.p0), b.c, b.r)
    if isinstance(b, Line):
        return infinite_line_circle(b.p0, sub(b.p1, b.p0), a.c, a.r)
    pts = circle_circle(a.c, a.r, b.c, b.r)
    return pts or []


def turn(incoming, outgoing):
    return cross(incoming.tangent_at_end(), outgoing.tangent_at_start())


def round_corner(incoming, outgoing, r, where):
    t = turn(incoming, outgoing)
    if abs(t) < PARALLEL:
        raise OutlineError('corner_straight', f'{where}: the segments meet in a straight line, there is no corner to round.')
    side = 1 if t > 0 else -1
    candidates = meet(incoming.offset(side * r), outgoing.offset(side * r))
    vertex = incoming.p1
    candidates = sorted(candidates, key=lambda c: dist(c, vertex))
    for c in candidates:
        ta, tb = incoming.foot(c), outgoing.foot(c)
        if incoming.contains(ta) and outgoing.contains(tb):
            return ta, Arc(ta, tb, c, side < 0), tb
    raise OutlineError('corner_too_large', f'{where}: radius {r:g} does not fit between the neighbouring segments.')


def chamfer_corner(incoming, outgoing, s, where):
    if abs(turn(incoming, outgoing)) < PARALLEL:
        raise OutlineError('corner_straight', f'{where}: the segments meet in a straight line, there is no corner to chamfer.')
    if s >= incoming.length - TOL or s >= outgoing.length - TOL:
        raise OutlineError('corner_too_large', f'{where}: chamfer {s:g} is longer than a neighbouring segment.')
    ta = incoming.point_at(incoming.length - s)
    tb = outgoing.point_at(s)
    return ta, Line(ta, tb), tb


def parse_treatments(raw, count):
    if raw in (None, ''):
        return {}
    if not isinstance(raw, list):
        raise OutlineError('bad_corner', 'corner_treatments must be a list.')
    out = {}
    for spec in raw:
        if not isinstance(spec, dict):
            raise OutlineError('bad_corner', 'Each corner treatment must be an object.')
        vertex = spec.get('vertex')
        if isinstance(vertex, bool) or not isinstance(vertex, int) or not 0 <= vertex < count:
            raise OutlineError('bad_corner', f'Corner treatment vertex must be a whole number from 0 to {count - 1}.')
        if vertex in out:
            raise OutlineError('bad_corner', f'Corner {vertex + 1} has more than one treatment.', vertex=vertex)
        kind = spec.get('type')
        if kind not in CORNER_TYPES:
            raise OutlineError('bad_corner', f'Corner {vertex + 1}: type must be "round" or "chamfer".', vertex=vertex)
        size = number(spec, 'size', f'Corner {vertex + 1}', positive=True)
        out[vertex] = (kind, size)
    return out


def apply_corners(loop, treatments):
    n = len(loop)
    if not treatments:
        return loop
    corners = {}
    for vertex, (kind, size) in treatments.items():
        incoming, outgoing = loop[vertex - 1], loop[vertex]
        where = f'Corner {vertex + 1}'
        corners[vertex] = (round_corner if kind == 'round' else chamfer_corner)(incoming, outgoing, size, where)
    out = []
    for i, seg in enumerate(loop):
        start = corners[i][2] if i in corners else seg.p0
        end = corners[(i + 1) % n][0] if (i + 1) % n in corners else seg.p1
        s0, s1 = seg.param_of(start), seg.param_of(end)
        if s1 < s0 - TOL:
            raise OutlineError('corner_too_large', f'The corners at both ends of segment {i + 1} overlap. Use smaller sizes.', segment=i)
        if i in corners:
            out.append(corners[i][1])
        if s1 - s0 > TOL:
            out.append(seg.with_ends(start, end))
    return out


def rotate(p, angle):
    c, s = math.cos(angle), math.sin(angle)
    return (p[0] * c - p[1] * s, p[0] * s + p[1] * c)


def place(loop, center, angle):
    def tr(p):
        return add(rotate(p, angle), center)
    out = []
    for seg in loop:
        if seg.kind == 'line':
            out.append(Line(tr(seg.p0), tr(seg.p1)))
        else:
            out.append(Arc(tr(seg.p0), tr(seg.p1), tr(seg.c), seg.clockwise))
    return out


def circle_loop(r):
    a, b = (r, 0.0), (-r, 0.0)
    return [Arc(a, b, (0.0, 0.0), False), Arc(b, a, (0.0, 0.0), False)]


def slot_loop(length, width, where):
    r = width / 2
    a = length / 2 - r
    if a < -TOL:
        raise OutlineError('bad_value', f'{where}: the slot length must be at least its width.')
    if a <= TOL:
        return circle_loop(r)
    p = [(-a, -r), (a, -r), (a, r), (-a, r)]
    return [Line(p[0], p[1]), Arc(p[1], p[2], (a, 0.0), False), Line(p[2], p[3]), Arc(p[3], p[0], (-a, 0.0), False)]


def rect_loop(width, height, radius, where):
    w, h = width / 2, height / 2
    p = [(-w, -h), (w, -h), (w, h), (-w, h)]
    loop = [Line(p[i - 1], p[i]) for i in range(4)]
    if radius <= 0:
        return loop
    if radius > min(width, height) / 2 + TOL:
        raise OutlineError('corner_too_large', f'{where}: corner radius {radius:g} is more than half the width or height.')
    radius = min(radius, min(width, height) / 2)
    return apply_corners(loop, {i: ('round', radius) for i in range(4)})


def hole_loop(spec, k):
    where = f'Hole {k + 1}'
    if not isinstance(spec, dict) or spec.get('type') not in HOLE_TYPES:
        raise OutlineError('bad_hole', f'{where}: type must be one of {", ".join(HOLE_TYPES)}.', hole=k)
    kind = spec['type']
    if kind == 'free':
        return parse_loop(spec.get('contour'), where)
    center = (number(spec, 'cx', where), number(spec, 'cy', where))
    angle = math.radians(number(spec, 'angle', where, default=0))
    if kind == 'circle':
        loop = circle_loop(number(spec, 'diameter', where, positive=True) / 2)
    elif kind == 'slot':
        loop = slot_loop(number(spec, 'length', where, positive=True), number(spec, 'width', where, positive=True), where)
    else:
        loop = rect_loop(number(spec, 'width', where, positive=True), number(spec, 'height', where, positive=True),
                         number(spec, 'corner_radius', where, minimum=0, default=0), where)
    return place(loop, center, angle)


def shift_point(p, shift):
    return [round(p[0] + shift[0], 2) + 0.0, round(p[1] + shift[1], 2) + 0.0]


def shift_segments(raw, shift):
    out = []
    for seg in raw:
        moved = {**seg, 'to': shift_point(seg['to'], shift)}
        if seg.get('center') is not None:
            moved['center'] = shift_point(seg['center'], shift)
        out.append(moved)
    return out


def shifted_source(source, shift):
    holes = []
    for spec in source.get('holes') or []:
        if spec['type'] == 'free':
            holes.append({**spec, 'contour': shift_segments(spec['contour'], shift)})
        else:
            moved = shift_point((spec['cx'], spec['cy']), shift)
            holes.append({**spec, 'cx': moved[0], 'cy': moved[1]})
    return {
        **source,
        'version': OUTLINE_VERSION,
        'contour': shift_segments(source['contour'], shift),
        'holes': holes,
        'corner_treatments': list(source.get('corner_treatments') or []),
    }


def check_nominal(source):
    nominal = source.get('nominal')
    if nominal is None:
        return
    if not isinstance(nominal, dict):
        raise OutlineError('bad_value', 'nominal must be an object with width and height.')
    for key in ('width', 'height'):
        number(nominal, key, 'Typed size', positive=True)


def resolve_source(source):
    if not isinstance(source, dict):
        raise OutlineError('bad_outline', 'outline_source must be an object.')
    check_nominal(source)
    holes_raw = source.get('holes') or []
    if not isinstance(holes_raw, list):
        raise OutlineError('bad_outline', 'outline_source holes must be a list.')
    base = parse_loop(source.get('contour'), 'Outline')
    contour = apply_corners(base, parse_treatments(source.get('corner_treatments'), len(base)))
    holes = [hole_loop(spec, k) for k, spec in enumerate(holes_raw)]
    contour, holes, shift = normalize_loops(contour, holes)
    outline = {'version': OUTLINE_VERSION, 'contour': loop_to_json(contour), 'holes': [loop_to_json(h) for h in holes]}
    return outline, shifted_source(source, shift)


def source_from_outline(outline):
    return {
        'version': OUTLINE_VERSION,
        'contour': outline['contour'],
        'holes': [{'type': 'free', 'contour': h} for h in outline['holes']],
        'corner_treatments': [],
    }
