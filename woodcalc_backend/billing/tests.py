from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from tenants.models import Company, CompanyMembership

from .models import BillingAccount, BillingSettings, Discount, Invoice, InvoicePayment, Plan
from .pricing import apply_plan, create_invoice, quote

User = get_user_model()


def make_company(slug, status=Company.Status.TRIALING):
    return Company.objects.create(name=slug.upper(), slug=slug, status=status)


def make_plan(code="t-basic", jod="100.00", usd="150.00", users=2, extra_jod="10.00", **kwargs):
    return Plan.objects.create(code=code, name_en=code.title(), annual_price_jod=Decimal(jod),
                               annual_price_usd=Decimal(usd), included_users=users,
                               extra_user_price_jod=Decimal(extra_jod), extra_user_price_usd=Decimal("15.00"), **kwargs)


def make_user(email, staff=False):
    return User.objects.create_user(username=email, email=email, password="pass12345",
                                    user_type="manufacturer", is_staff=staff)


def api_as(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


def pay(invoice, amount, method=InvoicePayment.Method.CASH, **kwargs):
    InvoicePayment.objects.create(invoice=invoice, method=method, amount=Decimal(amount), **kwargs)
    invoice.refresh_status()
    invoice.refresh_from_db()
    return invoice


class SeedTests(TestCase):
    def test_seed_plans_and_settings_exist(self):
        self.assertTrue(Plan.objects.filter(code__in=["starter", "pro", "enterprise"]).count() == 3)
        self.assertEqual(BillingSettings.load().tax_rate_percent, Decimal("16.00"))


class QuoteTests(TestCase):
    def setUp(self):
        settings = BillingSettings.load()
        settings.tax_rate_percent = Decimal("16.00")
        settings.save()
        self.company = make_company("acme")
        self.plan = make_plan()

    def test_plan_price_plus_tax(self):
        q = quote(self.company, self.plan)
        self.assertEqual(q["subtotal"], Decimal("100.00"))
        self.assertEqual(q["tax_amount"], Decimal("16.00"))
        self.assertEqual(q["total"], Decimal("116.00"))

    def test_usd_and_extra_users(self):
        account = BillingAccount.for_company(self.company)
        account.currency = "USD"
        account.extra_users = 2
        account.save()
        q = quote(self.company, self.plan)
        self.assertEqual(q["currency"], "USD")
        self.assertEqual(q["subtotal"], Decimal("180.00"))
        self.assertEqual(q["seat_limit"], 4)

    def test_custom_price_replaces_calculation(self):
        account = BillingAccount.for_company(self.company)
        account.custom_annual_price = Decimal("80.00")
        account.extra_users = 5
        account.save()
        self.assertEqual(quote(self.company, self.plan)["subtotal"], Decimal("80.00"))

    def test_percent_discount_forever(self):
        account = BillingAccount.for_company(self.company)
        account.discount = Discount.objects.create(name="Founding", kind="percent", value=Decimal("40"))
        account.save()
        q = quote(self.company, self.plan)
        self.assertEqual(q["discount_amount"], Decimal("40.00"))
        self.assertEqual(q["total"], Decimal("69.60"))
        pay(create_invoice(self.company, self.plan), "69.60")
        self.assertEqual(quote(self.company, self.plan)["discount_amount"], Decimal("40.00"))

    def test_one_time_discount_only_first_paid_invoice(self):
        account = BillingAccount.for_company(self.company)
        account.discount = Discount.objects.create(name="Launch", kind="fixed", value=Decimal("25"),
                                                   applies_forever=False)
        account.save()
        first = create_invoice(self.company, self.plan)
        self.assertEqual(first.discount_amount, Decimal("25.00"))
        pay(first, first.amount)
        self.assertEqual(quote(self.company, self.plan)["discount_amount"], Decimal("0.00"))

    def test_expired_discount_ignored(self):
        account = BillingAccount.for_company(self.company)
        account.discount = Discount.objects.create(name="Old", kind="percent", value=Decimal("10"),
                                                   valid_until=timezone.localdate() - timedelta(days=1))
        account.save()
        self.assertEqual(quote(self.company, self.plan)["discount_amount"], Decimal("0.00"))


class InvoiceTests(TestCase):
    def setUp(self):
        self.company = make_company("beta")
        self.plan = make_plan(users=3)

    def test_numbering_uses_prefix_and_increments(self):
        settings = BillingSettings.load()
        settings.invoice_prefix = "AB-"
        settings.next_invoice_number = 500
        settings.save()
        first = create_invoice(self.company, self.plan)
        second = create_invoice(self.company, self.plan)
        self.assertEqual(first.number, "AB-500")
        self.assertEqual(second.number, "AB-501")

    def test_numbering_skips_numbers_already_used(self):
        settings = BillingSettings.load()
        settings.invoice_prefix = "CD-"
        settings.next_invoice_number = 10
        settings.save()
        create_invoice(self.company, self.plan)
        settings.next_invoice_number = 10
        settings.save()
        self.assertEqual(create_invoice(self.company, self.plan).number, "CD-11")

    def test_plan_price_change_keeps_old_invoice(self):
        invoice = create_invoice(self.company, self.plan)
        old_amount = invoice.amount
        self.plan.annual_price_jod = Decimal("999.00")
        self.plan.save()
        invoice.refresh_from_db()
        self.assertEqual(invoice.amount, old_amount)
        self.assertNotEqual(create_invoice(self.company, self.plan).amount, old_amount)

    def test_tax_change_only_new_invoices(self):
        settings = BillingSettings.load()
        settings.tax_rate_percent = Decimal("16.00")
        settings.save()
        old = create_invoice(self.company, self.plan)
        settings.tax_rate_percent = Decimal("0.00")
        settings.save()
        new = create_invoice(self.company, self.plan)
        old.refresh_from_db()
        self.assertEqual(old.tax_rate_percent, Decimal("16.00"))
        self.assertEqual(new.tax_amount, Decimal("0.00"))

    def test_full_payment_activates_company(self):
        invoice = create_invoice(self.company, self.plan)
        pay(invoice, invoice.amount)
        self.company.refresh_from_db()
        self.assertEqual(invoice.status, Invoice.Status.PAID)
        self.assertEqual(self.company.status, Company.Status.ACTIVE)
        self.assertEqual(self.company.plan, self.plan.code)
        self.assertEqual(self.company.max_users, 3)
        self.assertIsNotNone(self.company.subscription_ends_at)

    def test_partial_payment(self):
        invoice = create_invoice(self.company, self.plan)
        pay(invoice, "10.00")
        self.assertEqual(invoice.status, Invoice.Status.PARTIALLY_PAID)
        self.company.refresh_from_db()
        self.assertEqual(self.company.status, Company.Status.TRIALING)

    def test_cheque_counts_only_when_cleared_and_bounce_reopens(self):
        invoice = create_invoice(self.company, self.plan)
        pay(invoice, invoice.amount, method=InvoicePayment.Method.CHEQUE, cheque_number="123")
        self.assertEqual(invoice.status, Invoice.Status.PENDING)
        cheque = invoice.payments.get()
        self.assertEqual(cheque.cheque_status, InvoicePayment.ChequeStatus.PENDING)
        cheque.cheque_status = InvoicePayment.ChequeStatus.CLEARED
        cheque.save()
        invoice.refresh_status()
        self.assertEqual(invoice.status, Invoice.Status.PAID)
        cheque.cheque_status = InvoicePayment.ChequeStatus.BOUNCED
        cheque.save()
        invoice.refresh_status()
        self.assertEqual(invoice.status, Invoice.Status.PENDING)
        self.assertEqual(invoice.balance_due(), invoice.amount)

    def test_early_renewal_extends_from_current_end(self):
        current_end = timezone.now() + timedelta(days=20)
        self.company.status = Company.Status.ACTIVE
        self.company.subscription_ends_at = current_end
        self.company.save()
        invoice = create_invoice(self.company, self.plan)
        pay(invoice, invoice.amount)
        self.company.refresh_from_db()
        self.assertEqual(invoice.billing_period_start, current_end)
        self.assertEqual(self.company.subscription_ends_at, current_end + timedelta(days=365))

    def test_apply_plan_sets_seat_limit(self):
        account = BillingAccount.for_company(self.company)
        account.extra_users = 4
        account.save()
        apply_plan(self.company, self.plan)
        self.assertEqual(self.company.max_users, 7)


class TrialTests(TestCase):
    def test_start_trial_uses_settings(self):
        settings = BillingSettings.load()
        settings.trial_days = 21
        settings.save()
        company = make_company("gamma")
        company.start_trial()
        delta = company.trial_ends_at - timezone.now()
        self.assertEqual(round(delta.total_seconds() / 86400), 21)


class PublicApiTests(TestCase):
    def test_public_plans_lists_only_public_active(self):
        make_plan(code="t-shown")
        make_plan(code="t-hidden", is_public=False)
        make_plan(code="t-off", is_active=False)
        response = APIClient().get("/api/billing/plans/")
        self.assertEqual(response.status_code, 200)
        codes = [p["code"] for p in response.json()["plans"]]
        self.assertIn("t-shown", codes)
        self.assertNotIn("t-hidden", codes)
        self.assertNotIn("t-off", codes)

    def test_price_edit_shows_on_public_list(self):
        plan = make_plan(code="t-live")
        plan.annual_price_jod = Decimal("123.00")
        plan.save()
        response = APIClient().get("/api/billing/plans/")
        price = next(p for p in response.json()["plans"] if p["code"] == "t-live")["annual_price_jod"]
        self.assertEqual(Decimal(price), Decimal("123.00"))

    def test_my_billing_owner_only(self):
        company = make_company("delta")
        owner = make_user("owner@delta.test")
        staff = make_user("staff@delta.test")
        CompanyMembership.objects.create(company=company, user=owner, role=CompanyMembership.Role.OWNER)
        CompanyMembership.objects.create(company=company, user=staff, role=CompanyMembership.Role.STAFF)
        self.assertEqual(api_as(owner).get("/api/billing/me/").status_code, 200)
        self.assertEqual(api_as(staff).get("/api/billing/me/").status_code, 403)


class PlatformAdminApiTests(TestCase):
    def setUp(self):
        self.admin = api_as(make_user("ahmad@woodcalc.test", staff=True))
        self.company = make_company("omega")
        self.plan = make_plan(code="t-admin", users=2)

    def test_non_staff_forbidden(self):
        user = make_user("nobody@woodcalc.test")
        for url in ["/api/platform-admin/plans/", "/api/platform-admin/discounts/",
                    "/api/platform-admin/billing-settings/", "/api/platform-admin/invoices/"]:
            self.assertEqual(api_as(user).get(url).status_code, 403, url)

    def test_edit_plan_price(self):
        response = self.admin.patch(f"/api/platform-admin/plans/{self.plan.pk}/", {"annual_price_jod": "420.00"},
                                    format="json")
        self.assertEqual(response.status_code, 200)
        self.plan.refresh_from_db()
        self.assertEqual(self.plan.annual_price_jod, Decimal("420.00"))

    def test_cannot_delete_plan_in_use(self):
        self.company.plan = self.plan.code
        self.company.save()
        response = self.admin.delete(f"/api/platform-admin/plans/{self.plan.pk}/")
        self.assertEqual(response.status_code, 400)

    def test_edit_settings(self):
        response = self.admin.patch("/api/platform-admin/billing-settings/",
                                    {"tax_rate_percent": "8.00", "trial_days": 30, "reminder_days_before": [7, 30]},
                                    format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["reminder_days_before"], [30, 7])
        self.assertEqual(BillingSettings.load().trial_days, 30)

    def test_company_billing_patch_issue_and_pay_cheque(self):
        response = self.admin.patch(f"/api/platform-admin/companies/{self.company.pk}/billing/",
                                    {"plan": self.plan.code, "extra_users": 1, "custom_annual_price": "50.00"},
                                    format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["company"]["max_users"], 3)
        self.assertEqual(Decimal(response.json()["quote"]["subtotal"]), Decimal("50.00"))

        response = self.admin.post(f"/api/platform-admin/companies/{self.company.pk}/issue_invoice/", {}, format="json")
        self.assertEqual(response.status_code, 201)
        invoice_id = response.json()["id"]
        total = response.json()["amount"]

        response = self.admin.post(f"/api/platform-admin/invoices/{invoice_id}/record_payment/",
                                   {"method": "cheque", "amount": total, "cheque_number": "77"}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "pending")
        payment_id = response.json()["payments"][0]["id"]

        response = self.admin.patch(f"/api/platform-admin/invoice-payments/{payment_id}/",
                                    {"cheque_status": "cleared"}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "paid")
        self.company.refresh_from_db()
        self.assertEqual(self.company.status, Company.Status.ACTIVE)

    def test_unknown_plan_rejected(self):
        response = self.admin.patch(f"/api/platform-admin/companies/{self.company.pk}/billing/",
                                    {"plan": "nope"}, format="json")
        self.assertEqual(response.status_code, 400)

    def test_void_unpaid_invoice(self):
        invoice = create_invoice(self.company, self.plan)
        response = self.admin.post(f"/api/platform-admin/invoices/{invoice.pk}/void/")
        self.assertEqual(response.json()["status"], "void")

    def test_extend_trial_uses_settings_days(self):
        settings = BillingSettings.load()
        settings.trial_days = 10
        settings.save()
        response = self.admin.post(f"/api/platform-admin/companies/{self.company.pk}/extend_trial/")
        self.assertEqual(response.status_code, 200)
        self.company.refresh_from_db()
        self.assertEqual(round((self.company.trial_ends_at - timezone.now()).total_seconds() / 86400), 10)
