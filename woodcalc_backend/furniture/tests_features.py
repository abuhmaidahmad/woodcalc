import json
import math
from pathlib import Path

from django.test import SimpleTestCase

from .features import Region, clean_features, cut_width, reference_arc, resolve_features, summarize
from .geometry import OutlineError
from .outlines import rectangle_source
from .source import resolve_source
from .tests import FurnitureTestBase

CASES = json.loads((Path(__file__).parent / 'outline_cases' / 'feature_cases.json').read_text())


def outline_of(case):
    source = rectangle_source(*case['rect']) if 'rect' in case else case['outline_source']
    return resolve_source(source)[0]


def arc_crossings(outline, feature, resolved):
    arc = reference_arc(Region(outline), feature, '', 0)
    params = []
    for groove in resolved['grooves']:
        for piece in groove['pieces']:
            for seg in piece:
                for end in (seg.p0, seg.p1):
                    if arc.contains(end, tol=0.05):
                        params.append(arc.param_of(end))
    return sorted(params)


class FeatureCaseTests(SimpleTestCase):
    def test_shared_cases(self):
        for case in CASES:
            with self.subTest(case['name']):
                outline = outline_of(case)
                if 'error' in case:
                    with self.assertRaises(OutlineError) as ctx:
                        resolve_features(clean_features(case['features']), outline, case['thickness'])
                    self.assertEqual(ctx.exception.code, case['error']['code'])
                    self.assertEqual(ctx.exception.message, case['error']['message'])
                    self.assertEqual(ctx.exception.detail.get('feature'), case['error'].get('feature'))
                    continue
                resolved = resolve_features(clean_features(case['features']), outline, case['thickness'])
                self.assertEqual(summarize(resolved), case['expected'])

    def test_grooves_stay_clear_of_holes(self):
        for name in ('array_split_by_hole', 'groove_skips_hole', 'arc_groove_skips_hole'):
            case = next(c for c in CASES if c['name'] == name)
            with self.subTest(name):
                outline = outline_of(case)
                region = Region(outline)
                for r in resolve_features(clean_features(case['features']), outline, case['thickness']):
                    clearance = r['cut_width'] / 2 - 0.01
                    for groove in r['grooves']:
                        for piece in groove['pieces']:
                            for seg in piece:
                                for k in range(51):
                                    self.assertFalse(region.blocked(seg.point_at(seg.length * k / 50), clearance))

    def test_spacing_along_the_arc_is_equal(self):
        for case in CASES:
            spec = case.get('arc_spacing')
            if not spec:
                continue
            with self.subTest(case['name']):
                outline = outline_of(case)
                features = clean_features(case['features'])
                resolved = resolve_features(features, outline, case['thickness'])[spec['feature']]
                params = arc_crossings(outline, features[spec['feature']], resolved)
                self.assertEqual(len(params), len(resolved['grooves']))
                gaps = [b - a for a, b in zip(params, params[1:])]
                self.assertTrue(gaps)
                for gap in gaps:
                    self.assertAlmostEqual(gap, spec['spacing'], places=6)


class CutWidthTests(SimpleTestCase):
    def test_v_bit_width_follows_angle_and_depth(self):
        for angle, want in ((60, 3.4641), (90, 6.0), (120, 10.3923)):
            self.assertAlmostEqual(cut_width({'profile': 'v', 'angle': angle, 'depth': 3}), want, places=4)

    def test_round_bit_is_narrower_than_its_diameter_when_shallow(self):
        self.assertAlmostEqual(cut_width({'profile': 'round', 'width': 6, 'depth': 2}), 2 * math.sqrt(8))
        self.assertEqual(cut_width({'profile': 'round', 'width': 6, 'depth': 4}), 6)
        self.assertEqual(cut_width({'profile': 'flat', 'width': 6, 'depth': 1}), 6)

    def test_defaults_are_filled_in(self):
        [f] = clean_features([{'id': 'a', 'type': 'flute_array', 'depth': 3, 'spacing': 30}])
        self.assertEqual((f['profile'], f['angle'], f['face'], f['direction'], f['count'], f['offset'], f['spacing_along'], f['bit']),
                         ('v', 90, 'front', 'vertical', None, None, 'straight', ''))


V_ARRAY = {'id': 'a1', 'type': 'flute_array', 'profile': 'v', 'angle': 90, 'depth': 3, 'bit': 'V90', 'spacing': 30}


class FeatureApiTests(FurnitureTestBase):
    def setUp(self):
        super().setUp()
        self.design_id = self.create_design().json()['id']
        res = self.create_part(self.design_id, width=600, height=800, thickness=18)
        self.assertEqual(res.status_code, 201, res.content)
        self.part_id = res.json()['id']

    def patch(self, **data):
        return self.api().patch(f'/api/furniture/parts/{self.part_id}/', data, format='json')

    def test_saves_cleaned_features_and_reports_grooves(self):
        res = self.patch(features=[V_ARRAY])
        self.assertEqual(res.status_code, 200, res.content)
        saved = res.json()['features'][0]
        self.assertEqual((saved['direction'], saved['face'], saved['count']), ('vertical', 'front', None))
        geo = self.api().get(f'/api/furniture/parts/{self.part_id}/geometry/').json()
        self.assertEqual(geo['grooves'][0]['count'], 19)
        self.assertEqual(geo['grooves'][0]['length_mm'], 19 * 800)

    def test_rejects_a_groove_deeper_than_the_part(self):
        res = self.patch(features=[{**V_ARRAY, 'depth': 20}])
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.json()['features'], ['Groove array 1: depth 20 mm must be less than the part thickness 18 mm.'])
        self.assertEqual(res.json()['features_error']['code'], 'too_deep')

    def test_rejects_spacing_below_the_cut_width(self):
        res = self.patch(features=[{**V_ARRAY, 'spacing': 4}])
        self.assertEqual(res.status_code, 400)
        self.assertIn('smaller than the cut width 6 mm', res.json()['features'][0])

    def test_rejects_a_groove_outside_the_outline(self):
        groove = {'id': 'v1', 'type': 'v_groove', 'depth': 3, 'path': {'from': [100, 100], 'segments': [{'type': 'line', 'to': [700, 100]}]}}
        res = self.patch(features=[groove])
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.json()['features_error']['code'], 'outside')

    def test_outline_and_thickness_changes_are_checked_against_the_grooves(self):
        groove = {'id': 'v1', 'type': 'v_groove', 'depth': 6, 'path': {'from': [0, 700], 'segments': [{'type': 'line', 'to': [600, 700]}]}}
        self.assertEqual(self.patch(features=[groove]).status_code, 200)
        res = self.patch(outline_source=rectangle_source(600, 500))
        self.assertEqual(res.status_code, 400)
        self.assertIn('runs outside the outline', res.json()['features'][0])
        res = self.patch(thickness='6')
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.json()['features_error']['code'], 'too_deep')
        self.assertEqual(self.patch(outline_source=rectangle_source(600, 900)).status_code, 200)

    def test_rejects_bad_schema(self):
        for bad, code in (('nope', 'bad_feature'), ([{'type': 'laser'}], 'bad_feature'), ([{**V_ARRAY, 'angle': 45}], 'bad_value')):
            res = self.patch(features=bad)
            self.assertEqual(res.status_code, 400, bad)
            self.assertEqual(res.json()['features_error']['code'], code)

    def test_other_company_cannot_change_features(self):
        res = self.api(self.other_owner).patch(f'/api/furniture/parts/{self.part_id}/', {'features': [V_ARRAY]}, format='json')
        self.assertEqual(res.status_code, 404)
