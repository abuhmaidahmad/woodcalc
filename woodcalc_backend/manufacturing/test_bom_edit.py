"""Quick Order phase 3: factory edits to a sent order's frozen cut list."""
from decimal import Decimal

from django.test import TestCase

from crm.models import QuickOrder
from crm.qo_test_fixtures import URL, QuickOrderWorld, make_member
from manufacturing.models import BomEditLog, WorkOrder
from tenants.models import CompanyMembership

WO_URL = '/api/manufacturing/work-orders/'


class BomEditTests(TestCase):
    def setUp(self):
        self.w = QuickOrderWorld()
        order = self.w.create_order()
        totals, _ = self.w.browser_totals(order['id'])
        res = self.w.api(self.w.owner).post(f"{URL}{order['id']}/send/", totals, format='json')
        assert res.status_code == 200, res.content
        self.order = QuickOrder.objects.get(pk=order['id'])
        self.wo = self.order.work_order
        self.price = self.order.price_locked

    def edit(self, data, user=None):
        return self.w.api(user or self.w.factory).post(f'{WO_URL}{self.wo.id}/bom-edit/', data, format='json')

    def piece(self, name_part, sku=None):
        return next(p for p in WorkOrder.objects.get(pk=self.wo.pk).bom_pieces
                    if name_part in p['name'] and (sku is None or p['sku'] == sku))

    def refresh(self):
        self.order.refresh_from_db()
        self.wo.refresh_from_db()

    def test_resize_moves_cost_not_price(self):
        door = self.piece('Door')
        res = self.edit({'action': 'change', 'ids': [door['id']], 'changes': {'length': door['length'] + 200}})
        self.assertEqual(res.status_code, 200, res.content)
        self.refresh()
        edited = next(p for p in self.wo.bom_pieces if p['id'] == door['id'])
        self.assertEqual(edited['length'], door['length'] + 200)
        self.assertTrue(edited['edited'])
        self.assertIsNone(edited['part'], 'old machining dropped so the DXF is the new outline')
        log = BomEditLog.objects.get(work_order=self.wo)
        self.assertEqual((log.action, log.user), ('change', self.w.factory))
        self.assertEqual(log.before[0]['length'], door['length'])
        self.assertGreater(log.cost_delta, 0)
        self.assertEqual(self.order.current_cost, self.order.original_cost + log.cost_delta)
        self.assertEqual(self.order.price_locked, self.price)
        self.assertEqual(self.order.price_total, self.price)

    def test_material_change_uses_the_new_rate(self):
        door = self.piece('Door', 'OAK')
        res = self.edit({'action': 'change', 'ids': [door['id']], 'changes': {'sku': 'GRY'}})
        self.assertEqual(res.status_code, 200, res.content)
        self.refresh()
        edited = next(p for p in self.wo.bom_pieces if p['id'] == door['id'])
        self.assertEqual((edited['sku'], edited['materialName']), ('GRY', 'Grey'))
        self.assertIsNotNone(edited['part'], 'same size keeps its machining')
        self.assertLess(BomEditLog.objects.get().cost_delta, 0, 'Grey is cheaper per m² than Oak')

    def test_qty_up_and_down_add_up(self):
        shelf = self.piece('Shelf')
        n = len(self.wo.bom_pieces)
        self.assertEqual(self.edit({'action': 'add', 'copy_of': shelf['id'], 'count': 3}).status_code, 200)
        self.refresh()
        self.assertEqual(len(self.wo.bom_pieces), n + 3)
        added = [p['id'] for p in self.wo.bom_pieces if p['id'].startswith(f'{self.wo.order_number}-R0-ADD-')]
        self.assertEqual(len(added), 3)
        self.assertEqual(self.edit({'action': 'remove', 'ids': added}).status_code, 200)
        self.refresh()
        self.assertEqual(len(self.wo.bom_pieces), n)
        up, down = BomEditLog.objects.order_by('timestamp', 'id')
        self.assertEqual(up.cost_delta, -down.cost_delta)
        self.assertEqual(self.order.current_cost, self.order.original_cost)

    def test_new_piece(self):
        res = self.edit({'action': 'add', 'piece': {'name': 'Extra shelf', 'length': 564, 'width': 500, 'sku': 'WHT'}})
        self.assertEqual(res.status_code, 200, res.content)
        self.refresh()
        new = self.wo.bom_pieces[-1]
        self.assertEqual((new['name'], new['length'], new['thickness'], new['sku']), ('Extra shelf', 564, 18, 'WHT'))
        self.assertGreater(self.order.current_cost, self.order.original_cost)

    def test_bad_edits_change_nothing(self):
        door = self.piece('Door')
        for data in (
            {'action': 'change', 'ids': [door['id']], 'changes': {'length': 0}},
            {'action': 'change', 'ids': [door['id']], 'changes': {'sku': 'NOPE'}},
            {'action': 'change', 'ids': ['not-a-piece'], 'changes': {'length': 100}},
            {'action': 'change', 'ids': [door['id']], 'changes': {}},
            {'action': 'add', 'copy_of': door['id'], 'count': 0},
            {'action': 'add', 'piece': {'name': '', 'length': 10, 'width': 10}},
            {'action': 'explode'},
        ):
            self.assertEqual(self.edit(data).status_code, 400, data)
        self.refresh()
        self.assertFalse(BomEditLog.objects.exists())
        self.assertEqual(self.order.current_cost, self.order.original_cost)

    def test_material_from_another_company_is_refused(self):
        other = QuickOrderWorld('other')
        other.carcass.sku = 'OTHER-ONLY'
        other.carcass.save()
        res = self.edit({'action': 'change', 'ids': [self.piece('Door')['id']], 'changes': {'sku': 'OTHER-ONLY'}})
        self.assertEqual(res.status_code, 400)

    def test_who_can_edit(self):
        door = self.piece('Door')
        data = {'action': 'change', 'ids': [door['id']], 'changes': {'length': 500}}
        self.assertEqual(self.edit(data, user=self.w.sales).status_code, 403)
        auditor = make_member(self.w.company, 'aud@demadera.test', CompanyMembership.Role.AUDITOR)
        self.assertEqual(self.edit(data, user=auditor).status_code, 403)
        admin = make_member(self.w.company, 'admin@demadera.test', CompanyMembership.Role.ADMIN)
        self.assertEqual(self.edit(data, user=admin).status_code, 200)
        other = QuickOrderWorld('other')
        self.assertEqual(self.edit(data, user=other.owner).status_code, 404)

    def test_planner_work_orders_and_closed_ones_are_not_editable(self):
        planner = WorkOrder.objects.create(tenant=self.w.company, product_name='Kitchen')
        res = self.w.api(self.w.owner).post(f'{WO_URL}{planner.id}/bom-edit/', {'action': 'remove', 'ids': ['x']}, format='json')
        self.assertEqual(res.status_code, 400)
        WorkOrder.objects.filter(pk=self.wo.pk).update(status='COMPLETED')
        self.assertEqual(self.edit({'action': 'remove', 'ids': [self.piece('Door')['id']]}).status_code, 400)

    def test_sales_sees_bom_changed_badge_but_no_costs(self):
        self.assertFalse(self.w.api(self.w.sales).get(f'{URL}{self.order.id}/').json()['bom_changed'])
        self.edit({'action': 'remove', 'ids': [self.piece('Shelf')['id']]})
        detail = self.w.api(self.w.sales).get(f'{URL}{self.order.id}/').json()
        self.assertTrue(detail['bom_changed'])
        self.assertNotIn('current_cost', detail)
        rows = self.w.api(self.w.sales).get(URL).json()
        rows = rows['results'] if isinstance(rows, dict) else rows
        self.assertTrue(rows[0]['bom_changed'])
        self.assertNotIn('current_cost', rows[0])

    def test_work_order_cost_summary_only_for_cost_users(self):
        self.edit({'action': 'remove', 'ids': [self.piece('Shelf')['id']]})
        self.refresh()
        owner = self.w.api(self.w.owner).get(f'{WO_URL}{self.wo.id}/').json()['quick_order']
        self.assertEqual(owner['reference'], self.order.reference)
        self.assertEqual(owner['bom_edits'], 1)
        self.assertEqual(Decimal(owner['original_cost']), self.order.original_cost)
        self.assertEqual(Decimal(owner['current_cost']), self.order.current_cost)
        self.assertEqual(Decimal(owner['net_price']), self.order.price_locked - self.order.vat_amount)
        factory = self.w.api(self.w.factory).get(f'{WO_URL}{self.wo.id}/').json()['quick_order']
        self.assertEqual(set(factory), {'id', 'reference', 'bom_edits'})
        history = self.w.api(self.w.factory).get(f'{WO_URL}{self.wo.id}/bom-edits/').json()
        self.assertEqual(len(history), 1)
        self.assertNotIn('cost_delta', history[0])
        self.assertIn('cost_delta', self.w.api(self.w.owner).get(f'{WO_URL}{self.wo.id}/bom-edits/').json()[0])

    def test_generic_work_order_update_cannot_touch_the_bom(self):
        before = WorkOrder.objects.get(pk=self.wo.pk).bom_pieces
        res = self.w.api(self.w.owner).patch(f'{WO_URL}{self.wo.id}/', {'bom_pieces': [], 'source': ''}, format='json')
        self.assertIn(res.status_code, (200, 400))
        wo = WorkOrder.objects.get(pk=self.wo.pk)
        self.assertEqual((wo.bom_pieces, wo.source), (before, 'quick_order'))


