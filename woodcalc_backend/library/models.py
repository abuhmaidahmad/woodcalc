from django.conf import settings
from django.db import models

from tenants.models import Company


CATEGORY_KINDS = {
    'appliance': ['fridge', 'oven', 'hob', 'hood', 'dishwasher', 'microwave'],
    'sink_tap': ['sink', 'tap'],
    'chair': ['chair', 'stool'],
    'table': ['table', 'bar_table'],
    'decor': ['vase', 'flowers', 'bowl', 'books'],
    'plant': ['plant'],
    'tableware': ['fruit_bowl', 'cutting_board', 'dish_rack', 'plates'],
    'small_appliance': ['toaster', 'kettle', 'coffee_machine'],
    'light_pendant': ['pendant'],
    'handle': ['pull', 'knob'],
}

DEFAULT_MOUNT = {
    'appliance': 'floor',
    'sink_tap': 'surface',
    'chair': 'floor',
    'table': 'floor',
    'decor': 'surface',
    'plant': 'floor',
    'tableware': 'surface',
    'small_appliance': 'surface',
    'light_pendant': 'ceiling',
    'handle': 'surface',
}

DECOR_CATEGORIES = ('decor', 'plant', 'tableware')
MATERIAL_PRESETS = ('steel', 'chrome', 'glass', 'gloss', 'fabric', 'leather', 'wood', 'matte')


class Model3D(models.Model):
    class Category(models.TextChoices):
        APPLIANCE = 'appliance', 'Appliance'
        SINK_TAP = 'sink_tap', 'Sink and tap'
        CHAIR = 'chair', 'Chair and stool'
        TABLE = 'table', 'Table'
        DECOR = 'decor', 'Decor'
        PLANT = 'plant', 'Plant'
        TABLEWARE = 'tableware', 'Tableware'
        SMALL_APPLIANCE = 'small_appliance', 'Small appliance'
        LIGHT_PENDANT = 'light_pendant', 'Pendant light'
        HANDLE = 'handle', 'Handle'

    class Mount(models.TextChoices):
        FLOOR = 'floor', 'Floor'
        WALL = 'wall', 'Wall'
        SURFACE = 'surface', 'Surface'
        CEILING = 'ceiling', 'Ceiling'

    tenant = models.ForeignKey(Company, on_delete=models.CASCADE, related_name='models_3d', null=True, blank=True)
    name = models.CharField(max_length=150)
    brand = models.CharField(max_length=100, blank=True, default='')
    category = models.CharField(max_length=20, choices=Category.choices)
    kind = models.CharField(max_length=30, blank=True, default='')
    file = models.FileField(upload_to='models3d/')
    thumbnail = models.ImageField(upload_to='models3d/thumbs/', null=True, blank=True)
    lod_file = models.FileField(upload_to='models3d/lod/', null=True, blank=True)
    width_mm = models.PositiveIntegerField()
    height_mm = models.PositiveIntegerField()
    depth_mm = models.PositiveIntegerField()
    mount_type = models.CharField(max_length=10, choices=Mount.choices, default=Mount.FLOOR)
    mount_height_mm = models.PositiveIntegerField(null=True, blank=True)
    drop_mm = models.PositiveIntegerField(null=True, blank=True)
    material_slots = models.JSONField(default=list, blank=True)
    copied_from = models.ForeignKey('self', on_delete=models.SET_NULL, null=True, blank=True, related_name='copies')
    unit_price = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    in_proposal = models.BooleanField(default=True)
    licence = models.CharField(max_length=200, blank=True, default='')
    source = models.CharField(max_length=500, blank=True, default='')
    file_size = models.PositiveIntegerField(default=0)
    triangle_count = models.PositiveIntegerField(default=0)
    checks = models.JSONField(default=dict, blank=True)
    is_active = models.BooleanField(default=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['category', 'name', 'id']

    def __str__(self):
        return self.name


class Model3DFavorite(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='model_favorites')
    model = models.ForeignKey(Model3D, on_delete=models.CASCADE, related_name='favorites')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['user', 'model'], name='unique_model_favorite')]


class Model3DRecent(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='model_recents')
    model = models.ForeignKey(Model3D, on_delete=models.CASCADE, related_name='recents')
    used_at = models.DateTimeField()

    class Meta:
        ordering = ['-used_at']
        constraints = [models.UniqueConstraint(fields=['user', 'model'], name='unique_model_recent')]
