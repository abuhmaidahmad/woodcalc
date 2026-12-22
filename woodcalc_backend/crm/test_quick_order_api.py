"""Quick Order API (phase 2): flag, tenant isolation, cost stripping, lines."""
from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from crm.models import Client, Project, QuickOrder, Room
from inventory.models import Accessory, DrawerSystem, Material
from tenants.models import Company, CompanyMembership, CompanySettings

User = get_user_model()
Role = CompanyMembership.Role
URL = '/api/crm/quick-orders/'


def make_member(company, email, role, permissions=None):
    user = User.objects.create_user(username=email, email=email, password='pass12345', user_type='manufacturer')
    CompanyMembership.objects.create(company=company, user=user, role=role, permissions=permissions or [])
    return user


def enable(company):
    settings, _ = CompanySettings.objects.get_or_create(company=company)
    settings.features = {'quick_order': True}
    settings.flags = {**settings.flags, 'proposal_defaults': {'prices': {'hinge_pc': 1.5}, 'margin': 25}}
    settings.save()


class QuickOrderApiBase(TestCase):
    def setUp(self):
        self.d = Company.objects.create(name='Demadera', slug='demadera', status=Company.Status.ACTIVE)
        self.o = Company.objects.create(name='Other', slug='other', status=Company.Status.ACTIVE)
        enable(self.d)
        self.owner = make_member(self.d, 'owner@d.com', Role.OWNER)
        self.sales = make_member(self.d, 'sales@d.com', Role.STAFF)
        self.other_owner = make_member(self.o, 'owner@o.com', Role.OWNER)
        self.client_d = Client.objects.create(tenant=self.d, name='Customer D')
        self.project_d = Project.objects.create(client=self.client_d, name='Kitchen')
        self.client_o = Client.objects.create(tenant=self.o, name='Customer O')
        self.front = Material.objects.create(tenant=self.d, sku='OAK', name='Oak', material_type='front')
        self.carcass = Material.objects.create(tenant=self.d, sku='WHT', name='White', material_type='carcass')
        self.foreign_mat = Material.objects.create(tenant=self.o, sku='OAK', name='Oak O', material_type='front')
        self.drawers = DrawerSystem.objects.create(tenant=self.d, name='Tandem')
        self.acc1 = Accessory.objects.create(tenant=self.d, name='Pull-out', sku='PO-1', price=40)
        self.acc2 = Accessory.objects.create(tenant=self.d, name='Basket', sku='BK-1', price=12)
        self.foreign_acc = Accessory.objects.create(tenant=self.o, name='X', sku='X-1', price=1)
        self.api = APIClient()

    def as_(self, user):
        self.api.force_authenticate(user)
        return self.api

    def payload(self, **extra):
        return {
            'client': self.client_d.id, 'project': self.project_d.id,
            'carcass_material': self.carcass.id, 'front_material': self.front.id,
            'opening_style': 'handle', 'drawer_system': self.drawers.id,
            'countertop_meters': '4.20', 'skirting_meters': '3.00',
            'price_total': '1000.00', 'cost_total': '700.00', 'vat_amount': '137.93',
            'lines': [
                {'item_type': 'cabinet', 'category': 'base', 'subtype': 'Standard', 'width': 450, 'qty': 1,
                 'hinge_side': 'left', 'lighting': 'none', 'line_price': '300.00', 'line_cost': '200.00',
                 'options': {'templateId': 'base_std_450'},
                 'accessories': [{'accessory': self.acc1.id, 'qty': 1, 'spec': {'name': 'Pull-out', 'price': '40'}},
                                 {'accessory': self.acc2.id, 'qty': 2, 'spec': {'name': 'Basket', 'price': '12'}}]},
                {'item_type': 'side_panel', 'category': 'accessories', 'subtype': 'Side Panel', 'width': 18, 'qty': 2},
            ],
            **extra,
        }

    def create(self, user=None, **extra):
        res = self.as_(user or self.owner).post(URL, self.payload(**extra), format='json')
        self.assertEqual(res.status_code, 201, res.content)
        return res.json()


