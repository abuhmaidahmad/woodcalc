import math

from .outlines import OUTLINE_VERSION

TOL = 0.01
RADIUS_TOL = 0.05
MIN_SEGMENT = 0.1
MAX_SEGMENTS_PER_LOOP = 500
MAX_SEGMENTS_TOTAL = 2000
DECIMALS = 2
TWO_PI = 2 * math.pi


class OutlineError(ValueError):
    def __init__(self, code, message, **detail):
        super().__init__(message)
        self.code = code
        self.message = message
        self.detail = detail

    def as_dict(self):
        return {'code': self.code, 'message': self.message, **self.detail}


def sub(a, b):
    return (a[0] - b[0], a[1] - b[1])


def add(a, b):
    return (a[0] + b[0], a[1] + b[1])


def mul(a, k):
    return (a[0] * k, a[1] * k)


def dot(a, b):
    return a[0] * b[0] + a[1] * b[1]


def cross(a, b):
    return a[0] * b[1] - a[1] * b[0]


def length(a):
    return math.hypot(a[0], a[1])


def dist(a, b):
    return length(sub(a, b))


def unit(a):
    n = length(a)
    return (a[0] / n, a[1] / n)


def left_normal(a):
    return (-a[1], a[0])


def same_point(a, b, tol=TOL * 5):
    return dist(a, b) <= tol


def as_point(value, where):
    if not isinstance(value, (list, tuple)) or len(value) != 2:
        raise OutlineError('bad_point', f'{where}: a point must be [x, y].')
    out = []
    for v in value:
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
            raise OutlineError('bad_point', f'{where}: coordinates must be finite numbers.')
        out.append(float(v))
    return (out[0], out[1])


class Line:
    kind = 'line'

    def __init__(self, p0, p1):
        self.p0, self.p1 = p0, p1

    @property
    def length(self):
        return dist(self.p0, self.p1)

    def tangent_at_start(self):
        return unit(sub(self.p1, self.p0))

    def tangent_at_end(self):
        return unit(sub(self.p1, self.p0))

    def param_of(self, p):
        d = sub(self.p1, self.p0)
        return dot(sub(p, self.p0), d) / dot(d, d) * self.length

    def point_at(self, s):
        return add(self.p0, mul(self.tangent_at_start(), s))

    def contains(self, p, tol=TOL):
        s = self.param_of(p)
        if s < -tol or s > self.length + tol:
            return False
        return dist(self.point_at(max(0.0, min(self.length, s))), p) <= tol

    def offset(self, d):
        n = mul(left_normal(self.tangent_at_start()), d)
        return Line(add(self.p0, n), add(self.p1, n))

    def foot(self, p):
        return self.point_at(self.param_of(p))

    def chord_area(self):
        return cross(self.p0, self.p1) / 2

    def bbox_points(self):
        return [self.p0, self.p1]

    def with_ends(self, p0, p1):
        return Line(p0, p1)

    def reversed(self):
        return Line(self.p1, self.p0)

    def translated(self, d):
        return Line(add(self.p0, d), add(self.p1, d))

    def to_json(self):
        return {'type': 'line', 'to': [self.p1[0], self.p1[1]]}


