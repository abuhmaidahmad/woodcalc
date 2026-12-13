import math

from .geometry import (
    TOL,
    Arc,
    Line,
    OutlineError,
    arc_center_from_radius,
    as_point,
    bbox,
    dist,
    dot,
    infinite_line_circle,
    inside,
    intersections,
    parse_outline,
    sub,
)

FEATURE_TYPES = ('groove', 'v_groove', 'flute_array')
PROFILES = ('flat', 'round', 'v')
V_ANGLES = (60, 90, 120)
DIRECTIONS = ('vertical', 'horizontal', 'angle')
SPACING_ALONG = ('straight', 'arc')
FACES = ('front', 'back')
MAX_FEATURES = 100
MAX_PATH_SEGMENTS = 200
MAX_GROOVES = 2000
MAX_BIT_NAME = 60
MAX_ID = 20
SAMPLE_AT = 0.37
CLEAR_STEP = 0.25
CLEAR_SAMPLES = 40000
BISECT = 40
KIND_NAMES = {'groove': 'Groove', 'v_groove': 'V-groove', 'flute_array': 'Groove array'}


def r2(v):
    return math.floor(v * 100 + 0.5) / 100


def fmt(v):
    s = '%.2f' % r2(v)
    s = s.rstrip('0').rstrip('.')
    return '0' if s in ('-0', '') else s


def label_of(feature, index):
    return f"{KIND_NAMES.get(feature.get('type'), 'Feature')} {index + 1}"


def is_number(v):
    return not isinstance(v, bool) and isinstance(v, (int, float)) and math.isfinite(v)


def number(raw, key, where, index, positive=False, minimum=None, default=None, required=True):
    v = raw.get(key)
    if v is None:
        if default is not None or not required:
            return default
        raise OutlineError('bad_value', f'{where}: {key} is required.', feature=index)
    if not is_number(v):
        raise OutlineError('bad_value', f'{where}: {key} must be a number.', feature=index)
    v = float(v)
    if positive and v <= 0:
        raise OutlineError('bad_value', f'{where}: {key} must be greater than 0.', feature=index)
    if minimum is not None and v < minimum:
        raise OutlineError('bad_value', f'{where}: {key} must be at least {fmt(minimum)}.', feature=index)
    return v


def choice(raw, key, options, where, index, default):
    v = raw.get(key, default)
    if v is None:
        v = default
    if v not in options:
        names = ', '.join(str(o) for o in options)
        raise OutlineError('bad_value', f'{where}: {key} must be one of {names}.', feature=index)
    return v


def clean_path(raw, where, index):
    if not isinstance(raw, dict):
        raise OutlineError('bad_feature', f'{where}: path must be an object with from and segments.', feature=index)
    start = as_point(raw.get('from'), f'{where} path start')
    segs = raw.get('segments')
    if not isinstance(segs, list) or not segs:
        raise OutlineError('bad_feature', f'{where}: the path needs at least one segment.', feature=index)
    if len(segs) > MAX_PATH_SEGMENTS:
        raise OutlineError('bad_feature', f'{where}: at most {MAX_PATH_SEGMENTS} path segments.', feature=index)
    out = []
    for i, seg in enumerate(segs):
        label = f'{where} path segment {i + 1}'
        if not isinstance(seg, dict) or seg.get('type') not in ('line', 'arc'):
            raise OutlineError('bad_feature', f'{label}: type must be "line" or "arc".', feature=index)
        to = as_point(seg.get('to'), label)
        clean = {'type': seg['type'], 'to': [float(to[0]), float(to[1])]}
        if seg['type'] == 'arc':
            clockwise = seg.get('clockwise', False)
            if not isinstance(clockwise, bool):
                raise OutlineError('bad_feature', f'{label}: clockwise must be true or false.', feature=index)
            clean['clockwise'] = clockwise
            if seg.get('center') is not None:
                c = as_point(seg['center'], label)
                clean['center'] = [float(c[0]), float(c[1])]
            else:
                r = seg.get('radius')
                if not is_number(r) or r <= 0:
                    raise OutlineError('bad_feature', f'{label}: an arc needs a center or a positive radius.', feature=index)
                large = seg.get('large', False)
                if not isinstance(large, bool):
                    raise OutlineError('bad_feature', f'{label}: large must be true or false.', feature=index)
                clean['radius'] = float(r)
                clean['large'] = large
        out.append(clean)
    return {'from': [float(start[0]), float(start[1])], 'segments': out}


