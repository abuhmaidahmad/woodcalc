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
        return self.w.confirm_and_send(user or self.w.owner, order_id or self.order['id'],
                                       totals if totals is not None else self.totals)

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
        res = self.w.confirm_and_send(self.w.owner, order['id'], totals)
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
        self.assertEqual(browser, [{'code': 'no_hinge', 'line': browser[0]['line'], 'field': 'hinge'}], 'the editor sees the same issue')

    def test_zero_sizes_are_refused_when_saved(self):
        for change in ({'width': 0}, {'depth': 0}, {'height': 0}, {'qty': 0}):
            res = self.w.api(self.w.owner).post(URL, self.w.order_payload(lines=self.lines(**change)), format='json')
            self.assertEqual(res.status_code, 400, change)
            self.assertIn(next(iter(change)), res.json()['lines'][0])

    def test_empty_and_out_of_range_sizes_are_refused_on_send(self):
        codes, browser = self.issues_for(lines=self.lines(height=None))
        self.assertEqual(codes, {'size_required'})
        self.assertEqual(browser[0]['field'], 'height')
        codes, browser = self.issues_for(lines=self.lines(width=4000))
        self.assertEqual(codes, {'size_range'})
        self.assertEqual(browser[0]['params'], {'dim': 'width', 'min': 100, 'max': 1500})

    def test_blind_corner_needs_its_side(self):
        blind = {'item_type': 'cabinet', 'category': 'corner', 'subtype': 'Blind', 'width': 1200, 'height': 720, 'depth': 560,
                 'qty': 1, 'options': {'templateId': 'base_blind_1200'}}
        codes, _ = self.issues_for(lines=[blind])
        self.assertEqual(codes, {'no_blind_side'})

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


class EngineVersionTests(TestCase):
    """A page loaded before an update prices with the old engine: the send is
    refused as "refresh", not as a price mismatch."""

    def setUp(self):
        self.w = QuickOrderWorld()
        self.order = self.w.create_order()
        self.totals, _ = self.w.browser_totals(self.order['id'])

    def send(self, **changes):
        body = {k: v for k, v in {**self.totals, **changes}.items() if v is not None}
        return self.w.confirm_and_send(self.w.owner, self.order['id'], body)

    def test_old_or_missing_engine_version_asks_for_a_refresh(self):
        from crm.quick_order_engine import engine_version
        self.assertRegex(engine_version(), r'^[0-9a-f]{12}$')
        for version in ('0123456789ab', None, ''):
            res = self.send(engine_version=version)
            self.assertEqual(res.status_code, 409, version)
            self.assertEqual(res.json()['code'], 'engine_outdated')
            self.assertIn('Refresh', res.json()['detail'])
        # Checked before pricing: even wrong totals get the refresh message.
        self.assertEqual(self.send(engine_version='old', price_total=1).json()['code'], 'engine_outdated')
        self.assertFalse(WorkOrder.objects.exists())
        self.assertEqual(self.send().status_code, 200)

    def test_price_mismatch_is_its_own_code(self):
        self.assertEqual(self.send(price_total=1).json()['code'], 'price_mismatch')

    def test_engine_inputs_carry_the_server_version(self):
        from crm.quick_order_engine import engine_version
        body = self.w.api(self.w.sales).get(f'{URL}engine-inputs/').json()
        self.assertEqual(body['engine_version'], engine_version())

    def test_bundle_reports_the_version_it_was_stamped_with(self):
        from crm.quick_order_engine import engine_version, run_engine
        self.assertEqual(run_engine({'op': 'bom_cost', 'sets': [], 'inputs': {}, 'rates': {}})['engine_version'],
                         engine_version())


class UnpricedMaterialTests(TestCase):
    """Materials with no price of their own are quoted at the default rate:
    cost users confirm, others are sent to an admin."""

    def setUp(self):
        self.w = QuickOrderWorld()
        self.w.grey.price_per_board = None
        self.w.grey.save()
        lines = self.w.order_payload()['lines']
        lines[0] = {**lines[0], 'front_material': self.w.grey.id}
        self.order = self.w.create_order(lines=lines)
        self.totals, self.result = self.w.browser_totals(self.order['id'])

    def send(self, user, **extra):
        return self.w.confirm_and_send(user, self.order['id'], {**self.totals, **extra})

    def test_the_quote_lists_them(self):
        self.assertEqual(self.result['unpriced'], [{'id': self.w.grey.id, 'sku': 'GRY', 'name': 'Grey'}])

    def test_sales_user_is_blocked(self):
        for extra in ({}, {'accept_unpriced': True}):
            res = self.send(self.w.sales, **extra)
            self.assertEqual(res.status_code, 403)
            self.assertEqual(res.json()['code'], 'unpriced_blocked')
            self.assertEqual([m['sku'] for m in res.json()['materials']], ['GRY'])
            self.assertIn('admin', res.json()['detail'])
        self.assertEqual(QuickOrder.objects.get(pk=self.order['id']).status, 'draft')
        self.assertFalse(WorkOrder.objects.exists())

    def test_cost_user_must_confirm(self):
        res = self.send(self.w.owner)
        self.assertEqual(res.status_code, 409)
        self.assertEqual(res.json()['code'], 'unpriced_materials')
        self.assertFalse(WorkOrder.objects.exists())
        self.assertEqual(self.send(self.w.owner, accept_unpriced='yes').status_code, 409, 'only a real true confirms')
        res = self.send(self.w.owner, accept_unpriced=True)
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.json()['status'], 'sent_to_factory')

    def test_board_price_without_board_size_counts_as_unpriced(self):
        from inventory.models import Material
        Material.objects.filter(pk=self.w.grey.pk).update(price_per_board=40, board_width=None)
        _, result = self.w.browser_totals(self.order['id'])
        self.assertEqual([m['sku'] for m in result['unpriced']], ['GRY'])
        Material.objects.filter(pk=self.w.grey.pk).update(board_width=2800)
        _, result = self.w.browser_totals(self.order['id'])
        self.assertEqual(result['unpriced'], [])

    def test_countertop_counts_only_with_meters(self):
        from inventory.models import Material
        Material.objects.filter(pk=self.w.grey.pk).update(price_per_board=40)
        Material.objects.filter(pk=self.w.worktop.pk).update(price_per_board=None)
        _, result = self.w.browser_totals(self.order['id'])
        self.assertEqual([m['sku'] for m in result['unpriced']], ['QTZ'])
        QuickOrder.objects.filter(pk=self.order['id']).update(countertop_meters=0)
        _, result = self.w.browser_totals(self.order['id'])
        self.assertEqual(result['unpriced'], [])