class Arc:
    kind = 'arc'

    def __init__(self, p0, p1, center, clockwise):
        self.p0, self.p1, self.c, self.clockwise = p0, p1, center, clockwise
        self.r = (dist(p0, center) + dist(p1, center)) / 2
        self.a0 = math.atan2(p0[1] - center[1], p0[0] - center[0])
        a1 = math.atan2(p1[1] - center[1], p1[0] - center[0])
        if clockwise:
            self.sweep = -((self.a0 - a1) % TWO_PI)
        else:
            self.sweep = (a1 - self.a0) % TWO_PI

    @property
    def orientation(self):
        return -1 if self.clockwise else 1

    @property
    def length(self):
        return self.r * abs(self.sweep)

    def angle_of(self, p):
        return math.atan2(p[1] - self.c[1], p[0] - self.c[0])

    def delta_of(self, p):
        a = self.angle_of(p)
        return ((self.a0 - a) if self.clockwise else (a - self.a0)) % TWO_PI

    def param_of(self, p):
        d = self.delta_of(p)
        if d > abs(self.sweep) and d > TWO_PI - TOL / max(self.r, TOL):
            d -= TWO_PI
        return d * self.r

    def point_at(self, s):
        a = self.a0 + self.orientation * s / self.r
        return (self.c[0] + self.r * math.cos(a), self.c[1] + self.r * math.sin(a))

    def tangent_at_angle(self, a):
        return (-math.sin(a) * self.orientation, math.cos(a) * self.orientation)

    def tangent_at_start(self):
        return self.tangent_at_angle(self.a0)

    def tangent_at_end(self):
        return self.tangent_at_angle(self.a0 + self.sweep)

    def contains(self, p, tol=TOL):
        if abs(dist(p, self.c) - self.r) > tol:
            return False
        angtol = tol / max(self.r, tol)
        d = self.delta_of(p)
        return d <= abs(self.sweep) + angtol or d >= TWO_PI - angtol

    def offset(self, d):
        r = self.r - self.orientation * d
        if r <= TOL:
            return None
        return Circle(self.c, r)

    def foot(self, p):
        v = sub(p, self.c)
        return add(self.c, mul(unit(v), self.r))

    def midpoint(self):
        return self.point_at(self.length / 2)

    def chord_area(self):
        return cross(self.p0, self.p1) / 2 + self.r * self.r / 2 * (self.sweep - math.sin(self.sweep))

    def bbox_points(self):
        pts = [self.p0, self.p1]
        edge = RADIUS_TOL / max(self.r, RADIUS_TOL)
        for k in range(4):
            a = k * math.pi / 2
            p = (self.c[0] + self.r * math.cos(a), self.c[1] + self.r * math.sin(a))
            d = self.delta_of(p)
            if edge < d < abs(self.sweep) - edge:
                pts.append(p)
        return pts

    def with_ends(self, p0, p1):
        return Arc(p0, p1, self.c, self.clockwise)

    def reversed(self):
        return Arc(self.p1, self.p0, self.c, not self.clockwise)

    def translated(self, d):
        return Arc(add(self.p0, d), add(self.p1, d), add(self.c, d), self.clockwise)

    def to_json(self):
        return {'type': 'arc', 'to': [self.p1[0], self.p1[1]], 'center': [self.c[0], self.c[1]], 'clockwise': self.clockwise}


class Circle:
    def __init__(self, c, r):
        self.c, self.r = c, r


def arc_center_from_radius(p0, p1, r, large, clockwise, where):
    half = dist(p0, p1) / 2
    if half < TOL:
        raise OutlineError('zero_length', f'{where}: the arc starts and ends at the same point.')
    if r < half - RADIUS_TOL:
        raise OutlineError('radius_too_small', f'{where}: radius {r:g} is smaller than half the distance between its ends ({half:.2f}).')
    h = math.sqrt(max(0.0, r * r - half * half))
    mid = mul(add(p0, p1), 0.5)
    n = left_normal(unit(sub(p1, p0)))
    sign = 1 if clockwise == large else -1
    return add(mid, mul(n, sign * h))


def parse_loop(raw, where):
    if not isinstance(raw, list) or len(raw) < 2:
        raise OutlineError('too_few_segments', f'{where}: a closed outline needs at least 2 segments.')
    if len(raw) > MAX_SEGMENTS_PER_LOOP:
        raise OutlineError('too_many_segments', f'{where}: at most {MAX_SEGMENTS_PER_LOOP} segments.')
    for i, seg in enumerate(raw):
        if not isinstance(seg, dict) or seg.get('type') not in ('line', 'arc'):
            raise OutlineError('bad_segment', f'{where} segment {i + 1}: type must be "line" or "arc".', segment=i)
    ends = [as_point(seg.get('to'), f'{where} segment {i + 1}') for i, seg in enumerate(raw)]
    segments = []
    for i, seg in enumerate(raw):
        label = f'{where} segment {i + 1}'
        p0, p1 = ends[i - 1], ends[i]
        if seg['type'] == 'line':
            segments.append(Line(p0, p1))
            continue
        clockwise = seg.get('clockwise', False)
        if not isinstance(clockwise, bool):
            raise OutlineError('bad_segment', f'{label}: clockwise must be true or false.', segment=i)
        if seg.get('center') is not None:
            c = as_point(seg['center'], label)
        else:
            r = seg.get('radius')
            if isinstance(r, bool) or not isinstance(r, (int, float)) or not math.isfinite(r) or r <= 0:
                raise OutlineError('bad_segment', f'{label}: an arc needs a center or a positive radius.', segment=i)
            large = seg.get('large', False)
            if not isinstance(large, bool):
                raise OutlineError('bad_segment', f'{label}: large must be true or false.', segment=i)
            c = arc_center_from_radius(p0, p1, float(r), large, clockwise, label)
        segments.append(Arc(p0, p1, c, clockwise))
    return segments