class QuickOrderApiTests(QuickOrderApiBase):
    # ── flag ────────────────────────────────────────────────────────────────
    def test_flag_off_company_gets_403_everywhere(self):
        api = self.as_(self.other_owner)
        self.assertEqual(api.get(URL).status_code, 403)
        self.assertEqual(api.post(URL, {'client': self.client_o.id}, format='json').status_code, 403)

    def test_flag_switched_off_blocks_existing_orders(self):
        order = self.create()
        CompanySettings.objects.filter(company=self.d).update(features={'quick_order': False})
        self.assertEqual(self.as_(self.owner).get(f"{URL}{order['id']}/").status_code, 403)

    # ── create / defaults ───────────────────────────────────────────────────
    def test_create_copies_company_defaults_and_saves_lines(self):
        order = self.create()
        self.assertEqual(order['reference'][:3], 'QO-')
        self.assertEqual(order['status'], 'draft')
        self.assertEqual(order['rates'], {'hinge_pc': 1.5})
        self.assertEqual(order['margin_pct'], '25.00')
        self.assertEqual(len(order['lines']), 2)
        accs = order['lines'][0]['accessories']
        self.assertEqual([(a['accessory_name'], a['qty']) for a in accs], [('Pull-out', 1), ('Basket', 2)])
        self.assertEqual(QuickOrder.objects.get(pk=order['id']).created_by, self.owner)

    def test_cost_user_can_override_rates_and_margin(self):
        order = self.create(rates={'hinge_pc': 2}, margin_pct='40')
        self.assertEqual((order['rates'], order['margin_pct']), ({'hinge_pc': 2}, '40.00'))

    # ── cost visibility ─────────────────────────────────────────────────────
    def test_non_cost_user_gets_no_cost_fields(self):
        order = self.create()
        api = self.as_(self.sales)
        detail = api.get(f"{URL}{order['id']}/").json()
        for field in ('cost_total', 'original_cost', 'current_cost'):
            self.assertNotIn(field, detail)
        self.assertTrue(all('line_cost' not in line for line in detail['lines']))
        self.assertIn('price_total', detail)
        listed = api.get(URL).json()
        rows = listed['results'] if isinstance(listed, dict) else listed
        self.assertNotIn('cost_total', rows[0])
        self.assertNotIn('cost', str(sorted(rows[0].keys())))

    def test_cost_user_sees_cost_fields(self):
        order = self.create()
        detail = self.as_(self.owner).get(f"{URL}{order['id']}/").json()
        self.assertEqual(detail['cost_total'], '700.00')
        self.assertEqual(detail['lines'][0]['line_cost'], '200.00')

    def test_non_cost_user_cannot_override_rates_or_margin(self):
        order = self.create(user=self.sales, rates={'hinge_pc': 99}, margin_pct='90')
        saved = QuickOrder.objects.get(pk=order['id'])
        self.assertEqual((saved.rates, float(saved.margin_pct)), ({'hinge_pc': 1.5}, 25.0))
        res = self.as_(self.sales).patch(f"{URL}{order['id']}/", {'margin_pct': '1', 'rates': {}}, format='json')
        self.assertEqual(res.status_code, 200)
        saved.refresh_from_db()
        self.assertEqual(float(saved.margin_pct), 25.0)

    # ── tenant isolation ────────────────────────────────────────────────────
    def test_other_company_cannot_see_or_touch_orders(self):
        order = self.create()
        enable(self.o)
        api = self.as_(self.other_owner)
        listed = api.get(URL).json()
        rows = listed['results'] if isinstance(listed, dict) else listed
        self.assertEqual(rows, [])
        self.assertEqual(api.get(f"{URL}{order['id']}/").status_code, 404)
        self.assertEqual(api.patch(f"{URL}{order['id']}/", {'notes': 'x'}, format='json').status_code, 404)
        self.assertEqual(api.delete(f"{URL}{order['id']}/").status_code, 404)

    def test_rejects_other_company_records(self):
        api = self.as_(self.owner)
        for bad in ({'client': self.client_o.id, 'project': None}, {'front_material': self.foreign_mat.id}):
            self.assertEqual(api.post(URL, self.payload(**bad), format='json').status_code, 400, bad)
        payload = self.payload()
        payload['lines'][0]['accessories'] = [{'accessory': self.foreign_acc.id, 'qty': 1}]
        self.assertEqual(api.post(URL, payload, format='json').status_code, 400)
        payload = self.payload()
        payload['lines'][0]['front_material'] = self.foreign_mat.id
        self.assertEqual(api.post(URL, payload, format='json').status_code, 400)

    def test_project_must_belong_to_client(self):
        other_client = Client.objects.create(tenant=self.d, name='Someone else')
        res = self.as_(self.owner).post(URL, self.payload(client=other_client.id), format='json')
        self.assertEqual(res.status_code, 400)

    # ── edit rules ──────────────────────────────────────────────────────────
    def test_update_replaces_lines(self):
        order = self.create()
        res = self.as_(self.owner).patch(f"{URL}{order['id']}/", {'lines': [
            {'item_type': 'filler', 'category': 'accessories', 'subtype': 'Filler', 'width': 50, 'qty': 3}]}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual([(l['subtype'], l['qty']) for l in res.json()['lines']], [('Filler', 3)])

    def test_sent_order_is_read_only(self):
        order = self.create()
        QuickOrder.objects.filter(pk=order['id']).update(status='sent_to_factory')
        api = self.as_(self.owner)
        self.assertEqual(api.patch(f"{URL}{order['id']}/", {'notes': 'x'}, format='json').status_code, 403)
        self.assertEqual(api.delete(f"{URL}{order['id']}/").status_code, 403)

    def test_status_and_lock_fields_not_writable(self):
        order = self.create(status='completed', price_locked='1', original_cost='1')
        saved = QuickOrder.objects.get(pk=order['id'])
        self.assertEqual((saved.status, saved.price_locked, saved.original_cost), ('draft', None, None))

    def test_auditor_cannot_write(self):
        auditor = make_member(self.d, 'aud@d.com', Role.AUDITOR)
        self.assertEqual(self.as_(auditor).post(URL, self.payload(), format='json').status_code, 403)
        self.assertEqual(self.as_(auditor).get(URL).status_code, 200)

    def test_duplicate(self):
        order = self.create()
        res = self.as_(self.owner).post(f"{URL}{order['id']}/duplicate/")
        self.assertEqual(res.status_code, 201, res.content)
        copy = res.json()
        self.assertNotEqual(copy['reference'], order['reference'])
        self.assertEqual(len(copy['lines']), 2)
        self.assertEqual(len(copy['lines'][0]['accessories']), 2)


class QuickOrderLineChecksTests(QuickOrderApiBase):
    """The server's backup checks on a line, behind the editor's own."""

    def line_errors(self, **fields):
        payload = self.payload()
        payload['lines'][0].update(fields)
        res = self.as_(self.owner).post(URL, payload, format='json')
        self.assertEqual(res.status_code, 400, res.content)
        return res.json()['lines'][0]

    def test_zero_width_is_refused(self):
        self.assertIn('width', self.line_errors(width=0))

    def test_zero_height_and_depth_are_refused(self):
        errors = self.line_errors(height=0, depth=0)
        self.assertIn('height', errors)
        self.assertIn('depth', errors)

    def test_zero_quantity_is_refused(self):
        self.assertIn('qty', self.line_errors(qty=0))

    def test_negative_width_is_refused(self):
        self.assertIn('width', self.line_errors(width=-5))


class CabinetUsageTests(QuickOrderApiBase):
    """Most-used cabinets for the order editor's cabinet box."""
    USAGE = URL + 'cabinet-usage/'

    def test_counts_quick_order_lines_by_template_and_qty(self):
        self.create()
        self.create()
        res = self.as_(self.owner).get(self.USAGE)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()['templates'], {'base_std_450': 2})

    def test_counts_planner_rooms_by_category_and_label(self):
        Room.objects.create(project=self.project_d, name='Kitchen', planner_data={'cabinets': [
            {'category': 'base', 'label': 'Base 600'}, {'category': 'base', 'label': 'Base 600'},
            {'category': 'corner', 'label': 'Blind 1200'}, {'label': 'no category'}, 'not a cabinet',
        ]})
        labels = self.as_(self.owner).get(self.USAGE).json()['labels']
        self.assertEqual(labels, {'base|Base 600': 2, 'corner|Blind 1200': 1})

    def test_only_the_companys_own(self):
        other_project = Project.objects.create(client=self.client_o, name='Theirs')
        Room.objects.create(project=other_project, name='K', planner_data={'cabinets': [{'category': 'base', 'label': 'Base 900'}]})
        enable(self.o)
        self.create()
        mine = self.as_(self.owner).get(self.USAGE).json()
        self.assertNotIn('base|Base 900', mine['labels'])
        theirs = self.as_(self.other_owner).get(self.USAGE).json()
        self.assertEqual(theirs['templates'], {})
        self.assertEqual(theirs['labels'], {'base|Base 900': 1})

    def test_needs_the_feature(self):
        self.assertEqual(self.as_(self.other_owner).get(self.USAGE).status_code, 403)
