import json
import shutil
import tempfile

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, TestCase, override_settings
from rest_framework.test import APIClient

from tenants.models import Company, CompanyMembership

from .glb import MAX_FILE_BYTES, MAX_TRIANGLES, GlbError, inspect_glb, proportion_warnings
from .glb_builder import box_glb
from .models import Model3D

User = get_user_model()


class InspectGlbTests(SimpleTestCase):
    def test_reads_triangles_and_size(self):
        r = inspect_glb(box_glb((0.6, 0.85, 0.6)))
        self.assertEqual(r['triangles'], 12)
        self.assertEqual([round(v, 4) for v in r['bbox_m']], [0.6, 0.85, 0.6])
        self.assertEqual(r['warnings'], [])

    def test_applies_node_scale_and_rotation(self):
        r = inspect_glb(box_glb((0.2, 0.4, 0.1), node={'scale': [2, 2, 2], 'rotation': [0, 0.7071068, 0, 0.7071068]}))
        self.assertEqual([round(v, 3) for v in r['bbox_m']], [0.2, 0.8, 0.4])

    def test_applies_column_major_matrix(self):
        m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 0, 0, 1]
        r = inspect_glb(box_glb((0.3, 0.3, 0.3), node={'matrix': m}))
        self.assertEqual([round(v, 4) for v in r['bbox_m']], [0.3, 0.3, 0.3])

    def test_meshopt_file_keeps_its_real_size(self):
        from pathlib import Path
        r = inspect_glb((Path(__file__).parent / 'test_models' / 'fridge_meshopt.glb').read_bytes())
        self.assertEqual(r['compression'], ['EXT_meshopt_compression'])
        self.assertEqual([round(v * 1000) for v in r['bbox_m']], [600, 850, 600])

    def test_names_unnamed_materials_by_position(self):
        self.assertEqual(inspect_glb(box_glb())['materials'], ['Material 1'])

    def test_embedded_textures_pass(self):
        self.assertEqual(inspect_glb(box_glb(texture='embedded'))['textures'], 1)

    def assertRejected(self, data, code, text):
        with self.assertRaises(GlbError) as ctx:
            inspect_glb(data)
        self.assertEqual(ctx.exception.code, code)
        self.assertIn(text, ctx.exception.message)

    def test_missing_textures_are_named(self):
        self.assertRejected(box_glb(texture='external'), 'missing_textures', 'wood.png')

    def test_external_buffer_rejected(self):
        self.assertRejected(box_glb(external_buffer=True), 'missing_buffer', 'model.bin')

    def test_not_a_glb(self):
        self.assertRejected(b'{"asset": {"version": "2.0"}}', 'not_glb', 'not a GLB')

    def test_truncated(self):
        self.assertRejected(box_glb()[:-20], 'truncated', 'incomplete')

    def test_too_many_triangles(self):
        self.assertRejected(box_glb(triangle_count=MAX_TRIANGLES + 1), 'too_many_triangles', '150,000')

    def test_too_large(self):
        self.assertRejected(b'glTF' + b'\x00' * MAX_FILE_BYTES, 'too_large', '5.0 MB')

    def test_warns_on_heavy_models_and_wrong_units(self):
        r = inspect_glb(box_glb((60, 85, 60), triangle_count=60000))
        self.assertEqual([w['code'] for w in r['warnings']], ['many_triangles', 'units'])

    def test_proportions(self):
        self.assertEqual(proportion_warnings([0.6, 0.85, 0.6], 600, 850, 600), [])
        self.assertEqual(proportion_warnings([0.6, 0.85, 0.6], 6000, 8500, 6000), [])
        self.assertEqual(proportion_warnings([0.6, 0.85, 0.6], 600, 850, 900)[0]['code'], 'proportions')


