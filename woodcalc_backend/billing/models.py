from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal

from django.conf import settings
from django.db import models
from django.utils import timezone

from tenants.models import Company

TERM_DAYS = 365
CENT = Decimal("0.01")


def money(value):
    return Decimal(value or 0).quantize(CENT, rounding=ROUND_HALF_UP)


def default_reminder_days():
    return [30, 7]


class Currency(models.TextChoices):
    JOD = "JOD", "JOD"
    USD = "USD", "USD"


class BillingSettings(models.Model):
    default_currency = models.CharField(max_length=3, choices=Currency.choices, default=Currency.JOD)
    tax_name = models.CharField(max_length=50, default="Sales Tax")
    tax_rate_percent = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal("16.00"))
    trial_days = models.PositiveIntegerField(default=14)
    grace_days = models.PositiveIntegerField(default=14)
    reminder_days_before = models.JSONField(default=default_reminder_days, blank=True)
    invoice_prefix = models.CharField(max_length=20, default="WC-", blank=True)
    next_invoice_number = models.PositiveIntegerField(default=1001)
    invoice_footer_text = models.TextField(blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Billing settings"
        verbose_name_plural = "Billing settings"

    def save(self, *args, **kwargs):
        self.pk = 1
        super().save(*args, **kwargs)

    @classmethod
    def load(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj

    def __str__(self):
        return "Billing settings"


class Plan(models.Model):
    code = models.SlugField(max_length=20, unique=True)
    name_en = models.CharField(max_length=100)
    name_ar = models.CharField(max_length=100, blank=True)
    description_en = models.TextField(blank=True)
    description_ar = models.TextField(blank=True)
    annual_price_jod = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal("0.00"))
    annual_price_usd = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal("0.00"))
    included_users = models.PositiveIntegerField(default=1)
    extra_user_price_jod = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal("0.00"))
    extra_user_price_usd = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal("0.00"))
    features = models.JSONField(default=list, blank=True)
    is_public = models.BooleanField(default=True)
    is_active = models.BooleanField(default=True)
    sort_order = models.IntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["sort_order", "id"]

    def __str__(self):
        return f"{self.name_en} ({self.code})"

    def annual_price(self, currency):
        return self.annual_price_usd if currency == Currency.USD else self.annual_price_jod

    def extra_user_price(self, currency):
        return self.extra_user_price_usd if currency == Currency.USD else self.extra_user_price_jod


