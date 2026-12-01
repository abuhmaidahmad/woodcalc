import os
from django.conf import settings
from django.db import models
from django.core.files.base import ContentFile
from io import BytesIO
from PIL import Image
from tenants.models import Company


class Supplier(models.Model):
    CATEGORY_CHOICES = [
        ('raw_material', 'Raw Material'),
        ('hardware', 'Hardware'),
        ('glass', 'Glass'),
        ('countertop', 'Countertop/Stone'),
        ('appliance', 'Appliance'),
        ('other', 'Other'),
    ]
    tenant = models.ForeignKey(Company, on_delete=models.CASCADE, related_name='suppliers')
    name = models.CharField(max_length=200)
    contact_name = models.CharField(max_length=200, blank=True)
    phone = models.CharField(max_length=50, blank=True)
    email = models.EmailField(blank=True)
    address = models.CharField(max_length=300, blank=True)
    category = models.CharField(max_length=20, choices=CATEGORY_CHOICES, blank=True, default='other')
    payment_terms = models.CharField(max_length=100, blank=True, help_text='e.g. Net 30, 50% deposit / 50% on delivery')
    PAYMENT_TERMS_CHOICES = [
        ('cod', 'Cash on Delivery'),
        ('net7', 'Net 7 days'),
        ('net30', 'Net 30 days'),
        ('net60', 'Net 60 days'),
    ]
    default_payment_terms = models.CharField(max_length=10, choices=PAYMENT_TERMS_CHOICES, default='cod')
    lead_time_days = models.PositiveIntegerField(null=True, blank=True, help_text='Typical lead time in days')
    is_active = models.BooleanField(default=True)

    def __str__(self):
        return self.name


class CoreMaterial(models.Model):
    tenant = models.ForeignKey(Company, on_delete=models.CASCADE, related_name='core_materials')
    name = models.CharField(max_length=60)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ('tenant', 'name')
        ordering = ['name']

    def __str__(self):
        return self.name


BUILTIN_CORE_MATERIALS = [
    ('particleboard', 'Particleboard / Melamine'),
    ('mdf', 'MDF'),
    ('hdf', 'HDF'),
    ('plywood', 'Plywood'),
    ('solid_wood', 'Solid Wood'),
    ('compact', 'Compact Laminate'),
    ('quartz', 'Quartz'),
    ('natural_stone', 'Granite / Marble'),
    ('porcelain', 'Porcelain / Sintered Stone'),
]