class LibraryApiTestBase(TestCase):
    def setUp(self):
        self.media = tempfile.mkdtemp()
        self.override = override_settings(MEDIA_ROOT=self.media)
        self.override.enable()
        self.company = Company.objects.create(name='A', slug='a', status=Company.Status.ACTIVE)
        self.other = Company.objects.create(name='B', slug='b', status=Company.Status.ACTIVE)
        self.owner = self.member(self.company, 'owner')
        self.other_owner = self.member(self.other, 'owner')

    def tearDown(self):
        self.override.disable()
        shutil.rmtree(self.media, ignore_errors=True)

    def member(self, company, role):
        email = f'{role}@{company.slug}.com'
        user = User.objects.create_user(username=email, email=email, password='pass12345', user_type='manufacturer')
        CompanyMembership.objects.create(company=company, user=user, role=role)
        return user

    def api(self, user=None):
        client = APIClient()
        client.force_authenticate(user or self.owner)
        return client

    def upload(self, data=None, user=None, **fields):
        body = {
            'name': 'Fridge 60', 'brand': 'Acme', 'category': 'appliance', 'kind': 'fridge',
            'width_mm': 600, 'height_mm': 850, 'depth_mm': 600, 'unit_price': '420.00',
            'licence': 'CC-BY 4.0', 'source': 'https://example.com/fridge',
            'file': SimpleUploadedFile('fridge.glb', data if data is not None else box_glb((0.6, 0.85, 0.6)), content_type='model/gltf-binary'),
            **fields,
        }
        return self.api(user).post('/api/library/models/', body, format='multipart')


class LibraryApiTests(LibraryApiTestBase):
    def test_upload_creates_an_item_with_its_real_size_and_price(self):
        res = self.upload()
        self.assertEqual(res.status_code, 201, res.content)
        item = Model3D.objects.get(pk=res.data['id'])
        self.assertEqual((item.width_mm, item.height_mm, item.depth_mm), (600, 850, 600))
        self.assertEqual(str(item.unit_price), '420.00')
        self.assertEqual((item.tenant, item.mount_type, item.in_proposal, item.triangle_count), (self.company, 'floor', True, 12))
        self.assertEqual(res.data['checks']['warnings'], [])
        self.assertTrue(res.data['file'].endswith('.glb'))

    def test_oversized_file_is_rejected_with_a_clear_message(self):
        res = self.upload(b'glTF' + b'\x00' * MAX_FILE_BYTES)
        self.assertEqual(res.status_code, 400)
        self.assertIn('The limit is 5.0 MB', str(res.data['file'][0]))
        self.assertFalse(Model3D.objects.exists())

    def test_broken_file_is_rejected_with_a_clear_message(self):
        res = self.upload(box_glb()[:-20])
        self.assertEqual(res.status_code, 400)
        self.assertIn('incomplete or damaged', str(res.data['file'][0]))
        res = self.upload(box_glb(texture='external'))
        self.assertIn('wood.png', str(res.data['file'][0]))
        self.assertFalse(Model3D.objects.exists())

    def test_decor_defaults_to_surface_and_out_of_the_proposal(self):
        res = self.upload(category='decor', kind='vase', name='Vase', width_mm=150, height_mm=300, depth_mm=150,
                          data=box_glb((0.15, 0.3, 0.15)))
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual((res.data['mount_type'], res.data['in_proposal']), ('surface', False))

    def test_kind_must_belong_to_the_category(self):
        res = self.upload(category='decor', kind='fridge')
        self.assertEqual(res.status_code, 400)
        self.assertIn('vase', str(res.data['kind']))

    def test_warns_when_the_real_size_stretches_the_model(self):
        res = self.upload(depth_mm=900)
        self.assertEqual([w['code'] for w in res.data['checks']['warnings']], ['proportions'])
        item_id = res.data['id']
        res = self.api().patch(f'/api/library/models/{item_id}/', {'depth_mm': 600}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data['checks']['warnings'], [])

    def test_company_scoping_and_global_items(self):
        mine = self.upload().data['id']
        Model3D.objects.create(tenant=None, name='Global vase', category='decor', kind='vase', file='models3d/g.glb', width_mm=1, height_mm=1, depth_mm=1)
        theirs = self.upload(user=self.other_owner, name='Their fridge').data['id']
        names = [m['name'] for m in self.api().get('/api/library/models/').data]
        self.assertEqual(sorted(names), ['Fridge 60', 'Global vase'])
        self.assertEqual(self.api().get(f'/api/library/models/{theirs}/').status_code, 404)
        glob = Model3D.objects.get(name='Global vase').id
        self.assertEqual(self.api().patch(f'/api/library/models/{glob}/', {'name': 'x'}, format='json').status_code, 404)
        self.assertEqual(self.api().patch(f'/api/library/models/{mine}/', {'unit_price': '399.50'}, format='json').data['unit_price'], '399.50')

    def test_search_category_and_favorites(self):
        fridge = self.upload().data['id']
        self.upload(category='decor', kind='vase', name='Tall vase', brand='Studio', data=box_glb((0.15, 0.3, 0.15)), width_mm=150, height_mm=300, depth_mm=150)
        get = lambda q: [m['name'] for m in self.api().get(f'/api/library/models/?{q}').data]
        self.assertEqual(get('search=studio'), ['Tall vase'])
        self.assertEqual(get('category=appliance'), ['Fridge 60'])
        self.assertEqual(get('favorites=1'), [])
        self.assertEqual(self.api().post(f'/api/library/models/{fridge}/favorite/').data, {'id': fridge, 'is_favorite': True})
        self.assertEqual(get('favorites=1'), ['Fridge 60'])
        self.assertEqual(self.api(self.member(self.company, 'admin')).get('/api/library/models/?favorites=1').data, [])
        self.api().delete(f'/api/library/models/{fridge}/favorite/')
        self.assertEqual(get('favorites=1'), [])

    def test_delete_hides_the_item_but_keeps_the_file_for_placed_copies(self):
        item = self.upload().data['id']
        self.assertEqual(self.api().delete(f'/api/library/models/{item}/').status_code, 204)
        self.assertEqual(self.api().get('/api/library/models/').data, [])
        self.assertTrue(Model3D.objects.get(pk=item).file.storage.exists(Model3D.objects.get(pk=item).file.name))

    def test_auditors_cannot_upload(self):
        self.assertEqual(self.upload(user=self.member(self.company, 'auditor')).status_code, 403)


