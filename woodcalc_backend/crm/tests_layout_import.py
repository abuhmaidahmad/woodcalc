import json
from io import StringIO
from pathlib import Path

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import SimpleTestCase, TestCase

from crm.layout_import import layout_to_planner_data
from crm.models import Client, Project, Room
from tenants.models import Company

FIXTURE = Path(__file__).parent / 'fixtures' / 'layouts' / 'abc_l_peninsula.json'


def load_fixture():
    return json.loads(FIXTURE.read_text(encoding='utf-8'))


class LayoutConversionTests(SimpleTestCase):
    def setUp(self):
        self.data, self.report = layout_to_planner_data(load_fixture())
        self.by_code = {c['importCode']: c for c in self.data['cabinets']}

    def test_wall_inner_lengths(self):
        checks = self.report['checks']
        self.assertEqual(checks['wall_sink_wall_inner'], 3070)
        self.assertEqual(checks['wall_door_wall_inner'], 3675)
        self.assertEqual(checks['wall_cooking_wall_inner'], 3600)

    def test_no_collisions(self):
        self.assertEqual(self.report['checks']['collisions'], [])

    def test_sink_on_window_and_hob_on_gas(self):
        self.assertEqual(self.report['checks']['sink_centre'], self.report['checks']['window_centre'])
        self.assertEqual(self.report['checks']['hob_centre'], 1650)

    def test_openings_embedded(self):
        els = {e['type']: e for e in self.data['elements']}
        self.assertEqual(els['window']['wallIndex'], 0)
        self.assertEqual(els['window']['elevation'], 1050)
        self.assertEqual(els['window']['h'], 1400)
        self.assertEqual(els['door']['wallIndex'], 1)
        self.assertTrue(all(e['embeddedInWall'] for e in self.data['elements']))

    def test_rotations_and_blind_sides(self):
        self.assertEqual(self.by_code['SK']['rotation'], 270)
        self.assertEqual(self.by_code['C1']['rotation'], 180)
        self.assertEqual(self.by_code['C2']['rotation'], 90)
        self.assertEqual(self.by_code['FH-FR']['rotation'], 0)
        self.assertEqual(self.by_code['C1']['blindSide'], 'right')
        self.assertEqual(self.by_code['C2']['blindSide'], 'right')

    def test_catalog_subtypes(self):
        self.assertEqual(self.by_code['C1']['subtype'], 'Blind')
        self.assertEqual(self.by_code['H90']['subtype'], 'Hob + Oven')
        self.assertEqual(self.by_code['HD']['subtype'], 'Appliance')
        self.assertEqual(self.by_code['peninsula-OH']['subtype'], 'Shelf')
        self.assertEqual(self.by_code['peninsula-OH']['elevation'], 870)

    def test_plan_orientation_matches_drawing(self):
        sink, fridge, hob = self.by_code['SK'], self.by_code['FH-FR'], self.by_code['H90']
        self.assertLess(sink['x'], hob['x'])
        self.assertLess(fridge['y'], hob['y'])
        self.assertGreater(fridge['x'], sink['x'])

    def test_stools_skipped(self):
        self.assertEqual(len(self.report['skipped']), 2)


class ImportLayoutCommandTests(TestCase):
    def setUp(self):
        self.company = Company.objects.create(name='A', slug='a')
        self.other = Company.objects.create(name='B', slug='b')
        self.client_a = Client.objects.create(tenant=self.company, name='C')
        self.project = Project.objects.create(client=self.client_a, name='P')
        self.room = Room.objects.create(project=self.project, name='Kitchen')

    def run_cmd(self, *args):
        out, err = StringIO(), StringIO()
        call_command('import_layout', '--file', str(FIXTURE), *args, stdout=out, stderr=err)
        return out.getvalue()

    def test_dry_run_does_not_save(self):
        out = self.run_cmd('--tenant', 'a', '--room', str(self.room.pk), '--dry-run')
        self.assertIn('"cabinets"', out)
        self.room.refresh_from_db()
        self.assertEqual(self.room.planner_data, {})

    def test_overwrite_room(self):
        self.run_cmd('--tenant', 'a', '--room', str(self.room.pk))
        self.room.refresh_from_db()
        self.assertEqual(len(self.room.planner_data['walls']), 3)

    def test_create_room(self):
        self.run_cmd('--tenant', 'a', '--client', str(self.client_a.pk), '--project', str(self.project.pk), '--name', 'Imported')
        self.assertTrue(Room.objects.filter(project=self.project, name='Imported').exists())

    def test_other_tenant_rejected(self):
        with self.assertRaises(CommandError):
            self.run_cmd('--tenant', 'b', '--room', str(self.room.pk))
        with self.assertRaises(CommandError):
            self.run_cmd('--tenant', 'b', '--client', str(self.client_a.pk), '--project', str(self.project.pk), '--name', 'X')

    def test_create_customer_and_project_by_name(self):
        self.run_cmd('--tenant', 'a', '--client-name', 'New Co', '--project-name', 'New Kitchen', '--name', 'K')
        client = Client.objects.get(tenant=self.company, name='New Co')
        project = Project.objects.get(client=client, name='New Kitchen')
        self.assertTrue(Room.objects.filter(project=project, name='K').exists())

    def test_names_reuse_existing(self):
        self.run_cmd('--tenant', 'a', '--client-name', 'C', '--project-name', 'P', '--name', 'K2')
        self.assertEqual(Client.objects.filter(tenant=self.company, name='C').count(), 1)
        self.assertEqual(Project.objects.filter(client=self.client_a, name='P').count(), 1)
        self.assertTrue(Room.objects.filter(project=self.project, name='K2').exists())

    def test_names_dry_run_creates_nothing(self):
        self.run_cmd('--tenant', 'a', '--client-name', 'Ghost', '--project-name', 'Ghost P', '--name', 'K', '--dry-run')
        self.assertFalse(Client.objects.filter(name='Ghost').exists())
        self.assertFalse(Project.objects.filter(name='Ghost P').exists())

    def test_names_never_cross_tenants(self):
        self.run_cmd('--tenant', 'b', '--client-name', 'C', '--project-name', 'P', '--name', 'K')
        self.assertEqual(Client.objects.filter(name='C').count(), 2)
        self.assertFalse(Room.objects.filter(project=self.project, name='K').exists())