def check_segments(loop, where):
    for i, seg in enumerate(loop):
        label = f'{where} segment {i + 1}'
        if dist(seg.p0, seg.p1) < TOL and seg.kind == 'line':
            raise OutlineError('zero_length', f'{label} has zero length.', segment=i)
        if seg.kind == 'arc':
            if dist(seg.p0, seg.p1) < TOL:
                raise OutlineError('zero_length', f'{label}: an arc must not start and end at the same point. Use two arcs for a full circle.', segment=i)
            if abs(dist(seg.p0, seg.c) - dist(seg.p1, seg.c)) > RADIUS_TOL:
                raise OutlineError('bad_arc', f'{label}: the center is not the same distance from both ends of the arc.', segment=i)
        if seg.length < MIN_SEGMENT:
            raise OutlineError('too_short', f'{label} is shorter than {MIN_SEGMENT} mm.', segment=i)


def signed_area(loop):
    return sum(seg.chord_area() for seg in loop)


def perimeter(loop):
    return sum(seg.length for seg in loop)


def bbox(loop):
    pts = [p for seg in loop for p in seg.bbox_points()]
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return (min(xs), min(ys), max(xs), max(ys))


def reverse_loop(loop):
    return [seg.reversed() for seg in reversed(loop)]


def oriented(loop, ccw):
    return loop if (signed_area(loop) > 0) == ccw else reverse_loop(loop)


def line_line(a, b):
    d1, d2 = sub(a.p1, a.p0), sub(b.p1, b.p0)
    den = cross(d1, d2)
    if abs(den) < 1e-12 * max(1.0, length(d1) * length(d2)):
        if abs(cross(d1, sub(b.p0, a.p0))) / max(length(d1), 1e-12) > TOL:
            return []
        return [p for p in (a.p0, a.p1) if b.contains(p)] + [p for p in (b.p0, b.p1) if a.contains(p)]
    t = cross(sub(b.p0, a.p0), d2) / den
    p = add(a.p0, mul(d1, t))
    return [p] if a.contains(p) and b.contains(p) else []


def infinite_line_circle(p0, d, c, r, touch=TOL):
    f = sub(p0, c)
    a = dot(d, d)
    b = 2 * dot(f, d)
    cc = dot(f, f) - r * r
    disc = b * b - 4 * a * cc
    if disc < 0:
        foot_t = -b / (2 * a)
        foot = add(p0, mul(d, foot_t))
        if abs(dist(foot, c) - r) <= touch:
            return [foot]
        return []
    sq = math.sqrt(disc)
    return [add(p0, mul(d, (-b - sq) / (2 * a))), add(p0, mul(d, (-b + sq) / (2 * a)))]


def circle_circle(c0, r0, c1, r1, touch=TOL):
    d = dist(c0, c1)
    if d < 1e-12:
        return None if abs(r0 - r1) <= touch else []
    if d > r0 + r1 + touch or d < abs(r0 - r1) - touch:
        return []
    a = (r0 * r0 - r1 * r1 + d * d) / (2 * d)
    h2 = r0 * r0 - a * a
    h = math.sqrt(h2) if h2 > 0 else 0.0
    e = unit(sub(c1, c0))
    m = add(c0, mul(e, a))
    if h < 1e-9:
        return [m]
    n = left_normal(e)
    return [add(m, mul(n, h)), sub(m, mul(n, h))]