class LibraryPart2Tests(LibraryApiTestBase):
    def staff(self):
        return User.objects.create_user(username='staff@woodcalc.com', email='staff@woodcalc.com', password='pass12345', is_staff=True)

    def global_upload(self, user, **fields):
        body = {
            'name': 'Pendant', 'category': 'light_pendant', 'kind': 'pendant', 'width_mm': 300, 'height_mm': 400, 'depth_mm': 300,
            'file': SimpleUploadedFile('p.glb', box_glb((0.3, 0.4, 0.3)), content_type='model/gltf-binary'), **fields,
        }
        return self.api(user).post('/api/library/global-models/', body, format='multipart')

    def test_new_categories_get_their_default_mount_and_proposal_flag(self):
        cases = [
            ('light_pendant', 'pendant', 'ceiling', True), ('table', 'table', 'floor', True), ('plant', 'plant', 'floor', False),
            ('tableware', 'fruit_bowl', 'surface', False), ('small_appliance', 'kettle', 'surface', True),
        ]
        for category, kind, mount, in_proposal in cases:
            res = self.upload(category=category, kind=kind, name=kind, depth_mm=600)
            self.assertEqual(res.status_code, 201, res.content)
            self.assertEqual((res.data['mount_type'], res.data['in_proposal']), (mount, in_proposal), category)

    def test_ceiling_item_keeps_its_drop(self):
        res = self.upload(category='light_pendant', kind='pendant', drop_mm=700)
        self.assertEqual((res.data['mount_type'], res.data['drop_mm']), ('ceiling', 700))

    def test_material_slots_are_cleaned_and_checked(self):
        slots = [{'name': ' Fabric ', 'label': 'Seat', 'preset': 'fabric', 'color': '#A1B2C3'}, {'name': 'Legs', 'preset': 'chrome'}]
        res = self.upload(material_slots=json.dumps(slots))
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data['material_slots'], [
            {'name': 'Fabric', 'label': 'Seat', 'preset': 'fabric', 'color': '#a1b2c3'},
            {'name': 'Legs', 'label': 'Legs', 'preset': 'chrome', 'color': ''},
        ])
        item = res.data['id']
        bad = lambda slots: self.api().patch(f'/api/library/models/{item}/', {'material_slots': slots}, format='json')
        self.assertIn('not a material type', str(bad([{'name': 'a', 'preset': 'gold'}]).data))
        self.assertIn('not a colour', str(bad([{'name': 'a', 'color': 'red'}]).data))
        self.assertIn('listed twice', str(bad([{'name': 'a'}, {'name': 'a'}]).data))
        self.assertIn('material name', str(bad([{'label': 'x'}]).data))

    def test_low_detail_copy_is_checked(self):
        res = self.upload(lod_file=SimpleUploadedFile('lod.glb', box_glb()[:-20]))
        self.assertEqual(res.status_code, 400)
        self.assertIn('Low-detail copy', str(res.data['lod_file'][0]))
        res = self.upload(lod_file=SimpleUploadedFile('lod.glb', box_glb((0.6, 0.85, 0.6))))
        self.assertEqual(res.status_code, 201, res.content)
        self.assertTrue(res.data['lod_file'])

    def test_recently_used_is_per_user_and_newest_first(self):
        a = self.upload(name='A').data['id']
        b = self.upload(name='B').data['id']
        get = lambda user=None: [m['name'] for m in self.api(user).get('/api/library/models/?recent=1').data]
        self.assertEqual(get(), [])
        self.api().post(f'/api/library/models/{a}/used/')
        self.api().post(f'/api/library/models/{b}/used/')
        self.assertEqual(get(), ['B', 'A'])
        self.api().post(f'/api/library/models/{a}/used/')
        self.assertEqual(get(), ['A', 'B'])
        self.assertTrue(self.api().get(f'/api/library/models/{a}/').data['is_recent'])
        self.assertEqual(get(self.member(self.company, 'admin')), [])

    def test_only_staff_manage_the_global_library(self):
        self.assertEqual(self.global_upload(self.owner).status_code, 403)
        res = self.global_upload(self.staff())
        self.assertEqual(res.status_code, 201, res.content)
        item = Model3D.objects.get(pk=res.data['id'])
        self.assertIsNone(item.tenant)
        self.assertTrue(res.data['is_global'])
        for user in (self.owner, self.other_owner):
            listed = self.api(user).get('/api/library/models/?scope=global').data
            self.assertEqual([m['name'] for m in listed], ['Pendant'])
        self.assertEqual(self.api().patch(f'/api/library/models/{item.id}/', {'name': 'x'}, format='json').status_code, 404)
        self.assertEqual(self.api().delete(f'/api/library/models/{item.id}/').status_code, 404)

    def test_copying_a_global_item_makes_one_editable_company_copy(self):
        glob = self.global_upload(self.staff(), unit_price='55.00').data['id']
        res = self.api().post(f'/api/library/models/{glob}/copy/')
        self.assertEqual(res.status_code, 201, res.content)
        copy = Model3D.objects.get(pk=res.data['id'])
        self.assertEqual((copy.tenant, copy.copied_from_id, str(copy.unit_price), copy.file.name), (self.company, glob, '55.00', Model3D.objects.get(pk=glob).file.name))
        self.assertEqual(self.api().post(f'/api/library/models/{glob}/copy/').data['id'], copy.id)
        self.assertEqual(self.api().patch(f'/api/library/models/{copy.id}/', {'unit_price': '60.00'}, format='json').data['unit_price'], '60.00')
        self.assertEqual(str(Model3D.objects.get(pk=glob).unit_price), '55.00')
        self.assertEqual([m['id'] for m in self.api().get('/api/library/models/?scope=company').data], [copy.id])
        self.assertEqual([m['id'] for m in self.api().get('/api/library/models/').data], [copy.id])
        self.assertEqual([m['id'] for m in self.api().get('/api/library/models/?scope=global').data], [glob])
        self.assertEqual([m['id'] for m in self.api(self.other_owner).get('/api/library/models/').data], [glob])
        self.assertEqual(self.api(self.other_owner).get(f'/api/library/models/{copy.id}/').status_code, 404)
        self.assertEqual(self.api().post(f'/api/library/models/{copy.id}/copy/').status_code, 400)


