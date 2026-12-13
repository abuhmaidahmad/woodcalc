import json
import math
from pathlib import Path

from django.test import SimpleTestCase

from inventory.models import Material
from tenants.models import CompanySettings

from .cladding import build_cladding, clean_cladding, curve_geometry
from .copying import copy_room_designs
from .geometry import OutlineError
from .models import CustomDesign, DesignPart
from .tests import FurnitureTestBase

CASES = json.loads((Path(__file__).parent / 'outline_cases' / 'cladding_cases.json').read_text())
UNIT_A = {'width': 2400, 'height': 2800, 'mode': 'strips', 'layout': {'widths': [120, 60, 200]},
          'gap': {'width': 8, 'treatment': 'open'}, 'gap_color': '#1c1917'}
SHEET_B = {'width': 1200, 'height': 2400, 'mode': 'sheet', 'layout': {'widths': [30]},
           'vgroove': {'angle': 90, 'depth': 3, 'bit': 'V90'}}


class CladdingCaseTests(SimpleTestCase):
    def test_shared_cases(self):
        for case in CASES:
            with self.subTest(case['name']):
                if 'error' in case:
                    with self.assertRaises(OutlineError) as ctx:
                        build_cladding(clean_cladding(case['input']), case['material'], case['min_strip'])
                    self.assertEqual(ctx.exception.as_dict(), case['error'])
                    continue
                spec = clean_cladding(case['input'])
                self.assertEqual(spec, case['spec'])
                self.assertEqual(json.loads(json.dumps(build_cladding(spec, case['material'], case['min_strip']))), case['expected'])

    def test_depth_and_radius_describe_the_same_arc(self):
        by_depth = curve_geometry(clean_cladding({**SHEET_B, 'curve': {'by': 'depth', 'depth': 600}}))
        by_radius = curve_geometry(clean_cladding({**SHEET_B, 'curve': {'by': 'radius', 'radius': 600}}))
        self.assertAlmostEqual(by_depth['radius'], 600)
        self.assertAlmostEqual(by_radius['depth'], 600)
        self.assertAlmostEqual(by_depth['developed'], 600 * math.pi)

    def test_curved_sheet_keeps_equal_spacing_along_the_arc(self):
        case = next(c for c in CASES if c['name'] == 'acceptance_c_curved_vgroove_sheet')
        sheet = case['expected']['parts'][0]
        self.assertEqual(sheet['width'], 1884.96)
        self.assertEqual(sheet['bend'], {'radius': 600.0, 'side': 'convex'})
        feature = sheet['features'][0]
        positions = [feature['offset'] + k * feature['spacing'] for k in range(feature['count'])]
        self.assertEqual(len(positions), 62)
        arc = [p / 600 for p in positions]
        steps = {round((b - a) * 600, 9) for a, b in zip(arc, arc[1:])}
        self.assertEqual(steps, {30.0})


