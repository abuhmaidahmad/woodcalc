from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from tenants.height_standards import (BUILTIN_HEIGHT_STANDARDS, clean_height_standards,
                                      default_height_standard, wall_elevation_mm)
from tenants.models import Company, CompanyMembership, CompanySettings

User = get_user_model()
URL = '/api/tenants/settings/'


def make_member(company, email, role):
    user = User.objects.create_user(username=email, email=email, password='pass12345',
                                    user_type='manufacturer')
    CompanyMembership.objects.create(company=company, user=user, role=role)
    return user


def demadera(**overrides):
    return {
        'id': 'demadera', 'name': 'Demadera 740',
        'base_height_mm': 740, 'skirting_height_mm': 130, 'tall_height_mm': 2420,
        'wall_heights_mm': [360, 540, 720, 1080, 1260], 'default_wall_height_mm': 1080,
        'wall_mount': 'top_line', 'wall_top_mm': 2550,
        'drawer_small_mm': 185, 'drawer_big_mm': 370,
        **overrides,
    }


class HeightStandardsApiTests(TestCase):
    def setUp(self):
        self.company = Company.objects.create(name='D', slug='d', status=Company.Status.ACTIVE)
        self.owner = make_member(self.company, 'owner-d@x.com', CompanyMembership.Role.OWNER)
        self.admin = make_member(self.company, 'admin-d@x.com', CompanyMembership.Role.ADMIN)
        self.staff = make_member(self.company, 'staff-d@x.com', CompanyMembership.Role.STAFF)
        self.api = APIClient()
        self.api.force_authenticate(self.owner)

    def patch(self, data):
        return self.api.patch(URL, data, format='json')

    def test_company_without_key_gets_the_two_builtins(self):
        data = self.api.get(URL).json()
        self.assertEqual([s['id'] for s in data['height_standards']], ['h720', 'h800'])
        self.assertEqual(data['default_height_standard'], 'h720')
        h720, h800 = data['height_standards']
        self.assertEqual((h720['base_height_mm'], h720['skirting_height_mm'], h720['tall_height_mm']), (720, 150, 2220))
        self.assertEqual(h720['wall_heights_mm'], [180, 360, 540, 720, 900, 1080])
        self.assertEqual((h720['wall_mount'], h720['wall_elevation_mm']), ('fixed_bottom', 1470))
        self.assertEqual((h720['drawer_small_mm'], h720['drawer_big_mm']), (180, 360))
        self.assertEqual((h800['base_height_mm'], h800['skirting_height_mm'], h800['tall_height_mm']), (800, 80, 2220))
        self.assertEqual(h800['wall_heights_mm'], [200, 400, 600, 800, 1000, 1200])
        self.assertEqual((h800['wall_mount'], h800['wall_elevation_mm']), ('fixed_bottom', 1480))
        self.assertEqual((h800['drawer_small_mm'], h800['drawer_big_mm']), (200, 400))
        # Nothing was written to the company's flags.
        settings = CompanySettings.objects.filter(company=self.company).first()
        self.assertNotIn('height_standards', settings.flags)

    def test_save_demadera_and_set_default(self):
        res = self.patch({'height_standards': [*BUILTIN_HEIGHT_STANDARDS, demadera()],
                          'default_height_standard': 'demadera'})
        self.assertEqual(res.status_code, 200, res.content)
        data = self.api.get(URL).json()
        self.assertEqual(data['default_height_standard'], 'demadera')
        saved = data['height_standards'][2]
        self.assertEqual(saved, demadera())
        self.assertEqual(default_height_standard(self.company)['id'], 'demadera')

    def test_derived_fields_default_from_the_heights(self):
        preset = demadera()
        for key in ('wall_top_mm', 'drawer_small_mm', 'drawer_big_mm', 'wall_mount'):
            del preset[key]
        res = self.patch({'height_standards': [preset]})
        self.assertEqual(res.status_code, 200, res.content)
        saved = res.json()['height_standards'][0]
        self.assertEqual(saved['wall_mount'], 'top_line')
        self.assertEqual(saved['wall_top_mm'], 2550)  # skirting 130 + tall 2420
        self.assertEqual((saved['drawer_small_mm'], saved['drawer_big_mm']), (185, 370))
        # Only preset saved -> it becomes the default.
        self.assertEqual(res.json()['default_height_standard'], 'demadera')

    def test_top_line_wall_elevations(self):
        saved = clean_height_standards([demadera()])[0]
        self.assertEqual(wall_elevation_mm(saved, 1080), 1470)
        self.assertEqual(wall_elevation_mm(saved, 360), 2190)
        self.assertEqual(wall_elevation_mm(saved, 1260), 1290)
        self.assertEqual(wall_elevation_mm(BUILTIN_HEIGHT_STANDARDS[0], 360), 1470)

    def test_wall_heights_sorted_and_whole_mm_floats_accepted(self):
        res = self.patch({'height_standards': [demadera(wall_heights_mm=[1080, 360.0, 720], base_height_mm=740.0)]})
        self.assertEqual(res.status_code, 200, res.content)
        saved = res.json()['height_standards'][0]
        self.assertEqual(saved['wall_heights_mm'], [360, 720, 1080])
        self.assertEqual(saved['base_height_mm'], 740)

    def test_rejects_bad_values(self):
        bad_presets = [
            demadera(base_height_mm=740.5),            # not whole mm
            demadera(base_height_mm='tall'),
            demadera(base_height_mm=True),
            demadera(base_height_mm=499),
            demadera(base_height_mm=1001),
            demadera(skirting_height_mm=-1),
            demadera(skirting_height_mm=251),
            demadera(tall_height_mm=1499),
            demadera(tall_height_mm=3001),
            demadera(wall_heights_mm=[]),
            demadera(wall_heights_mm=[149, 1080]),
            demadera(wall_heights_mm=[1080, 1501]),
            demadera(default_wall_height_mm=900),       # not in the list
            demadera(wall_top_mm=2000),                 # 2000 - 1260 = 740 < 870 base top
            demadera(drawer_small_mm=371),              # 2 x 371 > 740
            demadera(drawer_big_mm=741),
            demadera(wall_mount='floating'),
            demadera(wall_mount='fixed_bottom'),        # needs wall_elevation_mm
            demadera(wall_mount='fixed_bottom', wall_elevation_mm=800),  # below base top
            demadera(id='Has Spaces'),
            demadera(name=''),
            'not an object',
        ]
        for preset in bad_presets:
            res = self.patch({'height_standards': [preset]})
            self.assertEqual(res.status_code, 400, preset)
            self.assertIn('height_standards', res.json())
        for value in ([], 'x', [demadera(), demadera()],                         # duplicate ids
                      [demadera(id=f'p{i}') for i in range(11)]):                # > 10 presets
            self.assertEqual(self.patch({'height_standards': value}).status_code, 400, value)
        self.assertNotIn('height_standards', CompanySettings.objects.get(company=self.company).flags)

    def test_default_must_exist(self):
        self.assertEqual(self.patch({'default_height_standard': 'nope'}).status_code, 400)
        self.assertEqual(self.patch({'default_height_standard': 'h800'}).status_code, 200)
        self.assertEqual(self.api.get(URL).json()['default_height_standard'], 'h800')
        res = self.patch({'height_standards': [demadera()], 'default_height_standard': 'h800'})
        self.assertEqual(res.status_code, 400)

    def test_deleting_the_default_falls_back_to_the_first(self):
        self.patch({'height_standards': [demadera(), demadera(id='second', name='Second')],
                    'default_height_standard': 'second'})
        res = self.patch({'height_standards': [demadera()]})
        self.assertEqual(res.json()['default_height_standard'], 'demadera')

    def test_admin_can_patch(self):
        self.api.force_authenticate(self.admin)
        self.assertEqual(self.patch({'height_standards': [demadera()]}).status_code, 200)

    def test_non_admin_cannot_patch(self):
        self.api.force_authenticate(self.staff)
        self.assertEqual(self.patch({'height_standards': [demadera()]}).status_code, 403)
        self.assertEqual(self.patch({'default_height_standard': 'h800'}).status_code, 403)
        # ...but can still read them.
        self.assertEqual(self.api.get(URL).json()['default_height_standard'], 'h720')
