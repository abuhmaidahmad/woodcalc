from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from tenants.models import Company, CompanyMembership
from .models import CoreMaterial, Material


class MaterialStockEditTests(TestCase):
    def setUp(self):
        self.company = Company.objects.create(name='A', slug='a', status=Company.Status.ACTIVE)
        user = get_user_model().objects.create_user(username='u', email='u@x.com', password='pw')
        CompanyMembership.objects.create(user=user, company=self.company, role=CompanyMembership.Role.OWNER)
        self.api = APIClient()
        self.api.force_authenticate(user)
        self.mat = Material.objects.create(tenant=self.company, sku='HDF-03-WHT', name='HDF 3mm White',
                                           material_type='back', board_thickness=3)

    def test_editing_stock_logs_an_adjustment_and_checks_reorder_level(self):
        res = self.api.patch(f'/api/inventory/materials/{self.mat.id}/',
                             {'quantity_on_hand': '20', 'reorder_level': '25'}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        self.mat.refresh_from_db()
        mv = self.mat.movements.get()
        self.assertEqual((mv.movement_type, mv.quantity), ('ADJUST', Decimal('20')))
        self.assertTrue(self.mat.alerts.filter(resolved=False).exists())

    def test_editing_other_fields_logs_nothing(self):
        self.api.patch(f'/api/inventory/materials/{self.mat.id}/', {'reorder_level': '5'}, format='json')
        self.assertFalse(self.mat.movements.exists())

    def test_cannot_edit_another_companys_material(self):
        other = Company.objects.create(name='B', slug='b', status=Company.Status.ACTIVE)
        foreign = Material.objects.create(tenant=other, sku='X', name='X')
        res = self.api.patch(f'/api/inventory/materials/{foreign.id}/', {'quantity_on_hand': '99'}, format='json')
        self.assertIn(res.status_code, (403, 404))
        foreign.refresh_from_db()
        self.assertEqual(foreign.quantity_on_hand, 0)


class DrawerSystemBackSizeTests(TestCase):
    """A metal-sided drawer system can carry the size of its shop-cut wooden back."""

    def setUp(self):
        self.company = Company.objects.create(name='A', slug='a', status=Company.Status.ACTIVE)
        user = get_user_model().objects.create_user(username='u', email='u@x.com', password='pw')
        CompanyMembership.objects.create(user=user, company=self.company, role=CompanyMembership.Role.OWNER)
        self.api = APIClient()
        self.api.force_authenticate(user)

    def test_back_sizes_round_trip(self):
        res = self.api.post('/api/inventory/drawer-systems/', {
            'name': 'TANDEMBOX', 'box_construction': 'metal_sided', 'back_width_deduction': '87',
            'back_height_m': '68', 'back_height_c': '167', 'back_thickness': 16}, format='json')
        self.assertEqual(res.status_code, 201, res.content)
        got = self.api.get(f"/api/inventory/drawer-systems/{res.json()['id']}/").json()
        self.assertEqual((got['back_width_deduction'], got['back_height_m'], got['back_height_c'], got['back_thickness']),
                         ('87.0', '68.0', '167.0', 16))

    def test_bottom_sizes_default_to_the_old_formula(self):
        res = self.api.post('/api/inventory/drawer-systems/', {'name': 'Any', 'box_construction': 'metal_sided'}, format='json')
        got = res.json()
        self.assertEqual((got['bottom_width_deduction'], got['bottom_depth_deduction'], got['bottom_thickness']),
                         ('25.0', '80.0', 8))
        res = self.api.patch(f"/api/inventory/drawer-systems/{got['id']}/", {'bottom_thickness': 16}, format='json')
        self.assertEqual(res.json()['bottom_thickness'], 16)

    def test_back_sizes_optional(self):
        res = self.api.post('/api/inventory/drawer-systems/', {'name': 'Plain', 'box_construction': 'metal_sided'}, format='json')
        self.assertEqual(res.status_code, 201, res.content)
        self.assertIsNone(res.json()['back_width_deduction'])


class CoreMaterialTests(TestCase):
    def setUp(self):
        self.company = Company.objects.create(name='A', slug='a', status=Company.Status.ACTIVE)
        user = get_user_model().objects.create_user(username='u', email='u@x.com', password='pw')
        CompanyMembership.objects.create(user=user, company=self.company, role=CompanyMembership.Role.OWNER)
        self.api = APIClient()
        self.api.force_authenticate(user)

    def test_add_core_material_and_use_it_on_a_material(self):
        res = self.api.post('/api/inventory/core-materials/', {'name': '  Quartz Slab '}, format='json')
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data['name'], 'Quartz Slab')
        res = self.api.post('/api/inventory/materials/', {'sku': '5329', 'name': 'Mocca Mousse',
                            'material_type': 'worktop', 'core_material': 'Quartz Slab'}, format='json')
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(Material.objects.get(sku='5329').core_material, 'Quartz Slab')

    def test_adding_the_same_name_again_returns_the_existing_one(self):
        first = self.api.post('/api/inventory/core-materials/', {'name': 'Acrylic'}, format='json')
        again = self.api.post('/api/inventory/core-materials/', {'name': 'acrylic'}, format='json')
        self.assertEqual(again.status_code, 200, again.content)
        self.assertEqual(again.data['id'], first.data['id'])
        self.assertEqual(CoreMaterial.objects.filter(tenant=self.company).count(), 1)

    def test_core_materials_are_per_company(self):
        other = Company.objects.create(name='B', slug='b', status=Company.Status.ACTIVE)
        CoreMaterial.objects.create(tenant=other, name='Secret Stone')
        res = self.api.get('/api/inventory/core-materials/')
        names = [c['name'] for c in (res.data if isinstance(res.data, list) else res.data['results'])]
        self.assertNotIn('Secret Stone', names)


