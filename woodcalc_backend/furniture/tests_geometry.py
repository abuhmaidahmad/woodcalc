import json
import math
from pathlib import Path

from django.test import SimpleTestCase

from .geometry import Arc, Line, OutlineError, measure, normalize_outline, parse_outline
from .source import resolve_source

CASES = json.loads((Path(__file__).parent / 'outline_cases' / 'cases.json').read_text())


def resolve(case):
    if 'outline_source' in case:
        return resolve_source(case['outline_source'])[0]
    return normalize_outline(case['outline'])[0]


def dense_points(loop):
    pts = []
    for seg in loop:
        if seg.kind == 'line':
            pts.append(seg.p0)
            continue
        steps = max(8, int(abs(seg.sweep) / 0.0005))
        pts.extend(seg.point_at(seg.length * k / steps) for k in range(steps))
    return pts


def shoelace(pts):
    return sum(pts[i - 1][0] * pts[i][1] - pts[i][0] * pts[i - 1][1] for i in range(len(pts))) / 2


class OutlineCaseTests(SimpleTestCase):
    def test_valid_cases_measure_as_expected(self):
        for case in CASES:
            if 'error' in case:
                continue
            with self.subTest(case['name']):
                outline = resolve(case)
                m = measure(outline)
                e = case['expected']
                self.assertAlmostEqual(m['area_mm2'], e['area_mm2'], delta=0.02)
                self.assertAlmostEqual(m['perimeter_mm'], e['perimeter_mm'], delta=0.02)
                self.assertEqual((m['bbox']['width'], m['bbox']['height']), (e['width'], e['height']))
                self.assertEqual((m['bbox']['min_x'], m['bbox']['min_y']), (0, 0))
                self.assertEqual(len(outline['contour']), e['segments'])
                self.assertEqual(m['hole_count'], e['holes'])
                if 'first_to' in e:
                    self.assertEqual(outline['contour'][0]['to'], e['first_to'])

    def test_error_cases_are_rejected_with_their_code(self):
        for case in CASES:
            if 'error' not in case:
                continue
            with self.subTest(case['name']):
                with self.assertRaises(OutlineError) as ctx:
                    resolve(case)
                self.assertEqual(ctx.exception.code, case['error'], ctx.exception.message)

    def test_area_and_bbox_match_a_dense_sampling(self):
        for case in CASES:
            if 'error' in case:
                continue
            with self.subTest(case['name']):
                outline = resolve(case)
                contour, holes = parse_outline(outline)
                pts = dense_points(contour)
                expected = shoelace(pts) + sum(shoelace(dense_points(h)) for h in holes)
                m = measure(outline)
                self.assertAlmostEqual(m['area_mm2'], expected, delta=max(1.0, expected * 1e-5))
                self.assertAlmostEqual(max(p[1] for p in pts), m['bbox']['max_y'], delta=0.05)
                self.assertAlmostEqual(max(p[0] for p in pts), m['bbox']['max_x'], delta=0.05)

    def test_contour_is_counter_clockwise_and_holes_clockwise(self):
        for case in CASES:
            if 'error' in case:
                continue
            with self.subTest(case['name']):
                contour, holes = parse_outline(resolve(case))
                self.assertGreater(shoelace(dense_points(contour)), 0)
                for h in holes:
                    self.assertLess(shoelace(dense_points(h)), 0)

    def test_normalizing_twice_changes_nothing(self):
        for case in CASES:
            if 'error' in case:
                continue
            with self.subTest(case['name']):
                once = resolve(case)
                twice, shift = normalize_outline(once)
                self.assertEqual(twice, once)
                self.assertEqual(shift, (0.0, 0.0))

    def test_only_lines_and_arcs_with_centers_are_stored(self):
        for case in CASES:
            if 'error' in case:
                continue
            outline = resolve(case)
            for seg in outline['contour'] + [s for h in outline['holes'] for s in h]:
                self.assertIn(seg['type'], ('line', 'arc'))
                if seg['type'] == 'arc':
                    self.assertEqual(set(seg), {'type', 'to', 'center', 'clockwise'})