def clean_feature(raw, index, seen):
    if not isinstance(raw, dict) or raw.get('type') not in FEATURE_TYPES:
        raise OutlineError('bad_feature', f'Feature {index + 1}: type must be one of {", ".join(FEATURE_TYPES)}.', feature=index)
    where = label_of(raw, index)
    fid = raw.get('id')
    if not isinstance(fid, str) or not fid.strip() or len(fid) > MAX_ID:
        raise OutlineError('bad_feature', f'{where}: id must be a short text.', feature=index)
    if fid in seen:
        raise OutlineError('bad_feature', f'{where}: id "{fid}" is used twice.', feature=index)
    seen.add(fid)
    bit = raw.get('bit') or ''
    if not isinstance(bit, str) or len(bit) > MAX_BIT_NAME:
        raise OutlineError('bad_value', f'{where}: bit must be a text of at most {MAX_BIT_NAME} characters.', feature=index)
    out = {
        'id': fid,
        'type': raw['type'],
        'face': choice(raw, 'face', FACES, where, index, 'front'),
        'depth': number(raw, 'depth', where, index, positive=True),
        'bit': bit.strip(),
    }
    if raw['type'] == 'groove':
        out['profile'] = choice(raw, 'profile', ('flat', 'round'), where, index, 'flat')
        out['width'] = number(raw, 'width', where, index, positive=True)
        out['path'] = clean_path(raw.get('path'), where, index)
        return out
    if raw['type'] == 'v_groove':
        out['profile'] = 'v'
        out['angle'] = choice(raw, 'angle', V_ANGLES, where, index, 90)
        out['path'] = clean_path(raw.get('path'), where, index)
        return out
    out['profile'] = choice(raw, 'profile', PROFILES, where, index, 'v')
    if out['profile'] == 'v':
        out['angle'] = choice(raw, 'angle', V_ANGLES, where, index, 90)
    else:
        out['width'] = number(raw, 'width', where, index, positive=True)
    out['spacing'] = number(raw, 'spacing', where, index, positive=True)
    count = raw.get('count')
    if count is not None and (isinstance(count, bool) or not isinstance(count, int) or count < 1):
        raise OutlineError('bad_value', f'{where}: count must be a whole number of at least 1, or empty to fill the face.', feature=index)
    out['count'] = count
    out['direction'] = choice(raw, 'direction', DIRECTIONS, where, index, 'vertical')
    if out['direction'] == 'angle':
        out['direction_angle'] = number(raw, 'direction_angle', where, index)
    out['offset'] = number(raw, 'offset', where, index, minimum=0, required=False)
    out['spacing_along'] = choice(raw, 'spacing_along', SPACING_ALONG, where, index, 'straight')
    edge = raw.get('edge')
    if edge is not None and (isinstance(edge, bool) or not isinstance(edge, int) or edge < 0):
        raise OutlineError('bad_value', f'{where}: edge must be the number of an outline edge.', feature=index)
    out['edge'] = edge if out['spacing_along'] == 'arc' else None
    return out


def clean_features(raw):
    if not isinstance(raw, list):
        raise OutlineError('bad_feature', 'features must be a list.')
    if len(raw) > MAX_FEATURES:
        raise OutlineError('bad_feature', f'At most {MAX_FEATURES} features on one part.')
    seen = set()
    return [clean_feature(f, i, seen) for i, f in enumerate(raw)]


def cut_width(feature):
    depth = feature['depth']
    if feature['profile'] == 'v':
        return 2 * depth * math.tan(math.radians(feature['angle']) / 2)
    width = feature['width']
    if feature['profile'] == 'round' and depth < width / 2:
        return 2 * math.sqrt(depth * (width - depth))
    return width