class AccessoryCatalogTests(TestCase):
    def setUp(self):
        from .models import Accessory
        self.Accessory = Accessory
        self.company = Company.objects.create(name='A', slug='a', status=Company.Status.ACTIVE)
        user = get_user_model().objects.create_user(username='u', email='u@x.com', password='pw')
        CompanyMembership.objects.create(user=user, company=self.company, role=CompanyMembership.Role.OWNER)
        self.api = APIClient()
        self.api.force_authenticate(user)

    def test_create_and_read_back(self):
        res = self.api.post('/api/inventory/accessories/', {
            'name': 'Stay lift', 'sku': 'HK-01', 'category': 'lift_up', 'subtype': 'stay_lift',
            'compatible_cabinet_types': ['wall'], 'min_width': 300, 'max_width': 1200,
            'replaces_hinges': True, 'price': '42.50',
            'hardware_lines': [{'name': 'Lift mechanism (pair)', 'qty': 1}]}, format='json')
        self.assertEqual(res.status_code, 201, res.content)
        got = self.api.get(f"/api/inventory/accessories/{res.json()['id']}/").json()
        self.assertEqual((got['price'], got['replaces_hinges'], got['tenant']), ('42.50', True, str(self.company.id)))

    def test_rejects_unknown_cabinet_type_and_reversed_limits(self):
        bad_type = self.api.post('/api/inventory/accessories/', {
            'name': 'X', 'sku': 'X1', 'compatible_cabinet_types': ['roof']}, format='json')
        self.assertEqual(bad_type.status_code, 400)
        reversed_limits = self.api.post('/api/inventory/accessories/', {
            'name': 'X', 'sku': 'X2', 'min_width': 900, 'max_width': 300}, format='json')
        self.assertEqual(reversed_limits.status_code, 400)

    def test_other_companies_accessories_are_hidden(self):
        other = Company.objects.create(name='B', slug='b', status=Company.Status.ACTIVE)
        self.Accessory.objects.create(tenant=other, name='Theirs', sku='T1')
        self.Accessory.objects.create(tenant=self.company, name='Ours', sku='O1')
        names = [a['name'] for a in self.api.get('/api/inventory/accessories/').json()['results']]
        self.assertEqual(names, ['Ours'])

    def test_public_list_by_company_slug_shows_only_active(self):
        self.Accessory.objects.create(tenant=self.company, name='On', sku='A1')
        self.Accessory.objects.create(tenant=self.company, name='Off', sku='A2', is_active=False)
        names = [a['name'] for a in APIClient().get('/api/inventory/accessories/?company=a').json()['results']]
        self.assertEqual(names, ['On'])
        all_names = {a['name'] for a in self.api.get('/api/inventory/accessories/?all=1').json()['results']}
        self.assertEqual(all_names, {'On', 'Off'})

    def test_starter_catalog_seeds_default_accessories(self):
        from .starter_catalog import seed_starter_catalog
        fresh = Company.objects.create(name='C', slug='c', status=Company.Status.ACTIVE)
        seed_starter_catalog(fresh)
        half_moon = self.Accessory.objects.get(tenant=fresh, subtype='half_moon')
        self.assertEqual((half_moon.min_door_opening, half_moon.min_width), (400, None))
        lemans = self.Accessory.objects.get(tenant=fresh, subtype='lemans')
        self.assertEqual((lemans.category, lemans.min_door_opening, lemans.price), ('corner', 450, None))
        self.assertTrue(all(a.price is None for a in self.Accessory.objects.filter(tenant=fresh)))

    def test_mechanism_table_is_validated_and_cleaned(self):
        ok = self.api.post('/api/inventory/accessories/', {
            'name': 'HK', 'sku': 'HK-T', 'category': 'lift_up', 'mechanism_table': [
                {'name': ' HK top 20K2301 ', 'min_height': '350', 'max_height': 400, 'max_weight': 5.5}]},
            format='json')
        self.assertEqual(ok.status_code, 201, ok.content)
        row = ok.json()['mechanism_table'][0]
        self.assertEqual((row['name'], row['min_height'], row['min_weight'], row['price']), ('HK top 20K2301', 350.0, None, None))
        bad = self.api.post('/api/inventory/accessories/', {
            'name': 'HK', 'sku': 'HK-B', 'mechanism_table': [{'name': 'X', 'min_weight': 9, 'max_weight': 3}]},
            format='json')
        self.assertEqual(bad.status_code, 400)

    def test_type_key_is_normalised(self):
        res = self.api.post('/api/inventory/accessories/', {
            'name': 'LeMans', 'sku': 'LM-1', 'category': 'corner', 'subtype': ' Lemans '}, format='json')
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.json()['subtype'], 'lemans')
