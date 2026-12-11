from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from crm.models import Client, Project, Room
from inventory.models import Material
from tenants.models import Company, CompanyMembership

from .models import CustomDesign, DesignPart

User = get_user_model()


class FurnitureTestBase(TestCase):
    def setUp(self):
        self.company = Company.objects.create(name='A', slug='a', status=Company.Status.ACTIVE)
        self.room = self.make_room(self.company, 'Kids room')
        self.owner = self.member(self.company, 'owner')
        self.oak = Material.objects.create(tenant=self.company, sku='OAK18', name='Oak 18', board_thickness=18, has_grain=True)
        self.white = Material.objects.create(tenant=self.company, sku='W16', name='White 16', board_thickness=16, has_grain=False)

        self.other = Company.objects.create(name='B', slug='b', status=Company.Status.ACTIVE)
        self.other_room = self.make_room(self.other, 'Theirs')
        self.other_owner = self.member(self.other, 'owner')
        self.other_material = Material.objects.create(tenant=self.other, sku='X', name='X', board_thickness=18)

    def make_room(self, company, name):
        project = Project.objects.create(client=Client.objects.create(tenant=company, name='C'), name='P')
        return Room.objects.create(project=project, name=name, room_type='bedroom')

    def member(self, company, role):
        email = f'{role}@{company.slug}.com'
        user = User.objects.create_user(username=email, email=email, password='pass12345', user_type='manufacturer')
        CompanyMembership.objects.create(company=company, user=user, role=role)
        return user

    def api(self, user=None):
        client = APIClient()
        client.force_authenticate(user or self.owner)
        return client

    def create_design(self, room=None, user=None, name='Bunk bed'):
        res = self.api(user).post('/api/furniture/designs/', {'room': (room or self.room).id, 'name': name}, format='json')
        return res

    def create_part(self, design_id, user=None, **data):
        body = {'design': design_id, 'label': 'Headboard', 'material': self.oak.id, 'width': 1000, 'height': 600, **data}
        return self.api(user).post('/api/furniture/parts/', body, format='json')


class DesignApiTests(FurnitureTestBase):
    def test_create_design_sets_tenant_from_company(self):
        res = self.create_design()
        self.assertEqual(res.status_code, 201, res.content)
        design = CustomDesign.objects.get(id=res.json()['id'])
        self.assertEqual(design.tenant, self.company)
        self.assertEqual(design.room, self.room)
        self.assertEqual(res.json()['parts'], [])

    def test_cannot_create_design_in_another_companys_room(self):
        res = self.create_design(room=self.other_room)
        self.assertEqual(res.status_code, 400)
        self.assertFalse(CustomDesign.objects.exists())

    def test_list_is_scoped_to_company_and_filtered_by_room(self):
        self.create_design()
        self.create_design(room=self.other_room, user=self.other_owner)
        second_room = self.make_room(self.company, 'Office')
        self.create_design(room=second_room, name='Desk')
        mine = self.api().get('/api/furniture/designs/').json()['results']
        self.assertEqual(sorted(d['name'] for d in mine), ['Bunk bed', 'Desk'])
        in_room = self.api().get(f'/api/furniture/designs/?room={second_room.id}').json()['results']
        self.assertEqual([d['name'] for d in in_room], ['Desk'])

    def test_other_company_cannot_read_or_edit(self):
        design_id = self.create_design().json()['id']
        other = self.api(self.other_owner)
        self.assertEqual(other.get(f'/api/furniture/designs/{design_id}/').status_code, 404)
        self.assertEqual(other.patch(f'/api/furniture/designs/{design_id}/', {'name': 'X'}, format='json').status_code, 404)
        self.assertEqual(other.delete(f'/api/furniture/designs/{design_id}/').status_code, 404)

    def test_room_cannot_be_moved_after_creation(self):
        design_id = self.create_design().json()['id']
        second_room = self.make_room(self.company, 'Office')
        res = self.api().patch(f'/api/furniture/designs/{design_id}/', {'room': second_room.id, 'name': 'New'}, format='json')
        self.assertEqual(res.status_code, 200)
        design = CustomDesign.objects.get(id=design_id)
        self.assertEqual(design.room, self.room)
        self.assertEqual(design.name, 'New')

    def test_user_without_company_is_refused(self):
        loner = User.objects.create_user(username='l@x.com', email='l@x.com', password='pass12345')
        self.assertEqual(self.api(loner).get('/api/furniture/designs/').status_code, 403)

    def test_auditor_cannot_write(self):
        auditor = self.member(self.company, 'auditor')
        self.assertEqual(self.create_design(user=auditor).status_code, 403)

    def test_deleting_design_deletes_parts(self):
        design_id = self.create_design().json()['id']
        self.create_part(design_id)
        self.assertEqual(self.api().delete(f'/api/furniture/designs/{design_id}/').status_code, 204)
        self.assertFalse(DesignPart.objects.exists())


