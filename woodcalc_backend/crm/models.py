from django.conf import settings
from django.db import models
from tenants.models import Company


class Client(models.Model):
    tenant = models.ForeignKey(Company, on_delete=models.CASCADE, related_name='clients')
    name = models.CharField(max_length=200)
    company = models.CharField(max_length=200, blank=True)
    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=50, blank=True)
    address = models.CharField(max_length=300, blank=True)
    active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    # Archived clients are finished or inactive real customers: hidden from the
    # active list and pickers, but their projects, payments and history stay.
    # See docs/customer-archive-delete-spec.md.
    is_archived = models.BooleanField(default=False, db_index=True)
    archived_at = models.DateTimeField(null=True, blank=True)
    archived_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True,
                                    on_delete=models.SET_NULL, related_name='+')

    def __str__(self):
        return self.name


class Lead(models.Model):
    STATUS_CHOICES = [
        ('NEW', 'New'), ('CONTACTED', 'Contacted'), ('QUALIFIED', 'Qualified'),
        ('LOST', 'Lost'), ('WON', 'Won'),
    ]
    tenant = models.ForeignKey(Company, on_delete=models.CASCADE, related_name='leads')
    name = models.CharField(max_length=200)
    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=50, blank=True)
    source = models.CharField(max_length=100, blank=True)
    status = models.CharField(max_length=15, choices=STATUS_CHOICES, default='NEW')
    notes = models.TextField(blank=True)
    design_snapshot = models.JSONField(default=dict, blank=True)
    design_total = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.name


class Quotation(models.Model):
    STATUS_CHOICES = [('DRAFT', 'Draft'), ('SENT', 'Sent'), ('ACCEPTED', 'Accepted'), ('REJECTED', 'Rejected')]
    client = models.ForeignKey(Client, on_delete=models.CASCADE, related_name='quotations')
    lead = models.ForeignKey(Lead, on_delete=models.SET_NULL, null=True, blank=True, related_name='quotations')
    quote_number = models.CharField(max_length=50, unique=True)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default='DRAFT')
    total_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.quote_number


class QuotationItem(models.Model):
    quotation = models.ForeignKey(Quotation, on_delete=models.CASCADE, related_name='items')
    description = models.CharField(max_length=300)
    quantity = models.DecimalField(max_digits=12, decimal_places=2, default=1)
    unit_price = models.DecimalField(max_digits=12, decimal_places=2, default=0)

    def __str__(self):
        return f'{self.quotation.quote_number} - {self.description}'
class Project(models.Model):
    STATUS_CHOICES = [
        ('DRAFT', 'Draft'),
        ('ACTIVE', 'Active'),
        ('ON_HOLD', 'On Hold'),
        ('COMPLETED', 'Completed'),
        ('CANCELLED', 'Cancelled'),
    ]
    client = models.ForeignKey(Client, on_delete=models.CASCADE, related_name='projects')
    name = models.CharField(max_length=200)
    status = models.CharField(max_length=15, choices=STATUS_CHOICES, default='DRAFT')
    address = models.CharField(max_length=300, blank=True)
    notes = models.TextField(blank=True)
    total_value = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f'{self.client.name} — {self.name}'