class ShareViewTests(TestCase):
    def setUp(self):
        import json
        import uuid
        from pathlib import Path

        from crm.models import Client, Project, Room

        self.fixture = json.loads((Path(__file__).parent / 'test_models' / 'module_a_acceptance.json').read_text())
        company = Company.objects.create(name='A', slug='a')
        project = Project.objects.create(client=Client.objects.create(tenant=company, name='C'), name='P')
        self.token = uuid.uuid4()
        Room.objects.create(project=project, name='Kitchen', share_token=self.token, planner_data=self.fixture['planner_data'])
        self.plain_token = uuid.uuid4()
        Room.objects.create(project=project, name='Plain', share_token=self.plain_token, planner_data={'cabinets': [{'id': 'c1'}]})

    def test_customer_view_hides_decor_marked_hidden_and_drops_prices(self):
        res = self.client.get(f'/api/crm/rooms/shared/{self.token}/')
        self.assertEqual(res.status_code, 200)
        items = res.json()['placedModels']
        self.assertEqual([i['id'] for i in items], ['pm-fridge', 'pm-stool-1', 'pm-stool-2'])
        self.assertNotIn('unit_price', items[0]['snapshot'])
        self.assertNotIn('inProposal', items[0])
        self.assertEqual(items[0]['snapshot']['width_mm'], 600)

    def test_room_without_models_keeps_its_payload(self):
        res = self.client.get(f'/api/crm/rooms/shared/{self.plain_token}/')
        self.assertNotIn('placedModels', res.json())

    def test_part2_room_keeps_fit_rows_sets_and_looks_without_prices(self):
        import json
        import uuid
        from pathlib import Path

        from crm.models import Room

        fixture = json.loads((Path(__file__).parent / 'test_models' / 'module_a2_acceptance.json').read_text())
        token = uuid.uuid4()
        Room.objects.create(project=Room.objects.first().project, name='Part 2', share_token=token, planner_data=fixture['planner_data'])
        items = {i['id']: i for i in self.client.get(f'/api/crm/rooms/shared/{token}/').json()['placedModels']}
        self.assertNotIn('pm-plant', items)
        self.assertEqual(len(items), 10)
        self.assertEqual(items['pm-oven']['attach'], {'cabinetId': 201, 'slot': 'oven'})
        self.assertEqual(items['pm-lamp-2']['drop'], fixture['planner_data']['placedModels'][3]['drop'])
        self.assertEqual(items['pm-lamp-2']['rowId'], 'row-1')
        self.assertEqual(items['pm-lamp-2']['snapshot']['material_slots'][1]['preset'], 'gloss')
        self.assertEqual(items['pm-chair-1']['setId'], 'set-1')
        self.assertEqual(items['pm-chair-1']['materials'], {'Fabric': {'color': '#2e4a2e'}})
        for item in items.values():
            self.assertNotIn('unit_price', item['snapshot'])
            self.assertNotIn('locked', item)
