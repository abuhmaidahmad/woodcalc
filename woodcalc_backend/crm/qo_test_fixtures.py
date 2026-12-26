"""Shared test data for the Quick Order send / factory BOM tests."""
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from crm.models import Client
from inventory.models import Accessory, DrawerSystem, Material
from tenants.models import Company, CompanyMembership, CompanySettings

User = get_user_model()
Role = CompanyMembership.Role
URL = '/api/crm/quick-orders/'


def make_member(company, email, role, permissions=None):
    # No password: the tests log in with force_authenticate, and hashing one
    # (PBKDF2, slow on purpose) made every setUp take seconds.
    user = User.objects.create_user(username=email, email=email, password=None, user_type='manufacturer')
    CompanyMembership.objects.create(company=company, user=user, role=role, permissions=permissions or [])
    return user


class QuickOrderWorld:
    """A company with Quick Order on, its people, catalog and a client."""

    def __init__(self, slug='demadera'):
        self.company = Company.objects.create(name=slug.title(), slug=slug, status=Company.Status.ACTIVE)
        CompanySettings.objects.update_or_create(company=self.company, defaults={
            'features': {'quick_order': True},
            'flags': {'proposal_defaults': {'prices': {'hinge_pc': 1.5}, 'margin': 25},
                      'production_pricing': {'waste_pct': 20, 'overhead_pct': 5}},
        })
        c = self.company
        self.owner = make_member(c, f'owner@{slug}.test', Role.OWNER)
        self.sales = make_member(c, f'sales@{slug}.test', Role.STAFF)
        self.factory = make_member(c, f'factory@{slug}.test', Role.STAFF, ['production.edit_bom'])
        self.client = Client.objects.create(tenant=c, name='Customer')
        self.carcass = Material.objects.create(tenant=c, sku='WHT', name='White PB', material_type='carcass',
                                               price_per_board=24, board_width=2440, board_height=1220, board_thickness=18)
        self.front = Material.objects.create(tenant=c, sku='OAK', name='Oak', material_type='front', finish='wood',
                                             price_per_board='58.80', board_width=2800, board_height=2100, board_thickness=18)
        self.grey = Material.objects.create(tenant=c, sku='GRY', name='Grey', material_type='front',
                                            price_per_board=40, board_width=2800, board_height=2070, board_thickness=18)
        self.worktop = Material.objects.create(tenant=c, sku='QTZ', name='Quartz', material_type='worktop',
                                               price_unit='lm', price_per_board=120)
        self.drawers = DrawerSystem.objects.create(tenant=c, name='Tandem', box_construction='wood_box')
        self.pullout = Accessory.objects.create(tenant=c, name='Pull-out', sku='PO-1', price=40)

    def api(self, user):
        client = APIClient()
        client.force_authenticate(user)
        return client

    # Every size set, as the editor saves a line (an empty size is refused on send).
    def order_payload(self, **extra):
        return {
            'client': self.client.id, 'carcass_material': self.carcass.id, 'front_material': self.front.id,
            'opening_style': 'handle', 'drawer_system': self.drawers.id,
            'countertop_material': self.worktop.id, 'countertop_meters': '3.00', 'skirting_meters': '2.00',
            'extras': [{'label': 'Delivery', 'qty': 1, 'unitPrice': 30}],
            'lines': [
                {'item_type': 'cabinet', 'category': 'base', 'subtype': 'Standard', 'width': 600, 'height': 720, 'depth': 560, 'qty': 2,
                 'hinge_side': 'left', 'options': {'templateId': 'base_std_600'},
                 'accessories': [{'accessory': self.pullout.id, 'qty': 1, 'spec': {}}]},
                {'item_type': 'cabinet', 'category': 'base', 'subtype': 'Drawers', 'width': 600, 'height': 720, 'depth': 560, 'qty': 1,
                 'options': {'templateId': 'base_drw_600'}},
                {'item_type': 'cabinet', 'category': 'tall', 'subtype': 'Pantry', 'width': 600, 'height': 2220, 'depth': 560, 'qty': 1,
                 'hinge_side': 'right', 'lighting': 'interior', 'options': {'templateId': 'tall_pantry_600'}},
                {'item_type': 'filler', 'category': 'accessories', 'subtype': 'Filler', 'width': 50, 'height': 720, 'depth': 560, 'qty': 1,
                 'options': {'templateId': 'acc_filler_50'}},
            ],
            **extra,
        }

    def create_order(self, user=None, **extra):
        res = self.api(user or self.owner).post(URL, self.order_payload(**extra), format='json')
        assert res.status_code == 201, res.content
        return res.json()

    def confirm_and_send(self, user, order_id, body):
        """Confirm the order (contract signed), then send it: the first answer
        that isn't 200, or the send's."""
        api = self.api(user)
        res = api.post(f'{URL}{order_id}/confirm/', body, format='json')
        return res if res.status_code != 200 else api.post(f'{URL}{order_id}/send/', body, format='json')

    def browser_totals(self, order_id):
        """The totals the editor shows: the same engine, the same inputs."""
        from crm.models import QuickOrder
        from crm.quick_order_engine import engine_inputs, engine_version, quote
        from crm.quick_orders import QuickOrderSerializer
        order = QuickOrder.objects.get(pk=order_id)
        result = quote(QuickOrderSerializer(order).data, engine_inputs(self.company))
        return {'price_total': result['price'], 'vat_amount': result['vat'], 'cost_total': result['cost'],
                'engine_version': engine_version()}, result
