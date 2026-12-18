from django.core.management.base import BaseCommand
from django.utils import timezone

from billing.models import Invoice, PaymentMethod
from billing.paytabs_client import PayTabsError, charge_token
from billing.pricing import create_invoice, get_plan
from billing.views import record_card_payment
from tenants.models import Company


class Command(BaseCommand):
    help = "Charges the annual renewal for every active company whose subscription is due and has a saved card. Run daily via Railway Cron."

    def handle(self, *args, **options):
        due_companies = Company.objects.filter(
            status=Company.Status.ACTIVE,
            subscription_ends_at__lte=timezone.now(),
        )
        for company in due_companies:
            payment_method = PaymentMethod.objects.filter(company=company, is_active=True).first()
            if payment_method is None:
                # past_due keeps access until subscription_ends_at + BillingSettings.grace_days
                # (Company.is_in_good_standing), so cash and bank-transfer customers have time to pay.
                self.stdout.write(self.style.WARNING(f"{company}: no saved card, marking past_due (grace period starts)"))
                company.status = Company.Status.PAST_DUE
                company.save(update_fields=["status"])
                continue

            plan = get_plan(company.plan, active_only=False)
            if plan is None:
                self.stdout.write(self.style.ERROR(f"{company}: plan '{company.plan}' not found, skipping"))
                continue

            invoice = create_invoice(company, plan)
            try:
                data = charge_token(payment_method, invoice)
            except (PayTabsError, ValueError) as e:
                self._fail(company, invoice, f"renewal charge failed — {e}")
                continue

            if data.get("payment_result", {}).get("response_status") != "A":
                invoice.paytabs_tran_ref = data.get("tran_ref", "")
                self._fail(company, invoice, "renewal declined")
                continue

            record_card_payment(invoice, data, data.get("tran_ref", ""))
            company.refresh_from_db()
            self.stdout.write(self.style.SUCCESS(f"{company}: renewed through {company.subscription_ends_at.date()}"))

    def _fail(self, company, invoice, message):
        self.stdout.write(self.style.ERROR(f"{company}: {message}"))
        invoice.status = Invoice.Status.FAILED
        invoice.save(update_fields=["status", "paytabs_tran_ref"])
        company.status = Company.Status.PAST_DUE
        company.save(update_fields=["status"])
