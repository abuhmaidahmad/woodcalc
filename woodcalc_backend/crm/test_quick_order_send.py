"""Quick Order phase 3: send to factory (server re-pricing in Node, validation,
locking, the frozen-BOM work order)."""
from decimal import Decimal

from django.test import TestCase

from crm.models import QuickOrder
from crm.qo_test_fixtures import URL, QuickOrderWorld, make_member
from manufacturing.models import WorkOrder
from tenants.models import CompanyMembership


class SendToFactoryTests(TestCase):
    def setUp(self):
        self.w = QuickOrderWorld()
        self.order = self.w.create_order()
        self.totals, self.result = self.w.browser_totals(self.order['id'])

    def send(self, user=None, totals=None, order_id=None):
        return self.w.api(user or self.w.owner).post(f"{URL}{order_id or self.order['id']}/send/",
                                                     totals if totals is not None else self.totals, format='json')

    def test_send_locks_price_and_creates_frozen_work_order(self):
        res = self.send()
        self.assertEqual(res.status_code, 200, res.content)
        body = res.json()
        self.assertEqual(body['status'], 'sent_to_factory')
        order = QuickOrder.objects.get(pk=self.order['id'])
        price, cost = Decimal(str(self.totals['price_total'])), Decimal(str(self.totals['cost_total']))
        self.assertEqual(order.price_locked, price)
        self.assertEqual(order.price_total, price)
        self.assertEqual((order.original_cost, order.current_cost, order.cost_total), (cost, cost, cost))
        self.assertEqual(order.sent_by, self.w.owner)
        self.assertIsNotNone(order.sent_at)
        wo = order.work_order
        self.assertEqual((wo.source, wo.quantity, wo.tenant_id), ('quick_order', 5, self.w.company.id))
        self.assertEqual(body['work_order_number'], wo.order_number)
        pieces = wo.bom_pieces
        self.assertGreater(len(pieces), 20)
        self.assertTrue(all(p['id'].startswith(f'{wo.order_number}-R0-') for p in pieces))
        self.assertEqual(len({p['id'] for p in pieces}), len(pieces), 'piece ids are unique')
        self.assertTrue({'length', 'width', 'thickness', 'sku', 'kind', 'name'} <= set(pieces[0]))
        self.assertIn('OAK', {p['sku'] for p in pieces})
        # Line prices are the server's.
        line = order.lines.get(line_no=1)
        self.assertEqual(line.line_price, Decimal(str(self.result['lines'][str(line.id)]['price'])))

    def test_sent_order_is_read_only(self):
        self.assertEqual(self.send().status_code, 200)
        api = self.w.api(self.w.owner)
        self.assertEqual(api.patch(f"{URL}{self.order['id']}/", {'notes': 'x'}, format='json').status_code, 403)
        self.assertEqual(api.delete(f"{URL}{self.order['id']}/").status_code, 403)
        again = self.send()
        self.assertEqual(again.status_code, 409)
        self.assertEqual(WorkOrder.objects.filter(source='quick_order').count(), 1)

    def test_tampered_price_is_rejected(self):
        bad = {**self.totals, 'price_total': round(self.totals['price_total'] - 100, 2)}
        res = self.send(totals=bad)
        self.assertEqual(res.status_code, 409, res.content)
        self.assertEqual(res.json()['fields'], ['price_total'])
        order = QuickOrder.objects.get(pk=self.order['id'])
        self.assertEqual(order.status, 'draft')
        self.assertIsNone(order.price_locked)
        self.assertIsNone(order.work_order)
        self.assertFalse(WorkOrder.objects.exists(), 'the work order is rolled back')

    def test_tampered_vat_or_cost_is_rejected(self):
        for field in ('vat_amount', 'cost_total'):
            bad = {**self.totals, field: round(self.totals[field] + 0.05, 2)}
            res = self.send(totals=bad)
            self.assertEqual(res.status_code, 409, field)
            self.assertEqual(res.json()['fields'], [field])

    def test_tampered_stored_price_is_ignored(self):
        """A price saved on the draft through the API is not what gets locked:
        the server's own price is."""
        self.w.api(self.w.owner).patch(f"{URL}{self.order['id']}/", {'price_total': '1.00'}, format='json')
        self.assertEqual(self.send(totals={**self.totals, 'price_total': 1.0}).status_code, 409)
        self.assertEqual(self.send().status_code, 200)
        self.assertEqual(QuickOrder.objects.get(pk=self.order['id']).price_locked, Decimal(str(self.totals['price_total'])))

    def test_rates_changed_behind_the_editors_back_are_caught(self):
        QuickOrder.objects.filter(pk=self.order['id']).update(margin_pct=Decimal('60'))
        self.assertEqual(self.send().status_code, 409)

    def test_totals_are_required(self):
        res = self.send(totals={'price_total': self.totals['price_total']})
        self.assertEqual(res.status_code, 400)
        self.assertEqual(self.send(totals={**self.totals, 'price_total': 'abc'}).status_code, 400)

    def test_sales_user_can_send_and_sees_no_costs(self):
        res = self.send(user=self.w.sales)
        self.assertEqual(res.status_code, 200, res.content)
        body = res.json()
        for field in ('cost_total', 'original_cost', 'current_cost'):
            self.assertNotIn(field, body)
        self.assertTrue(all('line_cost' not in line for line in body['lines']))

    def test_auditor_and_other_company_cannot_send(self):
        auditor = make_member(self.w.company, 'aud@demadera.test', CompanyMembership.Role.AUDITOR)
        self.assertEqual(self.send(user=auditor).status_code, 403)
        other = QuickOrderWorld('other')
        self.assertEqual(self.send(user=other.owner).status_code, 404)
        self.assertEqual(QuickOrder.objects.get(pk=self.order['id']).status, 'draft')