class EngineCheckCommandTests(TestCase):
    def test_reports_ok_with_node(self):
        from io import StringIO
        from django.core.management import call_command
        out = StringIO()
        call_command('check_quick_order_engine', stdout=out)
        self.assertIn('Quick Order engine', out.getvalue())
        self.assertIn('OK', out.getvalue())

    def test_fails_clearly_without_node(self):
        from unittest import mock
        from django.core.management import call_command
        from django.core.management.base import CommandError
        with mock.patch('crm.management.commands.check_quick_order_engine.node_binary', return_value=None):
            with self.assertRaisesRegex(CommandError, 'Node.js not found'):
                call_command('check_quick_order_engine')


class ConfirmTests(TestCase):
    """Order, proposal, contract, then the factory: nothing is sent before the
    customer confirms, and the confirmed price is the one that stays."""

    def setUp(self):
        self.w = QuickOrderWorld()
        self.order = self.w.create_order()
        self.totals, _ = self.w.browser_totals(self.order['id'])

    def post(self, action, user=None, body=None):
        return self.w.api(user or self.w.owner).post(f"{URL}{self.order['id']}/{action}/", self.totals if body is None else body, format='json')

    def saved(self):
        return QuickOrder.objects.get(pk=self.order['id'])

    def test_a_draft_cannot_go_to_the_factory(self):
        res = self.post('send')
        self.assertEqual((res.status_code, res.json()['code']), (409, 'not_confirmed'))
        self.assertFalse(WorkOrder.objects.exists())

    def test_confirm_locks_the_price_without_a_work_order(self):
        res = self.post('confirm', self.w.sales)
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.json()['status'], 'confirmed')
        self.assertNotIn('cost_total', res.json())
        order = self.saved()
        self.assertEqual(order.price_locked, Decimal(str(self.totals['price_total'])))
        self.assertEqual(order.confirmed_by, self.w.sales)
        self.assertIsNotNone(order.confirmed_at)
        self.assertIsNone(order.original_cost)
        self.assertFalse(WorkOrder.objects.exists())
        self.assertEqual(self.post('confirm').json()['code'], 'already_confirmed')
        api = self.w.api(self.w.owner)
        self.assertEqual(api.patch(f"{URL}{self.order['id']}/", {'notes': 'x'}, format='json').status_code, 403)
        self.assertEqual(api.delete(f"{URL}{self.order['id']}/").status_code, 403)

    def test_a_price_change_after_confirming_moves_the_cost_only(self):
        self.post('confirm')
        confirmed = self.saved()
        self.w.front.price_per_board = 200
        self.w.front.save()
        res = self.post('send')
        self.assertEqual(res.status_code, 200, res.content)
        order = self.saved()
        self.assertEqual((order.price_locked, order.price_total), (confirmed.price_locked, confirmed.price_total))
        self.assertGreater(order.original_cost, confirmed.cost_total)
        self.assertEqual(self.post('send').json()['code'], 'already_sent')

    def test_reopen_is_for_owners_and_only_before_the_factory(self):
        self.assertEqual(self.post('reopen').status_code, 409)
        self.post('confirm')
        self.assertEqual(self.post('reopen', self.w.sales).status_code, 403)
        res = self.post('reopen')
        self.assertEqual((res.status_code, res.json()['status']), (200, 'draft'))
        order = self.saved()
        self.assertEqual((order.price_locked, order.confirmed_by, order.confirmed_at), (None, None, None))
        self.assertEqual(self.post('confirm').status_code, 200)
        self.assertEqual(self.post('send').status_code, 200)
        self.assertEqual(self.post('reopen').status_code, 409)

    def test_other_company_cannot_touch_it(self):
        other = QuickOrderWorld('other')
        for action in ('confirm', 'reopen', 'send'):
            self.assertEqual(self.post(action, other.owner).status_code, 404, action)