class PartApiTests(FurnitureTestBase):
    def setUp(self):
        super().setUp()
        self.design_id = self.create_design().json()['id']

    def test_create_rectangle_part_with_material_defaults(self):
        res = self.create_part(self.design_id)
        self.assertEqual(res.status_code, 201, res.content)
        body = res.json()
        self.assertEqual(body['thickness'], '18.00')
        self.assertEqual(body['grain_direction'], 'height')
        self.assertEqual(body['material_sku'], 'OAK18')
        self.assertEqual(body['position'], {'x': 0, 'y': 0, 'z': 0})
        self.assertEqual(body['mirror'], {'x': False, 'y': False, 'z': False})
        self.assertEqual(body['outline']['contour'], [
            {'type': 'line', 'to': [1000.0, 0.0]},
            {'type': 'line', 'to': [1000.0, 600.0]},
            {'type': 'line', 'to': [0.0, 600.0]},
            {'type': 'line', 'to': [0.0, 0.0]},
        ])
        self.assertEqual(body['outline']['holes'], [])
        self.assertEqual(body['outline_source']['corner_treatments'], [])
        self.assertEqual(DesignPart.objects.get(id=body['id']).tenant, self.company)

    def test_material_without_grain_defaults_grain_to_none(self):
        res = self.create_part(self.design_id, material=self.white.id)
        self.assertEqual(res.json()['grain_direction'], 'none')
        self.assertEqual(res.json()['thickness'], '16.00')

    def test_explicit_thickness_wins(self):
        res = self.create_part(self.design_id, thickness=25)
        self.assertEqual(res.json()['thickness'], '25.00')

    def test_thickness_required_without_material(self):
        res = self.create_part(self.design_id, material=None)
        self.assertEqual(res.status_code, 400)
        self.assertIn('thickness', res.json())
        res = self.create_part(self.design_id, material=None, thickness=18)
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.json()['grain_direction'], 'none')

    def test_size_required_without_outline(self):
        res = self.api().post('/api/furniture/parts/', {'design': self.design_id, 'material': self.oak.id}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_other_companys_material_and_design_are_refused(self):
        self.assertEqual(self.create_part(self.design_id, material=self.other_material.id).status_code, 400)
        their_design = self.create_design(room=self.other_room, user=self.other_owner).json()['id']
        self.assertEqual(self.create_part(their_design).status_code, 400)

    def test_transform_validation(self):
        bad = self.create_part(self.design_id, position={'x': 'a'})
        self.assertEqual(bad.status_code, 400)
        bad = self.create_part(self.design_id, mirror={'x': 1})
        self.assertEqual(bad.status_code, 400)
        ok = self.create_part(self.design_id, position={'x': 10, 'y': 20.5}, rotation={'z': 90}, mirror={'y': True})
        self.assertEqual(ok.status_code, 201, ok.content)
        self.assertEqual(ok.json()['position'], {'x': 10.0, 'y': 20.5, 'z': 0.0})
        self.assertEqual(ok.json()['rotation'], {'x': 0.0, 'y': 0.0, 'z': 90.0})
        self.assertEqual(ok.json()['mirror'], {'x': False, 'y': True, 'z': False})

    def test_list_filtered_by_design_and_scoped(self):
        self.create_part(self.design_id)
        second = self.create_design(name='Desk').json()['id']
        self.create_part(second, label='Top')
        their_design = self.create_design(room=self.other_room, user=self.other_owner).json()['id']
        self.api(self.other_owner).post('/api/furniture/parts/', {
            'design': their_design, 'material': self.other_material.id, 'width': 100, 'height': 100}, format='json')
        self.assertEqual(self.api().get('/api/furniture/parts/').json()['count'], 2)
        labels = [p['label'] for p in self.api().get(f'/api/furniture/parts/?design={second}').json()['results']]
        self.assertEqual(labels, ['Top'])

    def test_design_cannot_be_changed_on_update(self):
        part_id = self.create_part(self.design_id).json()['id']
        second = self.create_design(name='Desk').json()['id']
        res = self.api().patch(f'/api/furniture/parts/{part_id}/', {'design': second, 'label': 'Moved'}, format='json')
        self.assertEqual(res.status_code, 200)
        part = DesignPart.objects.get(id=part_id)
        self.assertEqual(part.design_id, self.design_id)
        self.assertEqual(part.label, 'Moved')

    def test_parts_listed_in_design_detail(self):
        self.create_part(self.design_id, label='B', sort_order=2)
        self.create_part(self.design_id, label='A', sort_order=1)
        detail = self.api().get(f'/api/furniture/designs/{self.design_id}/').json()
        self.assertEqual([p['label'] for p in detail['parts']], ['A', 'B'])


class LockedRoomTests(FurnitureTestBase):
    def setUp(self):
        super().setUp()
        self.design_id = self.create_design().json()['id']
        self.part_id = self.create_part(self.design_id).json()['id']
        res = self.api().post(f'/api/crm/rooms/{self.room.id}/confirm_lock/')
        self.assertEqual(res.status_code, 200, res.content)

    def test_locked_room_designs_are_read_only(self):
        client = self.api()
        self.assertEqual(client.get(f'/api/furniture/designs/{self.design_id}/').status_code, 200)
        self.assertEqual(client.patch(f'/api/furniture/designs/{self.design_id}/', {'name': 'X'}, format='json').status_code, 403)
        self.assertEqual(client.delete(f'/api/furniture/designs/{self.design_id}/').status_code, 403)
        self.assertEqual(self.create_design().status_code, 403)
        self.assertEqual(client.patch(f'/api/furniture/parts/{self.part_id}/', {'label': 'X'}, format='json').status_code, 403)
        self.assertEqual(client.delete(f'/api/furniture/parts/{self.part_id}/').status_code, 403)
        self.assertEqual(self.create_part(self.design_id).status_code, 403)
        self.assertEqual(DesignPart.objects.get(id=self.part_id).label, 'Headboard')

    def test_revision_copies_designs(self):
        res = self.api().post(f'/api/crm/rooms/{self.room.id}/request_change/')
        self.assertEqual(res.status_code, 201, res.content)
        revision = Room.objects.get(id=res.json()['id'])
        copies = CustomDesign.objects.filter(room=revision)
        self.assertEqual([d.name for d in copies], ['Bunk bed'])
        part = copies[0].parts.get()
        self.assertEqual((part.label, part.material, part.tenant), ('Headboard', self.oak, self.company))
        self.assertEqual(part.outline, DesignPart.objects.get(id=self.part_id).outline)
        self.assertEqual(CustomDesign.objects.filter(room=self.room).count(), 1)

    def test_duplicate_copies_designs(self):
        res = self.api().post(f'/api/crm/rooms/{self.room.id}/duplicate/', {'name': 'Option B'}, format='json')
        self.assertEqual(res.status_code, 201, res.content)
        copy = CustomDesign.objects.get(room_id=res.json()['id'])
        self.assertEqual(copy.parts.count(), 1)
        self.assertNotEqual(copy.parts.get().id, self.part_id)
