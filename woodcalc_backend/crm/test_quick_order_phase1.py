"""Quick Order phase 1: feature flag, platform toggle, cost visibility, company
default rates, order numbering, WorkOrder source fields (docs/quick-order-spec.md)."""
from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.test import APIClient, APIRequestFactory, force_authenticate
from rest_framework.views import APIView

from crm.models import Client, QuickOrder
from manufacturing.models import WorkOrder
from tenants.models import Company, CompanyMembership, CompanySettings, feature_enabled
from tenants.permissions import FeatureEnabled, HasActiveCompany, can_see_costs

User = get_user_model()
Role = CompanyMembership.Role
SETTINGS_URL = '/api/tenants/settings/'
ME_URL = '/api/auth/me/'


def make_user(email, **extra):
    return User.objects.create_user(username=email, email=email, password='pass12345',
                                    user_type='manufacturer', **extra)


def make_member(company, email, role, permissions=None):
    user = make_user(email)
    CompanyMembership.objects.create(company=company, user=user, role=role, permissions=permissions or [])
    return user


class _QuickOrderProbe(APIView):
    permission_classes = [IsAuthenticated, HasActiveCompany, FeatureEnabled('quick_order')]

    def get(self, request):
        return Response({'ok': True})


class Base(TestCase):
    def setUp(self):
        self.demadera = Company.objects.create(name='Demadera', slug='demadera', status=Company.Status.ACTIVE)
        self.other = Company.objects.create(name='Other', slug='other', status=Company.Status.ACTIVE)
        self.owner = make_member(self.demadera, 'owner@d.com', Role.OWNER)
        self.admin = make_member(self.demadera, 'admin@d.com', Role.ADMIN)
        self.staff = make_member(self.demadera, 'staff@d.com', Role.STAFF)
        self.staff_costs = make_member(self.demadera, 'staff2@d.com', Role.STAFF, ['sales.view_costs'])
        self.installer = make_member(self.demadera, 'inst@d.com', Role.INSTALLER, ['sales.view_costs'])
        self.other_owner = make_member(self.other, 'owner@o.com', Role.OWNER)
        self.api = APIClient()

    def enable(self, company, on=True):
        settings, _ = CompanySettings.objects.get_or_create(company=company)
        settings.features = {**settings.features, 'quick_order': on}
        settings.save()