def line_arc(line, arc):
    pts = infinite_line_circle(line.p0, sub(line.p1, line.p0), arc.c, arc.r)
    return [p for p in pts if line.contains(p) and arc.contains(p)]


def arc_arc(a, b):
    pts = circle_circle(a.c, a.r, b.c, b.r)
    if pts is None:
        return [p for p in (a.p0, a.p1) if b.contains(p)] + [p for p in (b.p0, b.p1) if a.contains(p)]
    return [p for p in pts if a.contains(p) and b.contains(p)]


def intersections(a, b):
    if a.kind == 'line' and b.kind == 'line':
        return line_line(a, b)
    if a.kind == 'line':
        return line_arc(a, b)
    if b.kind == 'line':
        return line_arc(b, a)
    return arc_arc(a, b)


def boxes_apart(a, b):
    ax0, ay0, ax1, ay1 = a
    bx0, by0, bx1, by1 = b
    return ax1 < bx0 - TOL or bx1 < ax0 - TOL or ay1 < by0 - TOL or by1 < ay0 - TOL


def seg_box(seg):
    return bbox([seg])


def check_simple(loop, where):
    n = len(loop)
    boxes = [seg_box(s) for s in loop]
    for i in range(n):
        for j in range(i + 1, n):
            if boxes_apart(boxes[i], boxes[j]):
                continue
            shared = []
            if j == i + 1:
                shared.append(loop[i].p1)
            if i == 0 and j == n - 1:
                shared.append(loop[0].p0)
            for p in intersections(loop[i], loop[j]):
                if not any(same_point(p, s) for s in shared):
                    raise OutlineError(
                        'self_intersecting',
                        f'{where} crosses itself between segments {i + 1} and {j + 1} near ({p[0]:.1f}, {p[1]:.1f}).',
                        segments=[i, j], point=[round(p[0], 1), round(p[1], 1)],
                    )


def angle_between(a, b):
    return math.atan2(cross(a, b), dot(a, b))


def winding(loop, p):
    total = 0.0
    for seg in loop:
        change = angle_between(sub(seg.p0, p), sub(seg.p1, p))
        if seg.kind == 'arc' and dist(p, seg.c) < seg.r:
            chord = sub(seg.p1, seg.p0)
            if cross(chord, sub(p, seg.p0)) * cross(chord, sub(seg.midpoint(), seg.p0)) > 0:
                change += TWO_PI * seg.orientation
        total += change
    return round(total / TWO_PI)


def inside(loop, p):
    return winding(loop, p) != 0


def loops_cross(a, b):
    boxes_b = [seg_box(s) for s in b]
    for i, sa in enumerate(a):
        box_a = seg_box(sa)
        for j, sb in enumerate(b):
            if boxes_apart(box_a, boxes_b[j]):
                continue
            pts = intersections(sa, sb)
            if pts:
                return pts[0]
    return None


def sample_point(loop):
    seg = loop[0]
    return seg.point_at(seg.length / 2)


def check_holes(contour, holes):
    for k, hole in enumerate(holes):
        hit = loops_cross(contour, hole)
        if hit is not None:
            raise OutlineError('hole_crosses_outline', f'Hole {k + 1} touches or crosses the outline near ({hit[0]:.1f}, {hit[1]:.1f}).', hole=k)
        if not inside(contour, sample_point(hole)):
            raise OutlineError('hole_outside', f'Hole {k + 1} is outside the outline.', hole=k)
    for k in range(len(holes)):
        for m in range(k + 1, len(holes)):
            hit = loops_cross(holes[k], holes[m])
            if hit is not None:
                raise OutlineError('holes_overlap', f'Holes {k + 1} and {m + 1} touch or overlap near ({hit[0]:.1f}, {hit[1]:.1f}).', holes=[k, m])
            if inside(holes[k], sample_point(holes[m])) or inside(holes[m], sample_point(holes[k])):
                raise OutlineError('holes_overlap', f'Hole {k + 1} and hole {m + 1} are one inside the other.', holes=[k, m])


def rnd(v):
    r = round(v, DECIMALS)
    return 0.0 if r == 0 else r


