from unittest import mock

from manufacturing import cutting_service
from manufacturing.models import CuttingPart, PartPlacement, WorkOrder
from tenants.models import CompanySettings

from .tests import HEADBOARD_SOURCE, FurnitureTestBase


class RoomDesignsTests(FurnitureTestBase):
    def test_room_detail_lists_designs_and_parts_for_the_cut_list(self):
        design_id = self.create_design().json()['id']
        self.create_part(design_id, outline_source=HEADBOARD_SOURCE)
        self.create_part(design_id, label='Decor', excluded_from_bom=True)
        room = self.api().get(f'/api/crm/rooms/{self.room.id}/').json()
        self.assertEqual(len(room['custom_designs']), 1)
        design = room['custom_designs'][0]
        self.assertEqual(design['name'], 'Bunk bed')
        head, decor = design['parts']
        self.assertEqual((head['label'], head['width'], head['height'], head['thickness']), ('Headboard', '1200.00', '631.20', '18.00'))
        self.assertEqual(head['material_sku'], 'OAK18')
        self.assertEqual(len(head['outline']['holes']), 2)
        self.assertTrue(decor['excluded_from_bom'])

    def test_room_without_designs_has_an_empty_list(self):
        room = self.api().get(f'/api/crm/rooms/{self.room.id}/').json()
        self.assertEqual(room['custom_designs'], [])

    def test_other_companys_room_is_not_visible(self):
        res = self.api().get(f'/api/crm/rooms/{self.other_room.id}/')
        self.assertEqual(res.status_code, 404)


class TrimAllowanceSettingTests(FurnitureTestBase):
    def test_defaults_to_zero(self):
        self.assertEqual(self.api().get('/api/tenants/settings/').json()['cnc_trim_allowance_mm'], 0)

    def test_saves_per_company(self):
        res = self.api().patch('/api/tenants/settings/', {'cnc_trim_allowance_mm': '3.5'}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.json()['cnc_trim_allowance_mm'], 3.5)
        self.assertEqual(CompanySettings.objects.get(company=self.company).flags['cnc_trim_allowance_mm'], 3.5)
        other = self.api(self.other_owner).get('/api/tenants/settings/').json()
        self.assertEqual(other['cnc_trim_allowance_mm'], 0)

    def test_rejects_bad_values(self):
        for bad in (-1, 51, 'abc', None, 'nan'):
            res = self.api().patch('/api/tenants/settings/', {'cnc_trim_allowance_mm': bad}, format='json')
            self.assertEqual(res.status_code, 400, (bad, res.content))
        self.assertEqual(self.api().get('/api/tenants/settings/').json()['cnc_trim_allowance_mm'], 0)


class DxfOutlineModeSettingTests(FurnitureTestBase):
    def test_defaults_to_lines_and_arcs(self):
        self.assertEqual(self.api().get('/api/tenants/settings/').json()['dxf_outline_mode'], 'lines')

    def test_saves_per_company(self):
        res = self.api().patch('/api/tenants/settings/', {'dxf_outline_mode': 'polyline'}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.json()['dxf_outline_mode'], 'polyline')
        self.assertEqual(CompanySettings.objects.get(company=self.company).flags['dxf_outline_mode'], 'polyline')
        self.assertEqual(self.api(self.other_owner).get('/api/tenants/settings/').json()['dxf_outline_mode'], 'lines')

    def test_rejects_unknown_modes(self):
        for bad in ('spline', '', None, 1):
            res = self.api().patch('/api/tenants/settings/', {'dxf_outline_mode': bad}, format='json')
            self.assertEqual(res.status_code, 400, (bad, res.content))
        self.assertEqual(self.api().get('/api/tenants/settings/').json()['dxf_outline_mode'], 'lines')


class IrregularPartOptimizerTests(FurnitureTestBase):
    def setUp(self):
        super().setUp()
        self.white.board_width, self.white.board_height = 2800, 2070
        self.white.save()
        self.wo = WorkOrder.objects.create(tenant=self.company, order_number='WO-9', product_name='Bunk bed')

    def optimize(self, parts):
        job = self.api().post('/api/manufacturing/cutting-jobs/', {
            'work_order': self.wo.id, 'material': self.white.id, 'thickness': '16', 'kerf': '4', 'parts': parts,
        }, format='json')
        self.assertEqual(job.status_code, 201, job.content)
        with mock.patch.object(cutting_service, 'pack_parts', wraps=cutting_service.pack_parts) as pack:
            res = self.api().post(f"/api/manufacturing/cutting-jobs/{job.json()['id']}/optimize/")
        self.assertEqual(res.status_code, 200, res.content)
        return job.json()['id'], pack.call_args.args[0]

    def test_irregular_flag_is_saved(self):
        job_id, _ = self.optimize([{'label': 'Headboard', 'width': '1200', 'height': '631.2', 'grain_locked': False,
                                    'irregular': True, 'piece_id': 'WO-9-R1-F1-PN1'}])
        self.assertTrue(CuttingPart.objects.get(job_id=job_id).irregular)

    def test_irregular_parts_never_turn_on_a_board_without_grain(self):
        parts = [
            {'label': 'Headboard', 'width': '1200', 'height': '631.2', 'grain_locked': False, 'irregular': True, 'piece_id': f'H{i}'}
            for i in range(6)
        ] + [{'label': 'Shelf', 'width': '500', 'height': '300', 'grain_locked': True, 'piece_id': f'S{i}'} for i in range(4)]
        job_id, packed = self.optimize(parts)
        locked = {p.label: p.grain_locked for p in packed}
        self.assertEqual(locked, {'Headboard': True, 'Shelf': False})
        heads = PartPlacement.objects.filter(part__job_id=job_id, part__irregular=True)
        self.assertEqual(heads.count(), 6)
        self.assertFalse(any(p.rotated for p in heads))