class SendValidationTests(TestCase):
    def setUp(self):
        self.w = QuickOrderWorld()

    def issues_for(self, **extra):
        order = self.w.create_order(**extra)
        totals, result = self.w.browser_totals(order['id'])
        res = self.w.api(self.w.owner).post(f"{URL}{order['id']}/send/", totals, format='json')
        self.assertEqual(res.status_code, 400, res.content)
        self.assertEqual(QuickOrder.objects.get(pk=order['id']).status, 'draft')
        self.assertFalse(WorkOrder.objects.exists())
        return {i['code'] for i in res.json()['issues']}, result['issues']

    def lines(self, **changes):
        lines = self.w.order_payload()['lines']
        lines[0] = {**lines[0], **changes}
        return lines

    def test_hinge_side_required_on_single_door_cabinets(self):
        codes, browser = self.issues_for(lines=self.lines(hinge_side=''))
        self.assertEqual(codes, {'no_hinge'})
        self.assertEqual(browser, [{'code': 'no_hinge', 'line': browser[0]['line']}], 'the editor sees the same issue')

    def test_zero_sizes(self):
        self.assertEqual(self.issues_for(lines=self.lines(width=0))[0], {'zero_size'})
        self.assertEqual(self.issues_for(lines=self.lines(depth=0))[0], {'zero_size'})

    def test_materials_must_be_resolved(self):
        self.assertIn('no_front', self.issues_for(front_material=None)[0])
        self.assertIn('no_carcass', self.issues_for(carcass_material=None)[0])
        self.assertIn('no_countertop', self.issues_for(countertop_material=None)[0])

    def test_material_without_a_sku_is_unresolved(self):
        self.w.grey.sku = ''
        self.w.grey.save()
        codes, _ = self.issues_for(lines=self.lines(front_material=self.w.grey.id))
        self.assertIn('unresolved_material', codes)

    def test_order_needs_lines(self):
        self.assertIn('no_lines', self.issues_for(lines=[])[0])

    def test_two_door_cabinet_needs_no_hinge_side(self):
        lines = self.lines(hinge_side='', options={'templateId': 'base_std_800'}, width=800)
        order = self.w.create_order(lines=lines)
        totals, result = self.w.browser_totals(order['id'])
        self.assertEqual(result['issues'], [])


class EngineInputsTests(TestCase):
    def test_inputs_endpoint_is_flagged_and_tenant_scoped(self):
        w = QuickOrderWorld()
        other = QuickOrderWorld('other')
        res = w.api(w.sales).get(f'{URL}engine-inputs/')
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual({m['sku'] for m in body['materials']}, {'WHT', 'OAK', 'GRY', 'QTZ'})
        self.assertEqual([d['name'] for d in body['drawer_systems']], ['Tandem'])
        self.assertTrue(body['flags']['height_standards'])
        self.assertNotIn('proposal_defaults', body['flags'])
        self.assertNotIn('features', body['flags'])
        other.company.settings.features = {}
        other.company.settings.save()
        self.assertEqual(other.api(other.owner).get(f'{URL}engine-inputs/').status_code, 403)
