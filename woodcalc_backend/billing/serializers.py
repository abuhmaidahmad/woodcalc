from rest_framework import serializers

from .models import BillingAccount, BillingSettings, Discount, Invoice, InvoicePayment, Plan


class PlanSerializer(serializers.ModelSerializer):
    companies_on_plan = serializers.SerializerMethodField()

    class Meta:
        model = Plan
        fields = [
            "id", "code", "name_en", "name_ar", "description_en", "description_ar",
            "annual_price_jod", "annual_price_usd", "included_users",
            "extra_user_price_jod", "extra_user_price_usd", "features",
            "is_public", "is_active", "sort_order", "companies_on_plan", "created_at", "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at", "companies_on_plan"]

    def get_companies_on_plan(self, obj):
        from tenants.models import Company
        return Company.objects.filter(plan=obj.code).count()

    def validate_features(self, value):
        if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
            raise serializers.ValidationError("Features must be a list of feature keys.")
        return value

    def validate_code(self, value):
        if self.instance is not None and value != self.instance.code:
            from tenants.models import Company
            if Company.objects.filter(plan=self.instance.code).exists():
                raise serializers.ValidationError("Companies are on this plan, so its code can't change.")
        return value


class PublicPlanSerializer(serializers.ModelSerializer):
    class Meta:
        model = Plan
        fields = [
            "code", "name_en", "name_ar", "description_en", "description_ar",
            "annual_price_jod", "annual_price_usd", "included_users",
            "extra_user_price_jod", "extra_user_price_usd", "features",
        ]


class DiscountSerializer(serializers.ModelSerializer):
    class Meta:
        model = Discount
        fields = ["id", "name", "kind", "value", "applies_forever", "valid_until", "is_active", "created_at"]
        read_only_fields = ["id", "created_at"]

    def validate(self, attrs):
        kind = attrs.get("kind", getattr(self.instance, "kind", Discount.Kind.PERCENT))
        value = attrs.get("value", getattr(self.instance, "value", None))
        if value is not None and value < 0:
            raise serializers.ValidationError({"value": "Must be zero or more."})
        if kind == Discount.Kind.PERCENT and value is not None and value > 100:
            raise serializers.ValidationError({"value": "A percent discount can't exceed 100."})
        return attrs


class BillingSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = BillingSettings
        fields = [
            "default_currency", "tax_name", "tax_rate_percent", "trial_days", "grace_days",
            "reminder_days_before", "invoice_prefix", "next_invoice_number", "invoice_footer_text", "updated_at",
        ]
        read_only_fields = ["updated_at"]

    def validate_reminder_days_before(self, value):
        if not isinstance(value, list) or not all(isinstance(v, int) and v >= 0 for v in value):
            raise serializers.ValidationError("Use a list of whole numbers of days, e.g. [30, 7].")
        return sorted(set(value), reverse=True)

    def validate_tax_rate_percent(self, value):
        if value < 0 or value > 100:
            raise serializers.ValidationError("Tax rate must be between 0 and 100.")
        return value


class InvoicePaymentSerializer(serializers.ModelSerializer):
    counts = serializers.BooleanField(read_only=True)

    class Meta:
        model = InvoicePayment
        fields = [
            "id", "invoice", "method", "amount", "received_date", "reference", "cheque_number",
            "cheque_bank", "cheque_due_date", "cheque_status", "notes", "counts", "created_at",
        ]
        read_only_fields = ["id", "invoice", "counts", "created_at"]

    def validate_amount(self, value):
        if value <= 0:
            raise serializers.ValidationError("Amount must be more than zero.")
        return value


class InvoiceSerializer(serializers.ModelSerializer):
    company_name = serializers.CharField(source="company.name", read_only=True)
    amount_paid = serializers.SerializerMethodField()
    balance_due = serializers.SerializerMethodField()
    payments = InvoicePaymentSerializer(many=True, read_only=True)

    class Meta:
        model = Invoice
        fields = [
            "id", "number", "company", "company_name", "plan", "description", "lines", "subtotal",
            "discount_amount", "tax_name", "tax_rate_percent", "tax_amount", "amount", "currency", "status",
            "due_date", "notes", "billing_period_start", "billing_period_end", "paid_at", "created_at",
            "amount_paid", "balance_due", "payments",
        ]
        read_only_fields = [f for f in fields if f not in ("due_date", "notes")]

    def get_amount_paid(self, obj):
        return str(obj.amount_paid())

    def get_balance_due(self, obj):
        return str(obj.balance_due())


class BillingAccountSerializer(serializers.ModelSerializer):
    discount_name = serializers.CharField(source="discount.name", read_only=True, default=None)

    class Meta:
        model = BillingAccount
        fields = ["currency", "extra_users", "discount", "discount_name", "custom_annual_price", "billing_email",
                  "notes", "updated_at"]
        read_only_fields = ["updated_at", "discount_name"]
