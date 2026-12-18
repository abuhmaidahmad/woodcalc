from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from billing.models import BillingSettings
from crm.models import Client
from tenants.models import Company, CompanyMembership

User = get_user_model()

COMPANY_ACCESS_CODES = ("company_inactive", "no_company")


def make_user(email):
    return User.objects.create_user(username=email, email=email, password="pass12345", user_type="manufacturer")


def make_member(company, email, role=CompanyMembership.Role.OWNER):
    user = make_user(email)
    CompanyMembership.objects.create(company=company, user=user, role=role)
    return user


class GoodStandingTests(TestCase):
    def setUp(self):
        settings = BillingSettings.load()
        settings.grace_days = 14
        settings.save()

    def company(self, **kwargs):
        return Company.objects.create(name="C", slug=f"c-{Company.objects.count()}", **kwargs)

    def test_active_and_live_trial_are_in_good_standing(self):
        self.assertTrue(self.company(status=Company.Status.ACTIVE).is_in_good_standing)
        trial = self.company(status=Company.Status.TRIALING, trial_ends_at=timezone.now() + timedelta(days=2))
        self.assertTrue(trial.is_in_good_standing)

    def test_expired_trial_suspended_and_canceled_are_blocked(self):
        trial = self.company(status=Company.Status.TRIALING, trial_ends_at=timezone.now() - timedelta(minutes=1))
        self.assertFalse(trial.is_in_good_standing)
        self.assertFalse(self.company(status=Company.Status.SUSPENDED).is_in_good_standing)
        self.assertFalse(self.company(status=Company.Status.CANCELED).is_in_good_standing)

    def test_past_due_keeps_access_during_grace(self):
        company = self.company(status=Company.Status.PAST_DUE,
                               subscription_ends_at=timezone.now() - timedelta(days=13))
        self.assertTrue(company.is_in_good_standing)
        self.assertEqual(company.grace_ends_at, company.subscription_ends_at + timedelta(days=14))

    def test_past_due_blocked_after_grace(self):
        company = self.company(status=Company.Status.PAST_DUE,
                               subscription_ends_at=timezone.now() - timedelta(days=15))
        self.assertFalse(company.is_in_good_standing)

    def test_grace_days_come_from_billing_settings(self):
        company = self.company(status=Company.Status.PAST_DUE,
                               subscription_ends_at=timezone.now() - timedelta(days=3))
        self.assertTrue(company.is_in_good_standing)
        settings = BillingSettings.load()
        settings.grace_days = 0
        settings.save()
        self.assertFalse(company.is_in_good_standing)
        settings.grace_days = 30
        settings.save()
        self.assertTrue(company.is_in_good_standing)

    def test_past_due_without_subscription_end_has_no_grace(self):
        company = self.company(status=Company.Status.PAST_DUE)
        self.assertIsNone(company.grace_ends_at)
        self.assertFalse(company.is_in_good_standing)

    def test_grace_ends_at_only_for_past_due(self):
        company = self.company(status=Company.Status.ACTIVE, subscription_ends_at=timezone.now())
        self.assertIsNone(company.grace_ends_at)


class HasActiveCompanyResponseTests(TestCase):
    def setUp(self):
        self.api = APIClient()

    def test_inactive_company_403_body(self):
        ended = timezone.now() - timedelta(days=30)
        company = Company.objects.create(name="Late", slug="late", status=Company.Status.PAST_DUE,
                                         subscription_ends_at=ended)
        self.api.force_authenticate(make_member(company, "late@x.com"))
        res = self.api.get("/api/crm/clients/")
        self.assertEqual(res.status_code, 403)
        body = res.json()
        self.assertEqual(body["detail"], "No active company subscription.")
        self.assertEqual(body["code"], "company_inactive")
        self.assertEqual(set(body["company"]), {"status", "trial_ends_at", "subscription_ends_at", "grace_ends_at"})
        self.assertEqual(body["company"]["status"], "past_due")
        self.assertIsNone(body["company"]["trial_ends_at"])
        self.assertIsNotNone(body["company"]["subscription_ends_at"])
        self.assertIsNotNone(body["company"]["grace_ends_at"])

    def test_expired_trial_403_body(self):
        company = Company.objects.create(name="T", slug="t", status=Company.Status.TRIALING,
                                         trial_ends_at=timezone.now() - timedelta(days=1))
        self.api.force_authenticate(make_member(company, "t@x.com"))
        body = self.api.get("/api/crm/clients/").json()
        self.assertEqual(body["code"], "company_inactive")
        self.assertEqual(body["company"]["status"], "trialing")
        self.assertIsNotNone(body["company"]["trial_ends_at"])
        self.assertIsNone(body["company"]["grace_ends_at"])

    def test_no_membership_403_body(self):
        self.api.force_authenticate(make_user("nobody@x.com"))
        res = self.api.get("/api/crm/clients/")
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.json(), {"detail": "No active company subscription.", "code": "no_company"})

    def test_past_due_in_grace_can_use_the_app(self):
        company = Company.objects.create(name="G", slug="g", status=Company.Status.PAST_DUE,
                                         subscription_ends_at=timezone.now() - timedelta(days=1))
        self.api.force_authenticate(make_member(company, "g@x.com"))
        self.assertEqual(self.api.get("/api/crm/clients/").status_code, 200)

    def test_anonymous_is_401_not_a_company_lockout(self):
        res = self.api.get("/api/crm/clients/")
        self.assertEqual(res.status_code, 401)
        self.assertNotIn("code", res.json() if res.content else {})


class RoleDenialsHaveNoCompanyCodeTests(TestCase):
    """Role checks inside an active company must not look like a company lockout."""

    def setUp(self):
        self.company = Company.objects.create(name="A", slug="a", status=Company.Status.ACTIVE)
        self.staff = make_member(self.company, "staff@x.com", CompanyMembership.Role.STAFF)
        self.api = APIClient()
        self.api.force_authenticate(self.staff)

    def assert_plain_403(self, res):
        self.assertEqual(res.status_code, 403)
        body = res.json()
        self.assertNotIn(body.get("code"), COMPANY_ACCESS_CODES)
        self.assertNotIn("company", body)

    def test_require_role_403_has_no_code(self):
        client = Client.objects.create(tenant=self.company, name="C")
        res = self.api.delete(f"/api/crm/clients/{client.id}/")
        self.assert_plain_403(res)
        self.assertEqual(res.json(), {"detail": "Only owner or admin can do this."})

    def test_delivery_method_403_has_no_code(self):
        res = self.api.patch("/api/tenants/settings/", {"delivery_method": "in_house"}, format="json")
        self.assert_plain_403(res)


class MePayloadTests(TestCase):
    def test_me_includes_grace_ends_at(self):
        company = Company.objects.create(name="G", slug="g", status=Company.Status.PAST_DUE,
                                         subscription_ends_at=timezone.now() - timedelta(days=1))
        api = APIClient()
        api.force_authenticate(make_member(company, "g@x.com"))
        data = api.get("/api/auth/me/").json()["company"]
        self.assertEqual(data["status"], "past_due")
        self.assertIsNotNone(data["subscription_ends_at"])
        self.assertIsNotNone(data["grace_ends_at"])

    def test_admin_company_serializer_includes_grace_ends_at(self):
        from platform_admin.serializers import AdminCompanySerializer
        company = Company.objects.create(name="G", slug="g", status=Company.Status.PAST_DUE,
                                         subscription_ends_at=timezone.now())
        self.assertIsNotNone(AdminCompanySerializer(company).data["grace_ends_at"])