class Room(models.Model):
    ROOM_TYPES = [
        ('kitchen', 'Kitchen'),
        ('bathroom', 'Bathroom'),
        ('bedroom', 'Bedroom'),
        ('living', 'Living Room'),
        ('office', 'Office'),
        ('laundry', 'Laundry'),
        ('wardrobe', 'Wardrobe'),
        ('closet', 'Walk-in closet'),
        ('furniture', 'Custom furniture'),
        ('other', 'Other'),
    ]
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name='rooms')
    name = models.CharField(max_length=200)
    room_type = models.CharField(max_length=20, choices=ROOM_TYPES, default='kitchen')
    planner_data = models.JSONField(default=dict, blank=True)
    grand_total = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    notes = models.TextField(blank=True)
    # Set only when a "Share 3D View" link has been generated for this room;
    # null means no public link exists. Used to look the room up anonymously
    # at /view/:token without exposing the sequential primary key.
    share_token = models.UUIDField(null=True, blank=True, unique=True, editable=False)

    class RevisionStatus(models.TextChoices):
        DRAFT = 'draft', 'Draft'
        PENDING_APPROVAL = 'pending_approval', 'Pending approval'
        APPROVED = 'approved', 'Approved'
        REJECTED = 'rejected', 'Rejected'
        SUPERSEDED = 'superseded', 'Superseded'

    is_locked = models.BooleanField(default=False)
    locked_at = models.DateTimeField(null=True, blank=True)
    locked_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True,
                                  on_delete=models.SET_NULL, related_name='+')
    unlock_reason = models.TextField(blank=True)
    revision_number = models.PositiveIntegerField(default=1)
    parent_revision = models.ForeignKey('self', null=True, blank=True, on_delete=models.SET_NULL,
                                        related_name='child_revisions')
    revision_status = models.CharField(max_length=20, choices=RevisionStatus.choices,
                                       default=RevisionStatus.DRAFT)
    rejection_reason = models.TextField(blank=True)
    approval_override_reason = models.TextField(blank=True)
    is_variant = models.BooleanField(default=False)
    # The company construction settings (back_construction, back panel
    # thickness/material) frozen when the room is first confirmed, so its cut
    # list doesn't change if the company changes them later. Null = not yet
    # confirmed: the planner follows the company settings.
    construction_settings = models.JSONField(null=True, blank=True, default=None)
    # The room's number within its project (R2 in a piece ID): given on
    # creation, kept by its revisions. See crm/numbering.py.
    room_number = models.PositiveIntegerField(null=True, blank=True)
    source_room = models.ForeignKey('self', null=True, blank=True, on_delete=models.SET_NULL, related_name='variants')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def save(self, *args, **kwargs):
        if self.room_number is None and self.project_id:
            from .numbering import next_room_number
            parent = self.parent_revision
            self.room_number = (parent.room_number if parent and parent.room_number
                                else next_room_number(self.project_id, Room.objects))
        super().save(*args, **kwargs)

    def __str__(self):
        return f'{self.project} — {self.name}'


class Payment(models.Model):
    STATUS_CHOICES = [
        ('PENDING', 'Pending'),
        ('PAID', 'Paid'),
        ('OVERDUE', 'Overdue'),
        ('CANCELLED', 'Cancelled'),
    ]
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name='payments')
    label = models.CharField(max_length=200)
    percentage = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    due_date = models.DateField(null=True, blank=True)
    paid_date = models.DateField(null=True, blank=True)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default='PENDING')
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f'{self.project} — {self.label}'


class PaymentTransaction(models.Model):
    """Actual money received against a project, optionally settling a schedule installment.
    Cheques (common in Jordan, often post-dated) have their own lifecycle; they only
    count toward collected totals once CLEARED."""
    METHOD_CHOICES = [
        ('CASH', 'Cash'),
        ('TRANSFER', 'Bank Transfer'),
        ('CHEQUE', 'Cheque'),
    ]
    CURRENCY_CHOICES = [('JOD', 'JOD'), ('USD', 'USD')]
    CHEQUE_STATUS_CHOICES = [
        ('RECEIVED', 'Received'),
        ('DEPOSITED', 'Deposited'),
        ('CLEARED', 'Cleared'),
        ('BOUNCED', 'Bounced'),
    ]
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name='transactions')
    installment = models.ForeignKey(Payment, on_delete=models.SET_NULL, null=True, blank=True, related_name='transactions')
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    currency = models.CharField(max_length=3, choices=CURRENCY_CHOICES, default='JOD')
    method = models.CharField(max_length=10, choices=METHOD_CHOICES, default='CASH')
    date_received = models.DateField()
    reference = models.CharField(max_length=100, blank=True)
    # Cheque-specific
    cheque_number = models.CharField(max_length=50, blank=True)
    cheque_bank = models.CharField(max_length=100, blank=True)
    cheque_due_date = models.DateField(null=True, blank=True)
    cheque_status = models.CharField(max_length=10, choices=CHEQUE_STATUS_CHOICES, blank=True)
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-date_received', '-created_at']

    def __str__(self):
        return f'{self.project} — {self.amount} {self.currency} ({self.method})'

    @property
    def is_collected(self):
        """Cash/transfer count immediately; cheques only when cleared."""
        if self.method == 'CHEQUE':
            return self.cheque_status == 'CLEARED'
        return True

    def save(self, *args, **kwargs):
        if self.method == 'CHEQUE' and not self.cheque_status:
            self.cheque_status = 'RECEIVED'
        if self.method != 'CHEQUE':
            self.cheque_status = ''
        super().save(*args, **kwargs)
        self.sync_installment()

    def sync_installment(self):
        """Auto-update the linked installment's status from its cleared transactions."""
        inst = self.installment
        if not inst:
            return
        collected = sum(
            t.amount for t in inst.transactions.all() if t.is_collected
        )
        if collected >= inst.amount and inst.amount > 0:
            if inst.status != 'PAID':
                inst.status = 'PAID'
                inst.paid_date = self.date_received
                inst.save(update_fields=['status', 'paid_date'])
        elif inst.status == 'PAID':
            inst.status = 'PENDING'
            inst.paid_date = None
            inst.save(update_fields=['status', 'paid_date'])


