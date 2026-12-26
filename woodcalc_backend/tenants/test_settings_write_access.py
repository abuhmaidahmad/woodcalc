from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from tenants.models import Company, CompanyMembership, CompanySettings

User = get_user_model()
URL = '/api/tenants/settings/'
Role = CompanyMembership.Role


def make_member(company, email, role):
    user = User.objects.create_user(username=email, email=email, password='pass12345',
                                    user_type='manufacturer')
    CompanyMembership.objects.create(company=company, user=user, role=role)
    return user


class SettingsWriteAccessTests(TestCase):
    """Only the owner or an admin may change any company setting; everyone in the
    company can still read them (the planner needs heights, pricing, materials)."""

    def setUp(self):
        self.company = Company.objects.create(name='C', slug='c', status=Company.Status.ACTIVE)
        self.users = {role: make_member(self.company, f'{role}@x.com', role)
                      for role in (Role.OWNER, Role.ADMIN, Role.STAFF)}
        self.api = APIClient()

    def as_(self, role):
        self.api.force_authenticate(self.users[role])

    def test_staff_cannot_write_any_key(self):
        self.as_(Role.STAFF)
        for patch in ({'production_pricing': {'waste_pct': 50}}, {'back_construction': 'groove'},
                      {'cnc_trim_allowance_mm': 2}, {'anything_at_all': True}, {'features': {'quick_order': True}}):
            res = self.api.patch(URL, patch, format='json')
            self.assertEqual(res.status_code, 403, patch)
        settings, _ = CompanySettings.objects.get_or_create(company=self.company)
        self.assertEqual(settings.flags, {})

    def test_staff_can_still_read(self):
        self.as_(Role.STAFF)
        self.assertEqual(self.api.get(URL).status_code, 200)

    def test_owner_and_admin_can_write(self):
        for role, pct in ((Role.OWNER, 10), (Role.ADMIN, 12)):
            self.as_(role)
            res = self.api.patch(URL, {'back_construction': 'groove'}, format='json')
            self.assertEqual(res.status_code, 200, role)
        self.assertEqual(CompanySettings.objects.get(company=self.company).flags['back_construction'], 'groove')