def build_path(path):
    p = tuple(path['from'])
    segs = []
    for raw in path['segments']:
        to = tuple(raw['to'])
        if raw['type'] == 'line':
            segs.append(Line(p, to))
        else:
            c = tuple(raw['center']) if raw.get('center') is not None else arc_center_from_radius(p, to, raw['radius'], raw.get('large', False), raw['clockwise'], 'Groove path')
            segs.append(Arc(p, to, c, raw['clockwise']))
        p = to
    return segs


def segment_distance(seg, p):
    if seg.kind == 'line':
        e = sub(seg.p1, seg.p0)
        den = dot(e, e)
        t = 0.0 if den <= 0 else min(max(dot(sub(p, seg.p0), e) / den, 0.0), 1.0)
        return dist(p, (seg.p0[0] + e[0] * t, seg.p0[1] + e[1] * t))
    if dist(p, seg.c) > 0 and seg.delta_of(p) <= abs(seg.sweep):
        return abs(dist(p, seg.c) - seg.r)
    return min(dist(p, seg.p0), dist(p, seg.p1))


def sub_segment(seg, a, b):
    if a <= 0 and b >= seg.length:
        return seg
    p0, p1 = seg.point_at(a), seg.point_at(b)
    if seg.kind == 'line':
        return Line(p0, p1)
    return Arc(p0, p1, seg.c, seg.clockwise)


class Region:
    def __init__(self, outline):
        self.contour, self.holes = parse_outline(outline)
        self.boundary = self.contour + [s for h in self.holes for s in h]
        self.hole_boxes = [bbox(h) for h in self.holes]

    def blocked(self, p, clearance):
        for h, (x0, y0, x1, y1) in zip(self.holes, self.hole_boxes):
            if p[0] < x0 - clearance or p[0] > x1 + clearance or p[1] < y0 - clearance or p[1] > y1 + clearance:
                continue
            if inside(h, p):
                return True
            if any(segment_distance(s, p) < clearance for s in h):
                return True
        return False

    def kept_intervals(self, seg, clearance):
        total = seg.length
        n = min(max(1, math.ceil(total / CLEAR_STEP)), CLEAR_SAMPLES)
        ts = [total * i / n for i in range(n + 1)]
        states = [self.blocked(seg.point_at(t), clearance) for t in ts]
        if not any(states):
            return [(0.0, total)]
        edges = []
        for i in range(n):
            if states[i] == states[i + 1]:
                continue
            lo, hi = ts[i], ts[i + 1]
            for _ in range(BISECT):
                mid = (lo + hi) / 2
                if self.blocked(seg.point_at(mid), clearance) == states[i]:
                    lo = mid
                else:
                    hi = mid
            edges.append((lo + hi) / 2)
        out = []
        start = None if states[0] else 0.0
        for e in edges:
            if start is None:
                start = e
            else:
                out.append((start, e))
                start = None
        if start is not None:
            out.append((start, total))
        return [(a, b) for a, b in out if b - a > TOL]

    def clear_pieces(self, segs, clearance):
        if not self.holes:
            return [segs]
        pieces, current = [], []
        for seg in segs:
            total = seg.length
            reached_end = False
            for a, b in self.kept_intervals(seg, clearance):
                if a > TOL and current:
                    pieces.append(current)
                    current = []
                current.append(sub_segment(seg, a, b))
                reached_end = b >= total - TOL
            if not reached_end and current:
                pieces.append(current)
                current = []
        if current:
            pieces.append(current)
        return pieces

    def on_boundary(self, p):
        return any(s.contains(p) for s in self.boundary)

    def strictly_inside(self, p):
        return inside(self.contour, p) and not any(inside(h, p) for h in self.holes)

    def extent(self, n):
        values = []
        for seg in self.contour:
            values += [dot(seg.p0, n), dot(seg.p1, n)]
            if seg.kind == 'arc':
                for sign in (1, -1):
                    q = (seg.c[0] + sign * seg.r * n[0], seg.c[1] + sign * seg.r * n[1])
                    if seg.contains(q):
                        values.append(dot(q, n))
        return min(values), max(values)

    def clip_line(self, origin, d):
        params = []
        for seg in self.boundary:
            if seg.kind == 'line':
                e = sub(seg.p1, seg.p0)
                den = d[0] * e[1] - d[1] * e[0]
                if abs(den) < 1e-12:
                    continue
                w = sub(seg.p0, origin)
                u = (w[0] * e[1] - w[1] * e[0]) / den
                q = (origin[0] + d[0] * u, origin[1] + d[1] * u)
                if seg.contains(q):
                    params.append(u)
            else:
                for q in infinite_line_circle(origin, d, seg.c, seg.r):
                    if seg.contains(q):
                        params.append(dot(sub(q, origin), d))
        params.sort()
        pieces = []
        for u0, u1 in zip(params, params[1:]):
            if u1 - u0 <= TOL:
                continue
            um = u0 + (u1 - u0) * SAMPLE_AT
            mid = (origin[0] + d[0] * um, origin[1] + d[1] * um)
            if self.on_boundary(mid) or not self.strictly_inside(mid):
                continue
            if pieces and abs(pieces[-1][1] - u0) <= TOL:
                pieces[-1][1] = u1
            else:
                pieces.append([u0, u1])
        return [Line((origin[0] + d[0] * a, origin[1] + d[1] * a), (origin[0] + d[0] * b, origin[1] + d[1] * b)) for a, b in pieces]

    def path_exit(self, segs):
        for seg in segs:
            params = [0.0, seg.length]
            for b in self.boundary:
                for q in intersections(seg, b):
                    params.append(seg.param_of(q))
            params.sort()
            for t0, t1 in zip(params, params[1:]):
                if t1 - t0 <= TOL:
                    continue
                m = seg.point_at(t0 + (t1 - t0) * SAMPLE_AT)
                if not self.on_boundary(m) and not inside(self.contour, m):
                    return m
        return None