class FeatureFlagTests(Base):
    def probe(self, user):
        request = APIRequestFactory().get('/probe/')
        force_authenticate(request, user=user)
        return _QuickOrderProbe.as_view()(request)

    def test_off_by_default(self):
        self.assertFalse(feature_enabled(self.demadera, 'quick_order'))
        self.assertEqual(self.probe(self.owner).status_code, 403)

    def test_on_for_one_company_only(self):
        self.enable(self.demadera)
        self.assertEqual(self.probe(self.owner).status_code, 200)
        self.assertEqual(self.probe(self.staff).status_code, 200)
        self.assertEqual(self.probe(self.other_owner).status_code, 403)

    def test_switched_back_off(self):
        self.enable(self.demadera)
        self.enable(self.demadera, False)
        self.assertEqual(self.probe(self.owner).status_code, 403)

    def test_owner_cannot_enable_through_settings(self):
        self.api.force_authenticate(self.owner)
        res = self.api.patch(SETTINGS_URL, {'features': {'quick_order': True}, 'quick_order': True}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertNotIn('features', res.json())
        self.assertFalse(feature_enabled(self.demadera, 'quick_order'))

    def test_user_payload_lists_enabled_features(self):
        self.api.force_authenticate(self.owner)
        self.assertEqual(self.api.get(ME_URL).json()['company']['features'], [])
        self.enable(self.demadera)
        self.assertEqual(self.api.get(ME_URL).json()['company']['features'], ['quick_order'])
        self.api.force_authenticate(self.other_owner)
        self.assertEqual(self.api.get(ME_URL).json()['company']['features'], [])


class PlatformToggleTests(Base):
    def url(self, company):
        return f'/api/platform-admin/companies/{company.id}/features/'

    def test_platform_staff_can_toggle(self):
        platform = make_user('ahmad@woodcalc.com', is_staff=True)
        self.api.force_authenticate(platform)
        self.assertEqual(self.api.get(self.url(self.demadera)).json(), {'quick_order': False})
        res = self.api.patch(self.url(self.demadera), {'quick_order': True}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {'quick_order': True})
        self.assertTrue(feature_enabled(self.demadera, 'quick_order'))
        self.assertFalse(feature_enabled(self.other, 'quick_order'))

    def test_rejects_unknown_keys_and_non_booleans(self):
        self.api.force_authenticate(make_user('ahmad@woodcalc.com', is_staff=True))
        self.assertEqual(self.api.patch(self.url(self.demadera), {'nope': True}, format='json').status_code, 400)
        self.assertEqual(self.api.patch(self.url(self.demadera), {'quick_order': 'yes'}, format='json').status_code, 400)

    def test_company_owner_cannot_toggle(self):
        self.api.force_authenticate(self.owner)
        res = self.api.patch(self.url(self.demadera), {'quick_order': True}, format='json')
        self.assertEqual(res.status_code, 403)
        self.assertFalse(feature_enabled(self.demadera, 'quick_order'))


class CostVisibilityTests(Base):
    def membership(self, user):
        return CompanyMembership.objects.get(user=user)

    def test_rule(self):
        self.assertTrue(can_see_costs(self.membership(self.owner)))
        self.assertTrue(can_see_costs(self.membership(self.admin)))
        self.assertFalse(can_see_costs(self.membership(self.staff)))
        self.assertTrue(can_see_costs(self.membership(self.staff_costs)))
        self.assertFalse(can_see_costs(self.membership(self.installer)))  # field roles never
        self.assertFalse(can_see_costs(None))

    def test_user_payload(self):
        for user, expected in ((self.owner, True), (self.staff, False), (self.staff_costs, True)):
            self.api.force_authenticate(user)
            self.assertEqual(self.api.get(ME_URL).json()['company']['can_see_costs'], expected)

    def test_field_roles_get_no_cost_key_at_all(self):
        self.api.force_authenticate(self.installer)
        self.assertNotIn('can_see_costs', self.api.get(ME_URL).json()['company'])


class ProposalDefaultsTests(Base):
    DEFAULTS = {'prices': {'hinge_pc': 1.5, 'led_strip_m': 9}, 'margin': 25}

    def test_owner_saves_and_cost_users_read(self):
        self.api.force_authenticate(self.owner)
        res = self.api.patch(SETTINGS_URL, {'proposal_defaults': self.DEFAULTS}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()['proposal_defaults'], {'prices': {'hinge_pc': 1.5, 'led_strip_m': 9.0}, 'margin': 25.0})
        self.api.force_authenticate(self.staff_costs)
        self.assertEqual(self.api.get(SETTINGS_URL).json()['proposal_defaults']['margin'], 25.0)

    def test_hidden_from_users_without_cost_access(self):
        self.api.force_authenticate(self.owner)
        self.api.patch(SETTINGS_URL, {'proposal_defaults': self.DEFAULTS}, format='json')
        self.api.force_authenticate(self.staff)
        self.assertNotIn('proposal_defaults', self.api.get(SETTINGS_URL).json())

    def test_staff_cannot_write(self):
        self.api.force_authenticate(self.staff_costs)
        self.assertEqual(self.api.patch(SETTINGS_URL, {'proposal_defaults': self.DEFAULTS}, format='json').status_code, 403)

    def test_validation(self):
        self.api.force_authenticate(self.owner)
        for bad in ({'margin': 150}, {'margin': -1}, {'prices': {'hinge_pc': -2}},
                    {'prices': {'Bad Key': 1}}, {'prices': []}, 'x'):
            res = self.api.patch(SETTINGS_URL, {'proposal_defaults': bad}, format='json')
            self.assertEqual(res.status_code, 400, bad)


class QuickOrderNumberingTests(Base):
    def test_reference_per_company_and_year(self):
        client_d = Client.objects.create(tenant=self.demadera, name='A')
        client_o = Client.objects.create(tenant=self.other, name='B')
        a = QuickOrder.objects.create(tenant=self.demadera, client=client_d, year=2026)
        b = QuickOrder.objects.create(tenant=self.demadera, client=client_d, year=2026)
        c = QuickOrder.objects.create(tenant=self.other, client=client_o, year=2026)
        d = QuickOrder.objects.create(tenant=self.demadera, client=client_d, year=2027)
        self.assertEqual([a.reference, b.reference, c.reference, d.reference],
                         ['QO-2026-0001', 'QO-2026-0002', 'QO-2026-0001', 'QO-2027-0001'])
        self.assertEqual(a.status, QuickOrder.Status.DRAFT)


class WorkOrderSourceTests(Base):
    def test_defaults_to_planner_and_fields_are_server_only(self):
        from manufacturing.serializers import WorkOrderSerializer
        wo = WorkOrder.objects.create(tenant=self.demadera, product_name='Kitchen')
        self.assertEqual((wo.source, wo.bom_pieces), ('', []))
        ser = WorkOrderSerializer(data={'product_name': 'K', 'source': 'quick_order', 'bom_pieces': [{'x': 1}]})
        self.assertTrue(ser.is_valid(), ser.errors)
        self.assertNotIn('source', ser.validated_data)
        self.assertNotIn('bom_pieces', ser.validated_data)
