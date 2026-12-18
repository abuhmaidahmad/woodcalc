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