class Material(models.Model):
    UNIT_CHOICES = [
        ('PCS', 'Pieces'), ('M', 'Meters'), ('M2', 'Square Meters'),
        ('M3', 'Cubic Meters'), ('KG', 'Kilograms'), ('L', 'Liters'),
    ]
    tenant = models.ForeignKey(Company, on_delete=models.CASCADE, related_name='materials_tenant')
    sku = models.CharField(max_length=50)
    name = models.CharField(max_length=200)
    category = models.CharField(max_length=100, blank=True)
    unit = models.CharField(max_length=10, choices=UNIT_CHOICES, default='PCS')
    quantity_on_hand = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    reorder_level = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    unit_cost = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    supplier = models.ForeignKey(Supplier, on_delete=models.SET_NULL, null=True, blank=True, related_name='materials')
    has_grain = models.BooleanField(default=False, help_text='Whether this material has visible directional grain (e.g. wood-look laminate)')
    material_type = models.CharField(
        max_length=12, blank=True, null=True,
        choices=[('front', 'Front/Door'), ('worktop', 'Worktop/Countertop'), ('carcass', 'Carcass/Interior'), ('back', 'Back Panel'), ('glass', 'Glass'), ('glass_door', 'Aluminium Glass Door')],
    )
    finish = models.CharField(
        max_length=10, blank=True, null=True, default='matt',
        choices=[('matt', 'Matt'), ('gloss', 'Gloss'), ('wood', 'Wood'), ('metal', 'Metal'), ('other', 'Other')],
    )
    texture_image = models.ImageField(upload_to='material_textures/', blank=True, null=True)
    fallback_hex = models.CharField(max_length=7, blank=True, null=True, default='#FFFFFF')
    roughness = models.FloatField(blank=True, null=True, default=0.4)
    metalness = models.FloatField(blank=True, null=True, default=0.0)
    board_width = models.PositiveIntegerField(blank=True, null=True, default=2440, help_text='Board width in mm')
    board_height = models.PositiveIntegerField(blank=True, null=True, default=1220, help_text='Board height in mm')
    board_thickness = models.PositiveIntegerField(blank=True, null=True, default=18, help_text='Board thickness in mm')
    core_material = models.CharField(
        max_length=60, blank=True, null=True, default='particleboard',
        help_text='Board substrate/core: a BUILTIN_CORE_MATERIALS key or the name of one of the tenant\'s CoreMaterial rows',
    )
    price_per_board = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    price_unit = models.CharField(
        max_length=10, default='board',
        choices=[('board', 'Per Board'), ('lm', 'Per Linear Meter'), ('m2', 'Per m²')],
        help_text='What price_per_board is quoted per -- countertop suppliers often quote per running meter',
    )
    waste_pct = models.DecimalField(
        max_digits=5, decimal_places=2, null=True, blank=True,
        help_text='Offcut waste % added to this board in proposals; blank uses the company default',
    )
    density_kg_m3 = models.PositiveIntegerField(
        null=True, blank=True,
        help_text='Board density (kg/m3) for front weights (lift-up sizing); blank uses the core material default',
    )
    texture_physical_width_mm = models.PositiveIntegerField(
        blank=True, null=True, default=600,
        help_text='Real-world width this texture image represents (mm), for scaling grain in 3D view',
    )
    texture_physical_height_mm = models.PositiveIntegerField(
        blank=True, null=True, default=600,
        help_text='Real-world height this texture image represents (mm)',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ('tenant', 'sku')

    MAX_DIMENSION = 4096
    JPEG_QUALITY = 92

    def save(self, *args, **kwargs):
        if self.texture_image and hasattr(self.texture_image, 'file'):
            try:
                img = Image.open(self.texture_image)
                img = img.convert('RGB')

                w, h = img.size
                if max(w, h) > self.MAX_DIMENSION:
                    scale = self.MAX_DIMENSION / max(w, h)
                    img = img.resize((int(w * scale), int(h * scale)), Image.LANCZOS)

                buffer = BytesIO()
                img.save(buffer, format='JPEG', quality=self.JPEG_QUALITY, optimize=True, progressive=True)
                buffer.seek(0)

                original_name = os.path.basename(self.texture_image.name).rsplit('.', 1)[0]
                self.texture_image = ContentFile(buffer.read(), name=f'{original_name}.jpg')
            except Exception:
                pass
        super().save(*args, **kwargs)
        self._check_stock_alert()

    def _check_stock_alert(self):
        low_stock = self.quantity_on_hand < self.reorder_level
        existing = self.alerts.filter(resolved=False)
        if low_stock and not existing.exists():
            StockAlert.objects.create(
                material=self,
                message=f'{self.sku} is below reorder level ({self.quantity_on_hand} on hand, reorder at {self.reorder_level})',
            )
        elif not low_stock and existing.exists():
            existing.update(resolved=True)

    def __str__(self):
        return f'{self.sku} - {self.name}'


class StockMovement(models.Model):
    MOVEMENT_CHOICES = [('IN', 'In'), ('OUT', 'Out'), ('ADJUST', 'Adjustment')]
    material = models.ForeignKey(Material, on_delete=models.CASCADE, related_name='movements')
    movement_type = models.CharField(max_length=10, choices=MOVEMENT_CHOICES)
    quantity = models.DecimalField(max_digits=12, decimal_places=2)
    reference = models.CharField(max_length=200, blank=True)
    note = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f'{self.material.sku} {self.movement_type} {self.quantity}'


class StockAlert(models.Model):
    material = models.ForeignKey(Material, on_delete=models.CASCADE, related_name='alerts')
    message = models.CharField(max_length=300)
    resolved = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.message


class DrawerSystem(models.Model):
    """Drawer hardware standard (Blum LEGRABOX/TANDEMBOX, Grass, FGV, local runners...).
    box_construction drives the formula engine: metal_sided systems provide the drawer
    sides (no wood box parts); wood_box systems need a manufactured box + runners."""
    BOX_CHOICES = [
        ('metal_sided', 'Metal-sided (system provides box)'),
        ('wood_box', 'Wood box + runners'),
    ]
    tenant = models.ForeignKey(Company, on_delete=models.CASCADE, related_name='drawer_systems')
    name = models.CharField(max_length=100)
    brand = models.CharField(max_length=100, blank=True, default='')
    box_construction = models.CharField(max_length=15, choices=BOX_CHOICES, default='wood_box')
    # Flat fallback price, used as-is for wood_box systems (their runners aren't
    # height-classed) and as a last-resort fallback for metal_sided systems that
    # haven't been given size-specific prices yet.
    price_per_set = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    # LEGRABOX-style metal_sided systems come in distinct height classes priced
    # differently: M (standard concealed height) and C (tall, tip-on capable —
    # used for the biggest drawer in a stack). Left blank for wood_box systems.
    price_per_set_m = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    price_per_set_c = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    # A metal-sided system takes a shop-cut wooden back (and bottom): its width
    # is the cabinet's inner width less back_width_deduction, its height set by
    # the drawer's height class. Left blank, no back is cut for the system.
    back_width_deduction = models.DecimalField(max_digits=6, decimal_places=1, null=True, blank=True)
    back_height_m = models.DecimalField(max_digits=6, decimal_places=1, null=True, blank=True)
    back_height_c = models.DecimalField(max_digits=6, decimal_places=1, null=True, blank=True)
    back_thickness = models.PositiveIntegerField(null=True, blank=True)
    # A metal-sided system's shop-cut bottom: the cabinet's inner width (W - 2T)
    # less bottom_width_deduction, by the cabinet depth less
    # bottom_depth_deduction. The defaults are the formula used before these
    # were editable (W - 2T - 25 x D - 80, 8mm).
    bottom_width_deduction = models.DecimalField(max_digits=6, decimal_places=1, default=25)
    bottom_depth_deduction = models.DecimalField(max_digits=6, decimal_places=1, default=80)
    bottom_thickness = models.PositiveIntegerField(default=8)
    runner_side_clearance = models.DecimalField(max_digits=5, decimal_places=1, default=12.5)
    runner_hole_front = models.DecimalField(max_digits=6, decimal_places=1, default=37)
    runner_hole_pitch = models.DecimalField(max_digits=6, decimal_places=1, default=128)
    runner_line = models.DecimalField(max_digits=6, decimal_places=1, default=30)
    is_active = models.BooleanField(default=True)
    sort_order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ['sort_order', 'name']
        unique_together = ('tenant', 'name')

    def __str__(self):
        return f"{self.brand} {self.name}".strip()


class Sink(models.Model):
    """Sink catalog: predefined sink products the user can attach to a Sink/Single
    Sink/Double Sink cabinet in the Kitchen Planner, driving 3D appearance, BOM
    fabrication cutout specs, and Proposal/Contract pricing."""
    MATERIAL_CHOICES = [
        ('stainless_steel', 'Stainless Steel'),
        ('granite_composite', 'Granite Composite (Silgranit)'),
        ('ceramic', 'Ceramic/Fireclay'),
        ('other', 'Other'),
    ]
    CAVITY_CHOICES = [
        (1, 'Single Bowl'),
        (2, 'Double Bowl'),
    ]
    SHAPE_CHOICES = [
        ('rectangular', 'Rectangular'),
        ('rounded', 'Rounded Corners'),
        ('d_shape', 'D-Bowl'),
    ]
    MOUNT_CHOICES = [
        ('undermount', 'Undermount'),
        ('topmount', 'Top-mount / Drop-in'),
        ('flushmount', 'Flush-mount'),
    ]
    tenant = models.ForeignKey(Company, on_delete=models.CASCADE, related_name='sinks')
    brand = models.CharField(max_length=100, blank=True, default='')
    model_name = models.CharField(max_length=150)
    material = models.CharField(max_length=20, choices=MATERIAL_CHOICES, default='stainless_steel')
    color = models.CharField(max_length=50, blank=True, default='', help_text='e.g. Anthracite, White, Steel Grey')
    color_hex = models.CharField(max_length=7, default='#4a4a4a', help_text='Approximate render color')
    cavity_count = models.PositiveSmallIntegerField(choices=CAVITY_CHOICES, default=1)
    mount_type = models.CharField(max_length=15, choices=MOUNT_CHOICES, default='undermount')
    shape = models.CharField(max_length=20, choices=SHAPE_CHOICES, default='rectangular')
    width_mm = models.PositiveIntegerField(help_text='Overall sink width (mm)')
    depth_mm = models.PositiveIntegerField(help_text='Overall sink depth, front-to-back (mm)')
    bowl_depth_mm = models.PositiveIntegerField(default=180, help_text='Bowl depth from rim down (mm)')
    cutout_width_mm = models.PositiveIntegerField(
        null=True, blank=True,
        help_text='Required countertop cutout width (mm) for fabrication, if different from overall width',
    )
    cutout_depth_mm = models.PositiveIntegerField(
        null=True, blank=True,
        help_text='Required countertop cutout depth (mm) for fabrication, if different from overall depth',
    )
    price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    image = models.ImageField(upload_to='sinks/', null=True, blank=True)
    roughness = models.FloatField(default=0.35)
    metalness = models.FloatField(default=0.85)
    is_active = models.BooleanField(default=True)
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['sort_order', 'brand', 'model_name']

    def __str__(self):
        return f"{self.brand} {self.model_name}".strip()


class CabinetTemplate(models.Model):
    """A cabinet definition proposed by the Designer Agent (AI chat) and saved by a
    designer for reuse. Shows up in the Kitchen Planner catalog under 'My Library'
    once approved by an OWNER/ADMIN — mirrors the ManufacturerProfile/SupplierProfile
    verification_status pattern in accounts/models.py."""
    STATUS_CHOICES = [('pending', 'Pending'), ('approved', 'Approved'), ('rejected', 'Rejected')]
    tenant = models.ForeignKey(Company, on_delete=models.CASCADE, related_name='cabinet_templates')
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name='cabinet_templates')
    name = models.CharField(max_length=200)                 # shown as the catalog label
    category = models.CharField(max_length=20)               # base/wall/tall/vanity/corner/specialty/accessories
    subtype = models.CharField(max_length=100, default='Custom')
    width = models.PositiveIntegerField()                    # mm
    height = models.PositiveIntegerField()                   # mm
    depth = models.PositiveIntegerField()                    # mm
    wall_height = models.PositiveIntegerField(null=True, blank=True)
    elevation = models.PositiveIntegerField(null=True, blank=True)
    door_count = models.PositiveIntegerField(null=True, blank=True)
    shelves = models.PositiveIntegerField(null=True, blank=True)
    drawer_system = models.CharField(max_length=100, blank=True, default='')
    icon = models.CharField(max_length=50, default='specialty_custom')
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default='pending')
    admin_notes = models.TextField(blank=True, default='')
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='reviewed_cabinet_templates')
    reviewed_at = models.DateTimeField(null=True, blank=True)
    source_conversation = models.JSONField(default=list, blank=True)  # the chat transcript that produced it, for admin context
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f'{self.name} ({self.tenant} · {self.status})'




