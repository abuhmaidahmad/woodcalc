from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from .models import BillingAccount, BillingSettings, Invoice, Plan, money


class PricingError(Exception):
    pass


def get_plan(code, active_only=True):
    if not code:
        return None
    plans = Plan.objects.filter(code=code)
    if active_only:
        plans = plans.filter(is_active=True)
    return plans.first()


def discount_applies(account, on=None):
    discount = account.discount
    if discount is None or not discount.is_valid(on):
        return False
    if discount.applies_forever:
        return True
    return not account.company.invoices.filter(
        status__in=[Invoice.Status.PAID, Invoice.Status.PARTIALLY_PAID], discount_amount__gt=0,
    ).exists()


def _line(description, quantity, unit_price):
    unit_price = money(unit_price)
    return {"description": description, "quantity": quantity, "unit_price": unit_price,
            "total": money(unit_price * quantity)}


def quote(company, plan, currency=None):
    account = BillingAccount.for_company(company)
    billing_settings = BillingSettings.load()
    currency = currency or account.currency
    lines = []
    if account.custom_annual_price is not None:
        lines.append(_line(f"{plan.name_en} plan · annual subscription (agreed price)", 1, account.custom_annual_price))
    else:
        lines.append(_line(f"{plan.name_en} plan · annual subscription", 1, plan.annual_price(currency)))
        if account.extra_users:
            lines.append(_line("Extra users · annual", account.extra_users, plan.extra_user_price(currency)))
    subtotal = money(sum((line["total"] for line in lines), Decimal("0")))
    discount_amount = account.discount.amount_off(subtotal) if discount_applies(account) else money(0)
    if discount_amount:
        lines.append({"description": f"Discount · {account.discount.name}", "quantity": 1,
                      "unit_price": -discount_amount, "total": -discount_amount})
    taxable = subtotal - discount_amount
    tax_rate = billing_settings.tax_rate_percent
    tax_amount = money(taxable * tax_rate / 100)
    return {
        "plan": plan.code,
        "plan_name": plan.name_en,
        "currency": currency,
        "lines": lines,
        "subtotal": subtotal,
        "discount_amount": discount_amount,
        "tax_name": billing_settings.tax_name,
        "tax_rate_percent": tax_rate,
        "tax_amount": tax_amount,
        "total": money(taxable + tax_amount),
        "seat_limit": account.seat_limit(plan),
    }


def serialize_lines(lines):
    return [{**line, "unit_price": str(line["unit_price"]), "total": str(line["total"])} for line in lines]


def allocate_invoice_number():
    BillingSettings.load()
    with transaction.atomic():
        billing_settings = BillingSettings.objects.select_for_update().get(pk=1)
        number = billing_settings.next_invoice_number
        while Invoice.objects.filter(number=f"{billing_settings.invoice_prefix}{number}").exists():
            number += 1
        billing_settings.next_invoice_number = number + 1
        billing_settings.save(update_fields=["next_invoice_number", "updated_at"])
    return f"{billing_settings.invoice_prefix}{number}"


def create_invoice(company, plan, currency=None, notes="", due_in_days=0):
    q = quote(company, plan, currency)
    return Invoice.objects.create(
        company=company,
        number=allocate_invoice_number(),
        plan=plan.code,
        description=f"WoodCalc {plan.name_en} · annual subscription",
        lines=serialize_lines(q["lines"]),
        subtotal=q["subtotal"],
        discount_amount=q["discount_amount"],
        tax_name=q["tax_name"],
        tax_rate_percent=q["tax_rate_percent"],
        tax_amount=q["tax_amount"],
        amount=q["total"],
        currency=q["currency"],
        status=Invoice.Status.PENDING,
        due_date=timezone.localdate() + timedelta(days=due_in_days),
        notes=notes,
    )


def apply_plan(company, plan):
    account = BillingAccount.for_company(company)
    company.plan = plan.code
    company.max_users = account.seat_limit(plan)
    company.save(update_fields=["plan", "max_users"])
    return company