class RoomChangeLog(models.Model):
    class Action(models.TextChoices):
        EDIT = 'edit', 'Edit'
        CABINET_ADDED = 'cabinet_added', 'Cabinet added'
        CABINET_REMOVED = 'cabinet_removed', 'Cabinet removed'
        CABINET_CHANGED = 'cabinet_changed', 'Cabinet changed'
        LOCK = 'lock', 'Lock'
        UNLOCK = 'unlock', 'Unlock'
        REVISION_CREATED = 'revision_created', 'Revision created'
        REVISION_SUBMITTED = 'revision_submitted', 'Revision submitted'
        REVISION_APPROVED = 'revision_approved', 'Revision approved'
        REVISION_REJECTED = 'revision_rejected', 'Revision rejected'
        REVISION_SUPERSEDED = 'revision_superseded', 'Revision superseded'
        WORK_ORDER_CANCELLED = 'work_order_cancelled', 'Work order cancelled'
        WORK_ORDER_FLAGGED = 'work_order_flagged', 'Work order flagged'

    room = models.ForeignKey(Room, on_delete=models.CASCADE, related_name='change_logs')
    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
                             related_name='+')
    timestamp = models.DateTimeField(auto_now_add=True, db_index=True)
    action = models.CharField(max_length=30, choices=Action.choices)
    field_path = models.CharField(max_length=255, blank=True)
    old_value = models.JSONField(null=True, blank=True)
    new_value = models.JSONField(null=True, blank=True)
    reason = models.TextField(blank=True)

    class Meta:
        ordering = ['-timestamp', '-id']

    def __str__(self):
        return f'{self.room_id} {self.action} {self.field_path}'


class ImportCodeMap(models.Model):
    """Per-company overrides for 2020-to-WoodCalc code mapping."""
    tenant = models.ForeignKey(Company, on_delete=models.CASCADE, related_name='import_code_maps')
    source = models.CharField(max_length=20, default='2020-dxf')
    code = models.CharField(max_length=50)
    woodcalc_category = models.CharField(max_length=50)
    woodcalc_subtype = models.CharField(max_length=50)
    defaults = models.JSONField(default=dict, blank=True)

    class Meta:
        unique_together = [('tenant', 'source', 'code')]

    def __str__(self):
        return f'{self.tenant_id} {self.source} {self.code} → {self.woodcalc_category}/{self.woodcalc_subtype}'


class ImportJob(models.Model):
    """Audit record for a completed 2020-DXF import (Phase 1: no file stored)."""
    tenant = models.ForeignKey(Company, on_delete=models.CASCADE, related_name='import_jobs')
    room = models.ForeignKey(Room, on_delete=models.SET_NULL, null=True, blank=True, related_name='import_jobs')
    source = models.CharField(max_length=20, default='2020-dxf')
    file_name = models.CharField(max_length=255, blank=True)
    file_size = models.BigIntegerField(default=0)
    sha256 = models.CharField(max_length=64, blank=True)
    parser_version = models.CharField(max_length=20, blank=True)
    counts = models.JSONField(default=dict)
    warnings = models.JSONField(default=list)
    mapping_used = models.JSONField(default=dict)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True,
                                   on_delete=models.SET_NULL, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f'ImportJob #{self.id} {self.file_name} → room {self.room_id}'