def direction_vectors(feature):
    if feature['direction'] == 'vertical':
        theta = 90.0
    elif feature['direction'] == 'horizontal':
        theta = 0.0
    else:
        theta = feature['direction_angle'] % 180.0
    t = math.radians(theta)
    d = (math.cos(t), math.sin(t))
    n = (math.sin(t), -math.cos(t))
    if abs(n[0]) < 1e-9:
        n = (0.0, abs(n[1]))
    elif n[0] < 0:
        n = (-n[0], -n[1])
    return d, n


def reference_arc(region, feature, where, index):
    edge = feature.get('edge')
    if edge is not None:
        if edge >= len(region.contour) or region.contour[edge].kind != 'arc':
            raise OutlineError('bad_value', f'{where}: outline edge {edge + 1} is not a curved edge.', feature=index)
        return region.contour[edge]
    arcs = [s for s in region.contour if s.kind == 'arc']
    if not arcs:
        raise OutlineError('no_curve', f'{where}: spacing along the arc needs a curved edge on the outline.', feature=index)
    return max(arcs, key=lambda s: s.length)


def lattice(total, spacing, offset, count):
    if count is not None:
        if offset is None:
            return [total / 2 + (k - (count - 1) / 2) * spacing for k in range(count)]
        return [offset + k * spacing for k in range(count)]
    if offset is None:
        k = math.floor(total / 2 / spacing + 1e-9)
        return [total / 2 + j * spacing for j in range(-k, k + 1)]
    n = math.floor((total - offset) / spacing + 1e-9)
    return [offset + j * spacing for j in range(n + 1)] if offset <= total + TOL else []