DEMADERA = {
    'id': 'demadera', 'name': 'Demadera 740',
    'base_height_mm': 740, 'skirting_height_mm': 130, 'tall_height_mm': 2420,
    'wall_heights_mm': [360, 540, 720, 1080, 1260], 'default_wall_height_mm': 1080,
    'wall_mount': 'top_line', 'wall_top_mm': 2550,
    'drawer_small_mm': 185, 'drawer_big_mm': 370,
}


class LayoutHeightStandardTests(TestCase):
    def test_default_is_the_builtin_h720(self):
        data, _ = layout_to_planner_data(load_fixture())
        by_code = {c['importCode']: c for c in data['cabinets']}
        self.assertEqual(data['baseHeight'], 720)
        self.assertEqual(by_code['D1']['height'], 720)
        self.assertEqual(by_code['D1']['skirtingHeight'], 150)
        self.assertEqual(data['projectDefaults']['heightStandardId'], 'h720')
        self.assertEqual(data['projectDefaults']['wallElevation'], 1470)

    def test_uses_the_given_standard(self):
        layout = load_fixture()
        for u in layout.get('tall_units', []):
            u.pop('height_to', None)
        data, _ = layout_to_planner_data(layout, standard=DEMADERA)
        by_code = {c['importCode']: c for c in data['cabinets']}
        self.assertEqual(data['baseHeight'], 740)
        self.assertEqual(by_code['D1']['height'], 740)
        self.assertEqual((by_code['D1']['skirtingHeight'], by_code['D1']['tallHeight']), (130, 2420))
        self.assertEqual((by_code['D1']['drawerSmall'], by_code['D1']['drawerBig']), (185, 370))
        self.assertEqual(by_code['FH-SL']['height'], 2420)  # height_to defaults to the tall height
        pd = data['projectDefaults']
        self.assertEqual((pd['heightStandardId'], pd['wallMount'], pd['wallTop']), ('demadera', 'top_line', 2550))
        self.assertEqual(pd['heightStandard'], DEMADERA)

    def test_wall_units_without_layout_defaults_follow_the_preset(self):
        layout = load_fixture()
        layout.pop('wall_unit_defaults', None)
        for u in layout.get('wall_units', []):
            u.pop('bottom', None)
            u.pop('body', None)
        data, _ = layout_to_planner_data(layout, standard=DEMADERA)
        ua1 = next(c for c in data['cabinets'] if c['importCode'] == 'UA1')
        self.assertEqual((ua1['height'], ua1['elevation']), (1080, 1470))
        data, _ = layout_to_planner_data(layout)
        ua1 = next(c for c in data['cabinets'] if c['importCode'] == 'UA1')
        self.assertEqual((ua1['height'], ua1['elevation']), (720, 1470))

    def test_command_uses_the_company_default(self):
        from tenants.models import CompanySettings
        company = Company.objects.create(name='D', slug='d')
        CompanySettings.objects.update_or_create(company=company, defaults={'flags': {
            'height_standards': [DEMADERA], 'default_height_standard': 'demadera'}})
        client = Client.objects.create(tenant=company, name='C')
        project = Project.objects.create(client=client, name='P')
        room = Room.objects.create(project=project, name='Kitchen')
        call_command('import_layout', '--file', str(FIXTURE), '--tenant', 'd', '--room', str(room.pk),
                     stdout=StringIO(), stderr=StringIO())
        room.refresh_from_db()
        self.assertEqual(room.planner_data['baseHeight'], 740)
        self.assertEqual(room.planner_data['projectDefaults']['heightStandardId'], 'demadera')

    def test_command_uses_the_target_rooms_own_preset(self):
        from tenants.height_standards import BUILTIN_HEIGHT_STANDARDS
        from tenants.models import CompanySettings
        company = Company.objects.create(name='E', slug='e')
        CompanySettings.objects.update_or_create(company=company, defaults={'flags': {
            'height_standards': [DEMADERA], 'default_height_standard': 'demadera'}})
        client = Client.objects.create(tenant=company, name='C')
        project = Project.objects.create(client=client, name='P')
        h800 = BUILTIN_HEIGHT_STANDARDS[1]
        room = Room.objects.create(project=project, name='Kitchen', planner_data={
            'baseHeight': 800, 'projectDefaults': {'heightStandardId': 'h800', 'heightStandard': h800}})
        call_command('import_layout', '--file', str(FIXTURE), '--tenant', 'e', '--room', str(room.pk),
                     stdout=StringIO(), stderr=StringIO())
        room.refresh_from_db()
        self.assertEqual(room.planner_data['baseHeight'], 800)
        self.assertEqual(room.planner_data['projectDefaults']['heightStandardId'], 'h800')
        # A room with no preset of its own gets the company default.
        bare = Room.objects.create(project=project, name='Bare', planner_data={'baseHeight': 720})
        call_command('import_layout', '--file', str(FIXTURE), '--tenant', 'e', '--room', str(bare.pk),
                     stdout=StringIO(), stderr=StringIO())
        bare.refresh_from_db()
        self.assertEqual(bare.planner_data['projectDefaults']['heightStandardId'], 'demadera')