# ─── Quick Order ──────────────────────────────────────────────────────────────
# A list-based sales order for companies that design outside WoodCalc (see
# docs/quick-order-spec.md). Each line becomes a "virtual cabinet" in the planner's
# own shape on the frontend, so BOM and price come from the same formula and
# pricing engines as the 3D planner; nothing here computes them.

class QuickOrder(models.Model):
    class Status(models.TextChoices):
        DRAFT = 'draft', 'Draft'
        # Contract signed: the price is locked and the order can go to the factory.
        CONFIRMED = 'confirmed', 'Confirmed'
        SENT_TO_FACTORY = 'sent_to_factory', 'Sent to factory'
        IN_PRODUCTION = 'in_production', 'In production'
        COMPLETED = 'completed', 'Completed'
        CANCELLED = 'cancelled', 'Cancelled'

    class OpeningStyle(models.TextChoices):
        GOLA = 'gola', 'Gola'
        HANDLE = 'handle', 'Handle'
        PUSH = 'push', 'Push'

    tenant = models.ForeignKey(Company, on_delete=models.CASCADE, related_name='quick_orders')
    client = models.ForeignKey(Client, on_delete=models.PROTECT, related_name='quick_orders')
    project = models.ForeignKey(Project, on_delete=models.SET_NULL, null=True, blank=True, related_name='quick_orders')
    # QO-2026-0001: numbered per company and year (sequence is the number alone).
    reference = models.CharField(max_length=30, blank=True)
    year = models.PositiveIntegerField(null=True, blank=True)
    sequence = models.PositiveIntegerField(null=True, blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.DRAFT)

    # Order defaults; a line's own override wins.
    carcass_material = models.ForeignKey('inventory.Material', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    front_material = models.ForeignKey('inventory.Material', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    opening_style = models.CharField(max_length=10, choices=OpeningStyle.choices, default=OpeningStyle.HANDLE)
    drawer_system = models.ForeignKey('inventory.DrawerSystem', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    handle_sku = models.CharField(max_length=60, blank=True)
    height_standard_id = models.CharField(max_length=40, blank=True, help_text='Company height standard preset id; blank = company default')

    # Order-level extras. Countertop meters are priced by the countertop
    # material's own per-meter cost (Material.price_unit = 'lm').
    countertop_material = models.ForeignKey('inventory.Material', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    countertop_meters = models.DecimalField(max_digits=8, decimal_places=2, default=0)
    skirting_meters = models.DecimalField(max_digits=8, decimal_places=2, default=0)
    extras = models.JSONField(default=list, blank=True, help_text='[{label, qty, unitPrice}] — same shape as proposal extras (a cost)')

    # Cost-plus pricing inputs, copied from CompanySettings.flags.proposal_defaults
    # when the order is created; only users who can see costs may override them.
    rates = models.JSONField(default=dict, blank=True)
    margin_pct = models.DecimalField(max_digits=5, decimal_places=2, default=30)
    discount = models.JSONField(default=dict, blank=True)

    # Totals, recalculated by the shared pricing engine and saved with the order.
    price_total = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    cost_total = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    vat_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)

    # Set when the customer confirms (contract signed): the price never changes
    # after this. The costs are set on send to factory; factory BOM edits only
    # move current_cost.
    price_locked = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    original_cost = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    current_cost = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    work_order = models.ForeignKey('manufacturing.WorkOrder', on_delete=models.SET_NULL, null=True, blank=True, related_name='quick_orders')

    notes = models.TextField(blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    confirmed_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    confirmed_at = models.DateTimeField(null=True, blank=True)
    sent_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    sent_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(fields=['tenant', 'year', 'sequence'], name='unique_quick_order_sequence_per_company_year'),
        ]

    def save(self, *args, **kwargs):
        # A new order takes its company's next number for the year. The company
        # row is locked meanwhile so two orders created at once can't share one.
        if self.sequence is None and self.tenant_id:
            from django.db import transaction
            from django.utils import timezone
            with transaction.atomic():
                Company.objects.select_for_update().filter(pk=self.tenant_id).first()
                self.year = self.year or timezone.now().year
                last = (QuickOrder.objects.filter(tenant_id=self.tenant_id, year=self.year)
                        .aggregate(m=models.Max('sequence'))['m'] or 0)
                self.sequence = last + 1
                if not self.reference:
                    self.reference = f'QO-{self.year}-{self.sequence:04d}'
                super().save(*args, **kwargs)
            return
        super().save(*args, **kwargs)

    def __str__(self):
        return self.reference or f'QuickOrder {self.pk}'


class QuickOrderLine(models.Model):
    class ItemType(models.TextChoices):
        CABINET = 'cabinet', 'Cabinet'
        SIDE_PANEL = 'side_panel', 'Side panel'
        FILLER = 'filler', 'Filler'
        CUSTOM = 'custom', 'Custom'

    class Lighting(models.TextChoices):
        NONE = 'none', 'None'
        INTERIOR = 'interior', 'Interior'
        UNDER = 'under', 'Under cabinet'
        BOTH = 'both', 'Both'

    class HingeSide(models.TextChoices):
        LEFT = 'left', 'Left'
        RIGHT = 'right', 'Right'

    order = models.ForeignKey(QuickOrder, on_delete=models.CASCADE, related_name='lines')
    line_no = models.PositiveIntegerField(default=0)
    item_type = models.CharField(max_length=20, choices=ItemType.choices, default=ItemType.CABINET)
    # The planner catalog's own keys: category (base / wall / tall / corner ...)
    # and subtype ('Drawers', 'Sink', 'Blind', 'L-Shape', 'Side Panel' ...).
    category = models.CharField(max_length=30, blank=True)
    subtype = models.CharField(max_length=40, blank=True)
    width = models.PositiveIntegerField(default=0)
    height = models.PositiveIntegerField(null=True, blank=True, help_text='mm; blank = company height standard')
    depth = models.PositiveIntegerField(null=True, blank=True, help_text='mm; blank = catalog default')
    qty = models.PositiveIntegerField(default=1)
    # Planner-shape fields a line may need beyond the basics (doorCount,
    # zonePreset, legDepth, blindSide ...), passed through to the virtual cabinet.
    options = models.JSONField(default=dict, blank=True)

    # Overrides; null = use the order default.
    carcass_material = models.ForeignKey('inventory.Material', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    front_material = models.ForeignKey('inventory.Material', on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    opening_style = models.CharField(max_length=10, choices=QuickOrder.OpeningStyle.choices, blank=True)
    drawer_system = models.ForeignKey('inventory.DrawerSystem', on_delete=models.PROTECT, null=True, blank=True, related_name='+')

    # The planner's hingeSide; only single-door-width cabinets have one.
    hinge_side = models.CharField(max_length=5, choices=HingeSide.choices, blank=True)
    lighting = models.CharField(max_length=10, choices=Lighting.choices, default=Lighting.NONE)
    notes = models.TextField(blank=True)

    # Snapshots from the shared pricing engine, refreshed on save.
    line_price = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    line_cost = models.DecimalField(max_digits=12, decimal_places=2, default=0)

    class Meta:
        ordering = ['line_no', 'id']

    def __str__(self):
        return f'{self.order} #{self.line_no} {self.subtype or self.category} {self.width}'


class QuickOrderLineAccessory(models.Model):
    """One accessory on a line (a line may have several). `spec` is the same
    catalog snapshot the planner keeps in cab.accessories[i].spec, so a sent
    order keeps pricing and building the same after the catalog changes."""
    line = models.ForeignKey(QuickOrderLine, on_delete=models.CASCADE, related_name='accessories')
    accessory = models.ForeignKey('inventory.Accessory', on_delete=models.PROTECT, related_name='+')
    qty = models.PositiveIntegerField(default=1)
    spec = models.JSONField(default=dict, blank=True)
    options = models.JSONField(default=dict, blank=True)

    def __str__(self):
        return f'{self.line} + {self.accessory_id} × {self.qty}'
