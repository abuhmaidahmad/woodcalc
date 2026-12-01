from django.contrib import admin

from .models import BillingAccount, BillingSettings, Discount, Invoice, InvoicePayment, PaymentMethod, Plan


@admin.register(Plan)
class PlanAdmin(admin.ModelAdmin):
    list_display = ("code", "name_en", "annual_price_jod", "annual_price_usd", "included_users", "is_public", "is_active", "sort_order")
    list_editable = ("annual_price_jod", "annual_price_usd", "included_users", "is_public", "is_active", "sort_order")


@admin.register(Discount)
class DiscountAdmin(admin.ModelAdmin):
    list_display = ("name", "kind", "value", "applies_forever", "valid_until", "is_active")


@admin.register(BillingSettings)
class BillingSettingsAdmin(admin.ModelAdmin):
    list_display = ("__str__", "tax_rate_percent", "trial_days", "grace_days", "default_currency")


@admin.register(BillingAccount)
class BillingAccountAdmin(admin.ModelAdmin):
    list_display = ("company", "currency", "extra_users", "discount", "custom_annual_price")


class InvoicePaymentInline(admin.TabularInline):
    model = InvoicePayment
    extra = 0


@admin.register(Invoice)
class InvoiceAdmin(admin.ModelAdmin):
    list_display = ("number", "company", "plan", "amount", "currency", "status", "due_date", "created_at")
    list_filter = ("status", "currency", "plan")
    inlines = [InvoicePaymentInline]


@admin.register(PaymentMethod)
class PaymentMethodAdmin(admin.ModelAdmin):
    list_display = ("company", "card_brand", "card_last4", "is_active", "created_at")
