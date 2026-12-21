import uuid
from django.conf import settings
from django.db import models
from django.utils import timezone
from datetime import timedelta


class Company(models.Model):
    class Plan(models.TextChoices):
        TRIAL = "trial", "Trial"
        STARTER = "starter", "Starter"
        PRO = "pro", "Pro"
        ENTERPRISE = "enterprise", "Enterprise"

    class Status(models.TextChoices):
        TRIALING = "trialing", "Trialing"
        ACTIVE = "active", "Active"
        PAST_DUE = "past_due", "Past due"
        CANCELED = "canceled", "Canceled"
        SUSPENDED = "suspended", "Suspended"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=255)
    slug = models.SlugField(max_length=255, unique=True)
    plan = models.CharField(max_length=20, default=Plan.TRIAL)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.TRIALING)
    trial_ends_at = models.DateTimeField(null=True, blank=True)
    subscription_ends_at = models.DateTimeField(null=True, blank=True)
    max_users = models.PositiveIntegerField(default=5)
    logo = models.ImageField(upload_to='company_logos/', blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return self.name

    def start_trial(self, days=None):
        if days is None:
            from billing.models import BillingSettings
            days = BillingSettings.load().trial_days
        self.status = self.Status.TRIALING
        self.trial_ends_at = timezone.now() + timedelta(days=days)
        self.save(update_fields=["status", "trial_ends_at"])

    @property
    def grace_ends_at(self):
        """When a past_due company loses access: subscription_ends_at plus the
        platform's BillingSettings.grace_days. None for any other status, or when
        there is no subscription end date to count from."""
        if self.status != self.Status.PAST_DUE or self.subscription_ends_at is None:
            return None
        from billing.models import BillingSettings
        return self.subscription_ends_at + timedelta(days=BillingSettings.load().grace_days)

    @property
    def is_in_good_standing(self):
        if self.status == self.Status.ACTIVE:
            return True
        if self.status == self.Status.TRIALING:
            return self.trial_ends_at is None or timezone.now() <= self.trial_ends_at
        if self.status == self.Status.PAST_DUE:
            grace_ends_at = self.grace_ends_at
            return grace_ends_at is not None and timezone.now() <= grace_ends_at
        return False

    def status_payload(self):
        """The subscription fields the frontend banner needs to explain a lockout."""
        return {
            "status": self.status,
            "trial_ends_at": self.trial_ends_at,
            "subscription_ends_at": self.subscription_ends_at,
            "grace_ends_at": self.grace_ends_at,
        }


class CompanyMembership(models.Model):
    class Role(models.TextChoices):
        OWNER = "owner", "Owner"
        ADMIN = "admin", "Admin"
        STAFF = "staff", "Staff"
        AUDITOR = "auditor", "Auditor"
        FIELD_MANAGER = "field_manager", "Installation Manager"
        INSTALLER = "installer", "Installer"
        DRIVER = "driver", "Driver"

    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="memberships")
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="company_membership")
    role = models.CharField(max_length=20, choices=Role.choices, default=Role.STAFF)
    permissions = models.JSONField(default=list, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("company", "user")

    def __str__(self):
        return f"{self.user} @ {self.company} ({self.role})"


FIELD_ROLES = (
    CompanyMembership.Role.FIELD_MANAGER,
    CompanyMembership.Role.INSTALLER,
    CompanyMembership.Role.DRIVER,
)
FIELD_WORKER_ROLES = (CompanyMembership.Role.INSTALLER, CompanyMembership.Role.DRIVER)


class CompanySettings(models.Model):
    class DeliveryMethod(models.TextChoices):
        IN_HOUSE = "in_house", "In-house delivery"
        THIRD_PARTY_LINK = "third_party_link", "Third-party link"
        INSTALLER = "installer", "Installer delivers"

    company = models.OneToOneField(Company, on_delete=models.CASCADE, related_name="settings")
    flags = models.JSONField(default=dict, blank=True)
    # Paid/optional modules switched on per company by WoodCalc platform staff
    # only (Django admin, platform Companies page), e.g. {"quick_order": true}.
    # Kept apart from `flags`, which company owners/admins write through the
    # settings endpoint.
    features = models.JSONField(default=dict, blank=True)
    delivery_method = models.CharField(
        max_length=20, choices=DeliveryMethod.choices, default=DeliveryMethod.THIRD_PARTY_LINK
    )
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Settings for {self.company}"


KNOWN_FEATURES = ("quick_order",)


def feature_enabled(company, key):
    """True when platform staff switched `key` on for this company. Missing
    settings or a missing key mean off."""
    if company is None:
        return False
    settings = CompanySettings.objects.filter(company=company).only("features").first()
    return bool(settings and (settings.features or {}).get(key) is True)


def enabled_features(company):
    if company is None:
        return []
    settings = CompanySettings.objects.filter(company=company).only("features").first()
    features = (settings.features if settings else None) or {}
    return [k for k in KNOWN_FEATURES if features.get(k) is True]


class SlidingDoorSettings(models.Model):
    company = models.OneToOneField(Company, on_delete=models.CASCADE, related_name="sliding_door_settings")
    max_door_width_mm = models.DecimalField(max_digits=7, decimal_places=1, default=1000)
    max_door_height_mm = models.DecimalField(max_digits=7, decimal_places=1, default=2750)
    standard_door_price = models.DecimalField(max_digits=10, decimal_places=2, default=60)
    wide_door_price = models.DecimalField(max_digits=10, decimal_places=2, default=70)
    framed_door_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    framed_wide_door_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    split_door_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    split_wide_door_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    mirror_door_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    mirror_wide_door_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    mirror_price_m2 = models.DecimalField(max_digits=10, decimal_places=2, default=15)
    channel_width_mm = models.DecimalField(max_digits=6, decimal_places=1, default=80)
    cover_panel_thickness_mm = models.DecimalField(max_digits=6, decimal_places=1, default=18)
    cover_panel_height_mm = models.DecimalField(max_digits=6, decimal_places=1, default=100)
    partition_tolerance_mm = models.DecimalField(max_digits=6, decimal_places=1, default=1)
    door_overlap_mm = models.DecimalField(max_digits=6, decimal_places=1, default=45)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Sliding door settings for {self.company}"

