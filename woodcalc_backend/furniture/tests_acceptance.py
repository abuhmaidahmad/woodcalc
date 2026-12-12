import json
from decimal import Decimal
from pathlib import Path

from manufacturing.models import PartPlacement, WorkOrder

from .tests import FurnitureTestBase

FIXTURE = json.loads((Path(__file__).parent / 'outline_cases' / 'headboard_acceptance.json').read_text())
EXPECTED = FIXTURE['expected']


def rounded(value):
    if isinstance(value, dict):
        return {k: rounded(v) for k, v in value.items()}
    if isinstance(value, list):
        return [rounded(v) for v in value]
    if isinstance(value, float):
        return round(value, 2)
    return value


class HeadboardAcceptanceTests(FurnitureTestBase):
    def setUp(self):
        super().setUp()
        res = self.api().patch('/api/tenants/settings/', {'cnc_trim_allowance_mm': FIXTURE['trim_allowance_mm']}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        self.design_id = self.create_design(name=FIXTURE['design_name']).json()['id']
        part = FIXTURE['part']
        res = self.create_part(
            self.design_id, label=part['label'], part_role=part['part_role'], thickness=part['thickness'],
            grain_direction=part['grain_direction'], outline_source=FIXTURE['source'],
        )
        self.assertEqual(res.status_code, 201, res.content)
        self.part = res.json()

    def test_saved_part_matches_the_fixture_outline_and_size(self):
        size = EXPECTED['size']
        self.assertEqual(Decimal(self.part['width']), Decimal(str(size['width'])))
        self.assertEqual(Decimal(self.part['height']), Decimal(str(size['height'])))
        self.assertEqual(Decimal(self.part['thickness']), Decimal(str(size['thickness'])))
        self.assertEqual(rounded(self.part['outline']), rounded(FIXTURE['outline']))

    def test_geometry_matches_the_fixture(self):
        geo = self.api().get(f"/api/furniture/parts/{self.part['id']}/geometry/").json()
        want = EXPECTED['geometry']
        for key in ('area_mm2', 'holes_area_mm2', 'perimeter_mm', 'holes_perimeter_mm', 'hole_count'):
            self.assertAlmostEqual(geo[key], want[key], places=2, msg=key)
        self.assertEqual([e['type'] for e in geo['edges']], want['edge_types'])
        self.assertEqual((geo['bbox']['width'], geo['bbox']['height']), (EXPECTED['size']['width'], EXPECTED['size']['height']))

    def test_room_gives_the_cut_list_everything_it_needs(self):
        room = self.api().get(f'/api/crm/rooms/{self.room.id}/').json()
        settings = self.api().get('/api/tenants/settings/').json()
        self.assertEqual(settings['cnc_trim_allowance_mm'], FIXTURE['trim_allowance_mm'])
        self.assertEqual(settings['dxf_outline_mode'], 'lines')
        [design] = room['custom_designs']
        [part] = design['parts']
        self.assertEqual(design['name'], FIXTURE['design_name'])
        self.assertEqual(part['material_sku'], FIXTURE['part']['material_sku'])
        self.assertEqual(part['grain_direction'], FIXTURE['part']['grain_direction'])
        self.assertFalse(part['excluded_from_bom'])
        self.assertEqual(rounded(part['outline']), rounded(FIXTURE['outline']))

    def test_cut_row_goes_through_the_optimizer_without_turning(self):
        self.oak.board_width, self.oak.board_height = 2800, 2070
        self.oak.save()
        wo = WorkOrder.objects.create(tenant=self.company, order_number='WO-1', product_name=FIXTURE['design_name'])
        row = EXPECTED['cut_row']
        job = self.api().post('/api/manufacturing/cutting-jobs/', {
            'work_order': wo.id, 'material': self.oak.id, 'thickness': str(row['thickness']), 'kerf': '4',
            'parts': [{'label': 'Headboard', 'width': str(row['length']), 'height': str(row['width']),
                       'grain_locked': row['grain_locked'], 'irregular': row['irregular'], 'piece_id': 'WO-1-R1-F1-PN1'}],
        }, format='json')
        self.assertEqual(job.status_code, 201, job.content)
        res = self.api().post(f"/api/manufacturing/cutting-jobs/{job.json()['id']}/optimize/")
        self.assertEqual(res.status_code, 200, res.content)
        [placed] = PartPlacement.objects.filter(part__job_id=job.json()['id'])
        self.assertFalse(placed.rotated)
        self.assertTrue(placed.part.irregular)
        self.assertEqual((float(placed.part.width), float(placed.part.height)), (row['length'], row['width']))