class Accessory(models.Model):
    """Cabinet accessory or fitting a company sells inside or on its cabinets: lift-up
    systems for wall units, blind corner fittings (half-moon), wire basket and bottle
    pull-outs, waste bins, cutlery inserts and so on. Every size limit and price is the
    company's own, editable here; the Kitchen Planner snapshots the entry onto each
    cabinet it is added to, so later catalog edits don't rewrite saved kitchens."""
    CATEGORY_CHOICES = [
        ('lift_up', 'Lift-up system'),
        ('corner', 'Corner fitting'),
        ('pull_out_basket', 'Pull-out basket'),
        ('bottle_pull_out', 'Bottle pull-out'),
        ('waste_bin', 'Waste bin'),
        ('cutlery_insert', 'Cutlery insert'),
        ('larder', 'Larder pull-out'),
        ('other', 'Other'),
    ]
    CABINET_TYPES = ['base', 'wall', 'tall', 'blind_corner']
    FRONT_SPLIT_CHOICES = [
        ('none', 'No change'),
        ('two_fronts', 'Two fronts (height split)'),
    ]
    tenant = models.ForeignKey(Company, on_delete=models.CASCADE, related_name='accessories')
    name = models.CharField(max_length=150)
    sku = models.CharField(max_length=60)
    brand = models.CharField(max_length=100, blank=True, default='')
    supplier = models.ForeignKey(Supplier, on_delete=models.SET_NULL, null=True, blank=True, related_name='accessories')
    category = models.CharField(max_length=20, choices=CATEGORY_CHOICES, default='other')
    # Key the planner's 3D and BOM logic branch on (stay_lift, bi_fold, vertical_lift,
    # up_and_over, half_moon, wire_basket, bottle_pull_out, ...).
    subtype = models.CharField(max_length=40, blank=True, default='')
    compatible_cabinet_types = models.JSONField(default=list, blank=True, help_text='Any of: base, wall, tall, blind_corner')
    min_width = models.PositiveIntegerField(null=True, blank=True, help_text='mm')
    max_width = models.PositiveIntegerField(null=True, blank=True, help_text='mm')
    fixed_widths = models.JSONField(default=list, blank=True, help_text='mm; when set, the cabinet width must be one of these')
    min_height = models.PositiveIntegerField(null=True, blank=True, help_text='mm')
    max_height = models.PositiveIntegerField(null=True, blank=True, help_text='mm')
    min_depth = models.PositiveIntegerField(null=True, blank=True, help_text='mm')
    # Blind corners: the clear door opening (cabinet width less the blind section)
    # the fitting needs to swing out through.
    min_door_opening = models.PositiveIntegerField(null=True, blank=True, help_text='mm, blind corners only')
    replaces_shelves = models.BooleanField(default=False)
    replaces_hinges = models.BooleanField(default=False)
    front_split = models.CharField(max_length=15, choices=FRONT_SPLIT_CHOICES, default='none')
    # What the workshop needs to order for one set, e.g.
    # [{"name": "Lift mechanism (pair)", "qty": 1}]. Listed in the BOM, not priced
    # separately -- price covers the whole set.
    hardware_lines = models.JSONField(default=list, blank=True)
    # Lift-ups: which mechanism size a cabinet needs, by cabinet height (mm) and
    # front weight (kg), e.g. [{"name": "HK top 20K2301", "sku": "", "min_height": 350,
    # "max_height": 400, "min_weight": 0, "max_weight": 5.5, "price": null}]. The picked
    # size replaces the first hardware line in the BOM; its price, when set,
    # replaces the set price. Empty = no sizing.
    mechanism_table = models.JSONField(default=list, blank=True)
    price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True, help_text='Per set')
    currency = models.CharField(max_length=3, default='JOD')
    image = models.ImageField(upload_to='accessories/', null=True, blank=True)
    is_active = models.BooleanField(default=True)
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['sort_order', 'category', 'name']
        unique_together = ('tenant', 'sku')

    def __str__(self):
        return f"{self.brand} {self.name}".strip()