def array_grooves(region, feature, width, where, index):
    d, n = direction_vectors(feature)
    lo, hi = region.extent(n)
    spacing = feature['spacing']
    if feature['spacing_along'] == 'arc':
        arc = reference_arc(region, feature, where, index)
        total = arc.length
        to_point = arc.point_at
    else:
        total = hi - lo
        to_point = lambda s: (n[0] * (lo + s), n[1] * (lo + s))
    def fits(s):
        if s < -TOL or s > total + TOL:
            return False
        p = dot(to_point(min(max(s, 0.0), total)), n)
        return p - lo >= width / 2 - TOL and hi - p >= width / 2 - TOL
    if feature['count'] is not None and feature['count'] > MAX_GROOVES:
        raise OutlineError('too_many_grooves', f'{where}: at most {MAX_GROOVES} grooves in one array.', feature=index)
    if spacing < width - TOL:
        raise OutlineError('spacing_too_small', f'{where}: spacing {fmt(spacing)} mm is smaller than the cut width {fmt(width)} mm.', feature=index)
    positions = lattice(total, spacing, feature['offset'], feature['count'])
    if len(positions) > MAX_GROOVES:
        raise OutlineError('too_many_grooves', f'{where}: at most {MAX_GROOVES} grooves in one array.', feature=index)
    if feature['count'] is not None:
        if not all(fits(s) for s in positions):
            fit = len([s for s in lattice(total, spacing, feature['offset'], None) if fits(s)])
            raise OutlineError('too_many', f'{where}: only {fit} grooves fit at {fmt(spacing)} mm spacing.', feature=index)
    else:
        positions = [s for s in positions if fits(s)]
    grooves = []
    for s in positions:
        origin = to_point(min(max(s, 0.0), total))
        lines = region.clip_line(origin, d)
        pieces = [p for line in lines for p in region.clear_pieces([line], width / 2)]
        if pieces:
            grooves.append({'at': dot(origin, n), 'pieces': pieces})
        elif feature['count'] is not None and not lines:
            raise OutlineError('outside', f'{where}: a groove at {fmt(s)} mm does not cross the part.', feature=index)
    if not grooves:
        raise OutlineError('none_fit', f'{where}: no groove fits on the part at this spacing.', feature=index)
    ats = sorted(g['at'] for g in grooves)
    for a, b in zip(ats, ats[1:]):
        if b - a < width - TOL:
            raise OutlineError(
                'spacing_too_small',
                f'{where}: some grooves are only {fmt(b - a)} mm apart, less than the cut width {fmt(width)} mm. Increase the spacing or make the curve shallower.',
                feature=index,
            )
    return grooves


def resolve_feature(region, feature, index, thickness):
    where = label_of(feature, index)
    if feature['depth'] >= thickness - TOL:
        raise OutlineError('too_deep', f'{where}: depth {fmt(feature["depth"])} mm must be less than the part thickness {fmt(thickness)} mm.', feature=index)
    width = cut_width(feature)
    if feature['type'] == 'flute_array':
        grooves = array_grooves(region, feature, width, where, index)
    else:
        segs = build_path(feature['path'])
        for seg in segs:
            if seg.length < TOL:
                raise OutlineError('bad_feature', f'{where}: a path segment has zero length.', feature=index)
        p = region.path_exit(segs)
        if p is not None:
            raise OutlineError('outside', f'{where} runs outside the outline near ({p[0]:.1f}, {p[1]:.1f}).', feature=index, point=[round(p[0], 1), round(p[1], 1)])
        pieces = region.clear_pieces(segs, width / 2)
        if not pieces:
            raise OutlineError('outside', f'{where} lies inside a hole.', feature=index)
        grooves = [{'at': None, 'pieces': pieces}]
    return {'feature': feature, 'index': index, 'cut_width': width, 'grooves': grooves}


def resolve_features(features, outline, thickness):
    region = Region(outline)
    return [resolve_feature(region, f, i, float(thickness)) for i, f in enumerate(features)]


def groove_length(resolved):
    return sum(seg.length for g in resolved['grooves'] for piece in g['pieces'] for seg in piece)


def summarize(resolved_list):
    out = []
    for r in resolved_list:
        f = r['feature']
        out.append({
            'id': f['id'],
            'type': f['type'],
            'profile': f['profile'],
            'face': f['face'],
            'depth_mm': r2(f['depth']),
            'cut_width_mm': r2(r['cut_width']),
            'count': len(r['grooves']),
            'length_mm': r2(groove_length(r)),
        })
    return out


def validate_features(raw, outline, thickness):
    features = clean_features(raw)
    resolved = resolve_features(features, outline, thickness)
    return features, resolved