class Discount(models.Model):
    class Kind(models.TextChoices):
        PERCENT = "percent", "Percent"
        FIXED = "fixed", "Fixed amount"

    name = models.CharField(max_length=100)
    kind = models.CharField(max_length=10, choices=Kind.choices, default=Kind.PERCENT)
    value = models.DecimalField(max_digits=10, decimal_places=2)
    applies_forever = models.BooleanField(default=True)
    valid_until = models.DateField(null=True, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name

    def is_valid(self, on=None):
        on = on or timezone.localdate()
        return self.is_active and (self.valid_until is None or on <= self.valid_until)

    def amount_off(self, subtotal):
        subtotal = money(subtotal)
        if self.kind == self.Kind.PERCENT:
            return min(money(subtotal * self.value / 100), subtotal)
        return min(money(self.value), subtotal)


class BillingAccount(models.Model):
    company = models.OneToOneField(Company, on_delete=models.CASCADE, related_name="billing_account")
    currency = models.CharField(max_length=3, choices=Currency.choices, default=Currency.JOD)
    extra_users = models.PositiveIntegerField(default=0)
    discount = models.ForeignKey(Discount, on_delete=models.SET_NULL, null=True, blank=True, related_name="accounts")
    custom_annual_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    billing_email = models.EmailField(blank=True)
    notes = models.TextField(blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Billing · {self.company}"

    @classmethod
    def for_company(cls, company):
        account = cls.objects.filter(company=company).first()
        if account is None:
            account = cls.objects.create(company=company, currency=BillingSettings.load().default_currency)
        return account

    def seat_limit(self, plan):
        return plan.included_users + self.extra_users


class Invoice(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Unpaid"
        PARTIALLY_PAID = "partially_paid", "Partially paid"
        PAID = "paid", "Paid"
        FAILED = "failed", "Failed"
        VOID = "void", "Void"

    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="invoices")
    number = models.CharField(max_length=30, unique=True, null=True, blank=True)
    plan = models.CharField(max_length=20)
    description = models.CharField(max_length=255, blank=True)
    lines = models.JSONField(default=list, blank=True)
    subtotal = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal("0.00"))
    discount_amount = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal("0.00"))
    tax_name = models.CharField(max_length=50, blank=True)
    tax_rate_percent = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal("0.00"))
    tax_amount = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal("0.00"))
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=3, default="JOD")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    due_date = models.DateField(null=True, blank=True)
    notes = models.TextField(blank=True)
    paytabs_tran_ref = models.CharField(max_length=255, blank=True)
    billing_period_start = models.DateTimeField(null=True, blank=True)
    billing_period_end = models.DateTimeField(null=True, blank=True)
    paid_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.number or self.pk} · {self.company} · {self.amount} {self.currency} · {self.status}"

    def amount_paid(self):
        return money(sum((p.amount for p in self.payments.all() if p.counts), Decimal("0")))

    def balance_due(self):
        if self.status in (self.Status.VOID, self.Status.FAILED):
            return money(0)
        return max(money(self.amount) - self.amount_paid(), money(0))

    def refresh_status(self):
        if self.status in (self.Status.VOID, self.Status.FAILED):
            return self.status
        getattr(self, "_prefetched_objects_cache", {}).pop("payments", None)
        paid = self.amount_paid()
        if paid >= money(self.amount):
            new_status = self.Status.PAID
        elif paid > 0:
            new_status = self.Status.PARTIALLY_PAID
        else:
            new_status = self.Status.PENDING
        became_paid = new_status == self.Status.PAID and self.status != self.Status.PAID
        self.status = new_status
        if became_paid:
            self.paid_at = timezone.now()
            self._activate_subscription()
        elif new_status != self.Status.PAID:
            self.paid_at = None
        self.save()
        return self.status

    def _activate_subscription(self):
        company = self.company
        now = timezone.now()
        if self.billing_period_start is None:
            start = now
            if (company.status == Company.Status.ACTIVE and company.subscription_ends_at
                    and company.subscription_ends_at > now):
                start = company.subscription_ends_at
            self.billing_period_start = start
            self.billing_period_end = start + timedelta(days=TERM_DAYS)
        company.plan = self.plan
        company.status = Company.Status.ACTIVE
        company.subscription_ends_at = self.billing_period_end
        fields = ["plan", "status", "subscription_ends_at"]
        plan = Plan.objects.filter(code=self.plan).first()
        if plan is not None:
            company.max_users = BillingAccount.for_company(company).seat_limit(plan)
            fields.append("max_users")
        company.save(update_fields=fields)


class InvoicePayment(models.Model):
    class Method(models.TextChoices):
        CASH = "cash", "Cash"
        BANK_TRANSFER = "bank_transfer", "Bank transfer"
        CLIQ = "cliq", "CliQ"
        CHEQUE = "cheque", "Cheque"
        CARD = "card", "Card"

    class ChequeStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        CLEARED = "cleared", "Cleared"
        BOUNCED = "bounced", "Bounced"

    invoice = models.ForeignKey(Invoice, on_delete=models.CASCADE, related_name="payments")
    method = models.CharField(max_length=20, choices=Method.choices)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    received_date = models.DateField(default=timezone.localdate)
    reference = models.CharField(max_length=255, blank=True)
    cheque_number = models.CharField(max_length=50, blank=True)
    cheque_bank = models.CharField(max_length=100, blank=True)
    cheque_due_date = models.DateField(null=True, blank=True)
    cheque_status = models.CharField(max_length=10, choices=ChequeStatus.choices, blank=True)
    notes = models.TextField(blank=True)
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
                                    related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["received_date", "id"]

    def __str__(self):
        return f"{self.invoice} · {self.method} {self.amount}"

    @property
    def counts(self):
        if self.method == self.Method.CHEQUE:
            return self.cheque_status == self.ChequeStatus.CLEARED
        return True

    def save(self, *args, **kwargs):
        if self.method == self.Method.CHEQUE and not self.cheque_status:
            self.cheque_status = self.ChequeStatus.PENDING
        if self.method != self.Method.CHEQUE:
            self.cheque_status = ""
        super().save(*args, **kwargs)


class PaymentMethod(models.Model):
    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="payment_methods")
    encrypted_token = models.BinaryField()
    card_last4 = models.CharField(max_length=4, blank=True)
    card_brand = models.CharField(max_length=30, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.company} · {self.card_brand} ···{self.card_last4}"