class CornerTests(SimpleTestCase):
    def headboard(self):
        return next(c for c in CASES if c['name'] == 'headboard')

    def test_round_corners_are_tangent_to_both_neighbours(self):
        contour, _ = parse_outline(resolve(self.headboard()))
        for i, seg in enumerate(contour):
            prev = contour[i - 1]
            a, b = prev.tangent_at_end(), seg.tangent_at_start()
            self.assertAlmostEqual(a[0] * b[1] - a[1] * b[0], 0, delta=2e-3, msg=f'segment {i}')
            self.assertGreater(a[0] * b[0] + a[1] * b[1], 0.99)

    def test_round_corners_have_the_typed_radius(self):
        contour, _ = parse_outline(resolve(self.headboard()))
        fillets = [s for s in contour if s.kind == 'arc' and s.r < 100]
        self.assertEqual(len(fillets), 4)
        for f in fillets:
            self.assertAlmostEqual(f.r, 40, delta=0.02)
            self.assertFalse(f.clockwise)

    def test_concave_top_arc_is_kept(self):
        contour, _ = parse_outline(resolve(self.headboard()))
        top = [s for s in contour if s.kind == 'arc' and s.r > 1000]
        self.assertEqual(len(top), 1)
        self.assertTrue(top[0].clockwise)
        self.assertAlmostEqual(top[0].r, 1560, delta=0.05)
        lowest = min(p[1] for p in dense_points([top[0]]))
        self.assertAlmostEqual(lowest, 530, delta=0.05)

    def test_concave_corner_round_turns_the_other_way(self):
        notch = {'contour': [
            {'type': 'line', 'to': [300, 0]}, {'type': 'line', 'to': [300, 300]}, {'type': 'line', 'to': [150, 300]},
            {'type': 'line', 'to': [150, 150]}, {'type': 'line', 'to': [0, 150]}, {'type': 'line', 'to': [0, 0]}],
            'corner_treatments': [{'vertex': 4, 'type': 'round', 'size': 20}]}
        outline, _ = resolve_source(notch)
        arcs = [s for s in outline['contour'] if s['type'] == 'arc']
        self.assertEqual(len(arcs), 1)
        self.assertTrue(arcs[0]['clockwise'])
        self.assertEqual(arcs[0]['center'], [130.0, 170.0])
        m = measure(outline)
        self.assertAlmostEqual(m['area_mm2'], 300 * 300 - 150 * 150 + 400 * (1 - math.pi / 4), delta=0.02)

    def test_chamfer_on_line_and_arc(self):
        source = {'contour': [{'type': 'line', 'to': [200, 0]}, {'type': 'arc', 'to': [0, 0], 'center': [100, 0], 'clockwise': False}],
                  'corner_treatments': [{'vertex': 1, 'type': 'chamfer', 'size': 20}]}
        outline, _ = resolve_source(source)
        types = [s['type'] for s in outline['contour']]
        self.assertEqual(sorted(types), ['arc', 'line', 'line'])
        contour, _ = parse_outline(outline)
        chamfer = next(s for s in contour if s.kind == 'line' and s.length < 50)
        self.assertAlmostEqual(dist2(chamfer.p0, (180, 0)) ** 0.5, 0, delta=0.01)

    def test_source_is_shifted_with_the_outline(self):
        source = {'contour': [{'type': 'line', 'to': [600, 100]}, {'type': 'line', 'to': [600, 500]},
                              {'type': 'line', 'to': [100, 500]}, {'type': 'line', 'to': [100, 100]}],
                  'holes': [{'type': 'circle', 'cx': 350, 'cy': 300, 'diameter': 50}]}
        outline, shifted = resolve_source(source)
        self.assertEqual(shifted['holes'][0]['cx'], 250)
        self.assertEqual(shifted['holes'][0]['cy'], 200)
        self.assertEqual(shifted['contour'][0]['to'], [500, 0])
        self.assertEqual(resolve_source(shifted)[0], outline)

    def test_corner_treatment_errors(self):
        rect = [{'type': 'line', 'to': [100, 0]}, {'type': 'line', 'to': [100, 50]}, {'type': 'line', 'to': [0, 50]}, {'type': 'line', 'to': [0, 0]}]
        for treatments, code in (
            ([{'vertex': 9, 'type': 'round', 'size': 5}], 'bad_corner'),
            ([{'vertex': 0, 'type': 'fillet', 'size': 5}], 'bad_corner'),
            ([{'vertex': 0, 'type': 'round', 'size': 5}, {'vertex': 0, 'type': 'chamfer', 'size': 5}], 'bad_corner'),
            ([{'vertex': 0, 'type': 'round', 'size': 0}], 'bad_value'),
        ):
            with self.subTest(code=code, treatments=treatments):
                with self.assertRaises(OutlineError) as ctx:
                    resolve_source({'contour': rect, 'corner_treatments': treatments})
                self.assertEqual(ctx.exception.code, code)

    def test_typed_size_is_kept_and_checked(self):
        rect = [{'type': 'line', 'to': [100, 0]}, {'type': 'line', 'to': [100, 50]}, {'type': 'line', 'to': [0, 50]}, {'type': 'line', 'to': [0, 0]}]
        _, source = resolve_source({'contour': rect, 'nominal': {'width': 100, 'height': 50}})
        self.assertEqual(source['nominal'], {'width': 100, 'height': 50})
        for nominal in ({'width': 0, 'height': 50}, {'width': 100}, 'big'):
            with self.subTest(nominal=nominal):
                with self.assertRaises(OutlineError) as ctx:
                    resolve_source({'contour': rect, 'nominal': nominal})
                self.assertEqual(ctx.exception.code, 'bad_value')

    def test_straight_vertex_cannot_be_rounded(self):
        source = {'contour': [{'type': 'line', 'to': [50, 0]}, {'type': 'line', 'to': [100, 0]}, {'type': 'line', 'to': [100, 50]},
                              {'type': 'line', 'to': [0, 50]}, {'type': 'line', 'to': [0, 0]}],
                  'corner_treatments': [{'vertex': 1, 'type': 'round', 'size': 5}]}
        with self.assertRaises(OutlineError) as ctx:
            resolve_source(source)
        self.assertEqual(ctx.exception.code, 'corner_straight')


def dist2(a, b):
    return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2


class PrimitiveTests(SimpleTestCase):
    def test_arc_bbox_includes_bulge(self):
        arc = Arc((100, 0), (-100, 0), (0, 0), False)
        xs = [p[1] for p in arc.bbox_points()]
        self.assertAlmostEqual(max(xs), 100)

    def test_clockwise_arc_sweep_is_negative(self):
        arc = Arc((100, 0), (0, 100), (0, 0), True)
        self.assertAlmostEqual(arc.sweep, -1.5 * math.pi)
        self.assertAlmostEqual(arc.length, 150 * math.pi)

    def test_line_param(self):
        line = Line((0, 0), (10, 0))
        self.assertTrue(line.contains((5, 0)))
        self.assertFalse(line.contains((11, 0)))