class StaleCuttingJobTests(TestCase):
    """A cutting job made before the factory edited the cut list is out of
    date: the optimizer flags it and its exports need confirming."""

    def setUp(self):
        self.w = QuickOrderWorld()
        order = self.w.create_order()
        totals, _ = self.w.browser_totals(order['id'])
        assert self.w.api(self.w.owner).post(f"{URL}{order['id']}/send/", totals, format='json').status_code == 200
        self.wo = QuickOrder.objects.get(pk=order['id']).work_order
        self.api = self.w.api(self.w.owner)

    def make_job(self, work_order=None):
        wo = work_order or self.wo
        res = self.api.post('/api/manufacturing/cutting-jobs/', {
            'work_order': wo.id, 'material': self.w.carcass.id, 'thickness': '18', 'kerf': '4',
            'parts': [{'label': 'Side panel', 'width': '720', 'height': '560', 'quantity': 2, 'grain_locked': False}],
        }, format='json')
        assert res.status_code == 201, res.content
        job_id = res.json()['id']
        assert self.api.post(f'/api/manufacturing/cutting-jobs/{job_id}/optimize/').status_code == 200
        return job_id

    def edit(self):
        piece = WorkOrder.objects.get(pk=self.wo.pk).bom_pieces[0]
        res = self.w.api(self.w.factory).post(f'{WO_URL}{self.wo.id}/bom-edit/',
                                               {'action': 'add', 'copy_of': piece['id'], 'count': 1}, format='json')
        assert res.status_code == 200, res.content

    def flag(self, job_id):
        return self.api.get(f'/api/manufacturing/cutting-jobs/{job_id}/').json()['bom_changed_since']

    def test_job_made_before_an_edit_is_flagged(self):
        job = self.make_job()
        self.assertFalse(self.flag(job))
        self.edit()
        self.assertTrue(self.flag(job))
        fresh = self.make_job()
        self.assertFalse(self.flag(fresh), 'a job made after the edit is current')

    def test_exports_of_a_stale_job_need_confirming(self):
        job = self.make_job()
        base = '/api/manufacturing/cutting-jobs/'
        urls = [f'{base}{job}/export-csv/', f'{base}{job}/export-pdf/',
                f'{base}export-xlsx/?ids={job}', f'{base}export-labels/?ids={job}']
        for url in urls:
            self.assertEqual(self.api.get(url).status_code, 200, url)
        self.edit()
        for url in urls:
            res = self.api.get(url)
            self.assertEqual(res.status_code, 409, url)
            self.assertEqual(res.json()['code'], 'cut_list_changed')
            self.assertEqual(res.json()['jobs'], [job])
            sep = '&' if '?' in url else '?'
            self.assertEqual(self.api.get(f'{url}{sep}confirm_stale=1').status_code, 200, url)

    def test_planner_work_orders_are_never_stale(self):
        planner = WorkOrder.objects.create(tenant=self.w.company, product_name='Kitchen')
        job = self.make_job(planner)
        BomEditLog.objects.create(work_order=planner, action='change', before=[], after=[], cost_delta=0)
        self.assertFalse(self.flag(job))
        self.assertEqual(self.api.get(f'/api/manufacturing/cutting-jobs/{job}/export-csv/').status_code, 200)