class CladdingApiTests(FurnitureTestBase):
    def create_unit(self, parameters, user=None, room=None):
        body = {'room': (room or self.room).id, 'name': 'Wall', 'template_key': 'cladding', 'parameters': parameters}
        return self.api(user).post('/api/furniture/designs/', body, format='json')

    def test_creates_strips_and_trim_parts(self):
        res = self.create_unit({**UNIT_A, 'material': self.oak.id, 'trim': {'top': 80, 'bottom': 100, 'returns': 60}})
        self.assertEqual(res.status_code, 201, res.content)
        data = res.json()
        strips = [p for p in data['parts'] if p['label'].startswith('Strip')]
        self.assertEqual(len(strips), 18)
        self.assertEqual([float(p['width']) for p in strips[:3]], [120.0, 60.0, 200.0])
        self.assertTrue(all(p['material'] == self.oak.id and float(p['thickness']) == 18 for p in data['parts']))
        self.assertEqual([p['label'] for p in data['parts'][18:]], ['Bottom rail', 'Top rail', 'Left return', 'Right return'])
        self.assertEqual({p['part_role'] for p in data['parts'][18:]}, {'trim'})
        gaps = [strips[i + 1]['position']['x'] - strips[i]['position']['x'] - float(strips[i]['width']) for i in range(17)]
        self.assertEqual(set(gaps), {8.0})
        self.assertEqual(data['cladding']['bom']['trim_m'], 10.4)
        self.assertEqual(data['cladding']['extras'][0]['kind'], 'backing')
        self.assertEqual(DesignPart.objects.filter(design_id=data['id'], tenant=self.company).count(), 22)

    def test_cut_list_rows_come_from_the_room(self):
        self.create_unit({**UNIT_A, 'material': self.oak.id})
        room = self.api().get(f'/api/crm/rooms/{self.room.id}/').json()
        parts = room['custom_designs'][0]['parts']
        self.assertEqual(len(parts), 18)
        self.assertEqual(parts[0]['outline']['contour'][0]['type'], 'line')

    def test_sheet_has_the_vgroove_array(self):
        res = self.create_unit({**SHEET_B, 'material': self.oak.id})
        self.assertEqual(res.status_code, 201, res.content)
        sheet = res.json()['parts'][0]
        geometry = self.api().get(f"/api/furniture/parts/{sheet['id']}/geometry/").json()
        self.assertEqual(geometry['grooves'][0]['count'], 39)
        self.assertEqual(geometry['grooves'][0]['length_mm'], 93600.0)
        self.assertEqual(res.json()['cladding']['bom']['grooves'], [{'bit': 'V90', 'profile': 'v', 'depth': 3.0, 'count': 39, 'length_m': 93.6}])

    def test_curved_sheet_is_cut_flat_and_bent(self):
        res = self.create_unit({**SHEET_B, 'material': self.oak.id, 'curve': {'by': 'depth', 'depth': 600}})
        sheet = res.json()['parts'][0]
        self.assertEqual(float(sheet['width']), 1884.96)
        self.assertEqual(sheet['bend'], {'radius': 600.0, 'side': 'convex'})
        geometry = self.api().get(f"/api/furniture/parts/{sheet['id']}/geometry/").json()
        self.assertEqual(geometry['grooves'][0]['count'], 62)

    def test_update_regenerates_parts(self):
        design_id = self.create_unit({**UNIT_A, 'material': self.oak.id}).json()['id']
        res = self.api().patch(f'/api/furniture/designs/{design_id}/', {'parameters': {**UNIT_A, 'material': self.white.id, 'layout': {'count': 4}}}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        parts = res.json()['parts']
        self.assertEqual(len(parts), 4)
        self.assertTrue(all(p['material'] == self.white.id and float(p['thickness']) == 16 for p in parts))
        self.assertEqual(DesignPart.objects.filter(design_id=design_id).count(), 4)

    def test_rejects_bad_parameters_without_changing_parts(self):
        design_id = self.create_unit({**UNIT_A, 'material': self.oak.id}).json()['id']
        res = self.api().patch(f'/api/furniture/designs/{design_id}/', {'parameters': {**SHEET_B, 'curve': {'by': 'depth', 'depth': 700}}}, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.json()['parameters_error']['field'], 'curve')
        self.assertEqual(DesignPart.objects.filter(design_id=design_id).count(), 18)

    def test_material_must_belong_to_the_company(self):
        res = self.create_unit({**UNIT_A, 'material': self.other_material.id})
        self.assertEqual(res.status_code, 400)
        self.assertIn('pick one of your materials', res.json()['parameters'][0])
        self.assertFalse(CustomDesign.objects.exists())

    def test_other_company_cannot_see_or_change_the_unit(self):
        design_id = self.create_unit({**UNIT_A, 'material': self.oak.id}).json()['id']
        other = self.api(self.other_owner)
        self.assertEqual(other.get(f'/api/furniture/designs/{design_id}/').status_code, 404)
        self.assertEqual(other.patch(f'/api/furniture/designs/{design_id}/', {'parameters': UNIT_A}, format='json').status_code, 404)

    def test_generated_parts_cannot_be_edited_one_by_one(self):
        data = self.create_unit({**UNIT_A, 'material': self.oak.id}).json()
        part_id = data['parts'][0]['id']
        res = self.api().patch(f'/api/furniture/parts/{part_id}/', {'label': 'Mine'}, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertEqual(self.api().delete(f'/api/furniture/parts/{part_id}/').status_code, 400)
        self.assertEqual(self.create_part(data['id']).status_code, 400)
        self.assertEqual(DesignPart.objects.filter(design_id=data['id']).count(), 18)

    def test_template_key_cannot_change(self):
        design_id = self.create_unit({**UNIT_A, 'material': self.oak.id}).json()['id']
        self.api().patch(f'/api/furniture/designs/{design_id}/', {'template_key': None}, format='json')
        self.assertEqual(CustomDesign.objects.get(id=design_id).template_key, 'cladding')

    def test_plain_designs_are_unchanged(self):
        design_id = self.create_design().json()['id']
        self.assertEqual(self.create_part(design_id).status_code, 201)
        self.assertIsNone(self.api().get(f'/api/furniture/designs/{design_id}/').json()['cladding'])

    def test_minimum_strip_is_a_company_setting(self):
        params = {**UNIT_A, 'material': self.oak.id, 'layout': {'widths': [60]}}
        warnings = self.create_unit(params).json()['cladding']['warnings']
        self.assertEqual([w['part'] for w in warnings if w['code'] == 'narrow_strip'], ['Strip 36'])
        res = self.api().patch('/api/tenants/settings/', {'cladding_min_strip_mm': 70}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        warnings = self.create_unit(params).json()['cladding']['warnings']
        self.assertEqual([w['code'] for w in warnings].count('narrow_strip'), 36)
        other = self.api(self.other_owner).get('/api/tenants/settings/').json()
        self.assertEqual(other['cladding_min_strip_mm'], 40)

    def test_board_limit_uses_the_material_board(self):
        big = Material.objects.create(tenant=self.company, sku='BIG', name='Big', board_thickness=18, board_width=3050, board_height=2050)
        warnings = self.create_unit({**SHEET_B, 'material': big.id, 'curve': {'by': 'depth', 'depth': 600}}).json()['cladding']['warnings']
        self.assertEqual([w['code'] for w in warnings], [])
        warnings = self.create_unit({**SHEET_B, 'material': self.oak.id, 'curve': {'by': 'depth', 'depth': 600}}).json()['cladding']['warnings']
        self.assertEqual([w['code'] for w in warnings], ['board_limit'])

    def test_room_copies_keep_the_bend(self):
        self.create_unit({**SHEET_B, 'material': self.oak.id, 'curve': {'by': 'depth', 'depth': 600}})
        target = self.make_room(self.company, 'Copy')
        copy_room_designs(self.room, target)
        copied = DesignPart.objects.get(design__room=target)
        self.assertEqual(copied.bend, {'radius': 600.0, 'side': 'convex'})
        self.assertEqual(copied.design.template_key, 'cladding')


class CncSettingTests(FurnitureTestBase):
    def test_defaults(self):
        data = self.api().get('/api/tenants/settings/').json()
        self.assertEqual((data['cnc_cut_tool_diameter_mm'], data['cnc_cut_tool_name'], data['cladding_min_strip_mm']), (6, '', 40))

    def test_saves_and_validates(self):
        res = self.api().patch('/api/tenants/settings/', {'cnc_cut_tool_diameter_mm': '8', 'cnc_cut_tool_name': ' T3 compression '}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        flags = CompanySettings.objects.get(company=self.company).flags
        self.assertEqual((flags['cnc_cut_tool_diameter_mm'], flags['cnc_cut_tool_name']), (8.0, 'T3 compression'))
        for key, bad in (('cnc_cut_tool_diameter_mm', 0), ('cnc_cut_tool_diameter_mm', 'x'), ('cnc_cut_tool_name', 'x' * 41), ('cladding_min_strip_mm', -1)):
            res = self.api().patch('/api/tenants/settings/', {key: bad}, format='json')
            self.assertEqual(res.status_code, 400, (key, bad))