def rounded_segment(seg):
    p0 = (rnd(seg.p0[0]), rnd(seg.p0[1]))
    p1 = (rnd(seg.p1[0]), rnd(seg.p1[1]))
    if seg.kind == 'line':
        return Line(p0, p1)
    return Arc(p0, p1, (rnd(seg.c[0]), rnd(seg.c[1])), seg.clockwise)


def rounded_loop(loop):
    out = [rounded_segment(s) for s in loop]
    for i in range(len(out)):
        prev = out[i - 1]
        if out[i].p0 != prev.p1:
            out[i] = out[i].with_ends(prev.p1, out[i].p1)
    return out


def loop_to_json(loop):
    return [seg.to_json() for seg in loop]


def validate_loops(contour, holes):
    check_segments(contour, 'Outline')
    check_simple(contour, 'Outline')
    if abs(signed_area(contour)) < TOL:
        raise OutlineError('zero_area', 'The outline has no area.')
    for k, hole in enumerate(holes):
        check_segments(hole, f'Hole {k + 1}')
        check_simple(hole, f'Hole {k + 1}')
        if abs(signed_area(hole)) < TOL:
            raise OutlineError('zero_area', f'Hole {k + 1} has no area.', hole=k)
    check_holes(contour, holes)


def parse_outline(outline):
    if not isinstance(outline, dict):
        raise OutlineError('bad_outline', 'The outline must be an object with contour and holes.')
    holes_raw = outline.get('holes') or []
    if not isinstance(holes_raw, list):
        raise OutlineError('bad_outline', 'holes must be a list of closed contours.')
    contour = parse_loop(outline.get('contour'), 'Outline')
    holes = [parse_loop(h, f'Hole {k + 1}') for k, h in enumerate(holes_raw)]
    total = len(contour) + sum(len(h) for h in holes)
    if total > MAX_SEGMENTS_TOTAL:
        raise OutlineError('too_many_segments', f'At most {MAX_SEGMENTS_TOTAL} segments in one part.')
    return contour, holes


def normalize_loops(contour, holes):
    check_segments(contour, 'Outline')
    for k, hole in enumerate(holes):
        check_segments(hole, f'Hole {k + 1}')
    contour = oriented(contour, ccw=True)
    holes = [oriented(h, ccw=False) for h in holes]
    x0, y0, _, _ = bbox(contour)
    shift = (rnd(-x0), rnd(-y0))
    contour = rounded_loop([s.translated(shift) for s in contour])
    holes = [rounded_loop([s.translated(shift) for s in h]) for h in holes]
    validate_loops(contour, holes)
    return contour, holes, shift


def normalize_outline(outline):
    contour, holes = parse_outline(outline)
    contour, holes, shift = normalize_loops(contour, holes)
    return {'version': OUTLINE_VERSION, 'contour': loop_to_json(contour), 'holes': [loop_to_json(h) for h in holes]}, shift


def measure(outline):
    contour, holes = parse_outline(outline)
    x0, y0, x1, y1 = bbox(contour)
    outer = abs(signed_area(contour))
    cut = sum(abs(signed_area(h)) for h in holes)
    return {
        'area_mm2': round(outer - cut, 2),
        'outer_area_mm2': round(outer, 2),
        'holes_area_mm2': round(cut, 2),
        'perimeter_mm': round(perimeter(contour), 2),
        'holes_perimeter_mm': round(sum(perimeter(h) for h in holes), 2),
        'bbox': {'min_x': rnd(x0), 'min_y': rnd(y0), 'max_x': rnd(x1), 'max_y': rnd(y1),
                 'width': rnd(x1 - x0), 'height': rnd(y1 - y0)},
        'hole_count': len(holes),
        'edges': [
            {'id': f'c{i}', 'type': seg.kind, 'length_mm': round(seg.length, 2)}
            for i, seg in enumerate(contour)
        ],
        'hole_edges': [
            [{'id': f'h{k}s{i}', 'type': seg.kind, 'length_mm': round(seg.length, 2)} for i, seg in enumerate(h)]
            for k, h in enumerate(holes)
        ],
    }
