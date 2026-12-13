from django.conf import settings
from django.db import models

from tenants.models import Company


CATEGORY_KINDS = {
    'appliance': ['fridge', 'oven', 'hob', 'hood', 'dishwasher'],
    'sink_tap': ['sink', 'tap'],
    'chair': ['chair', 'stool'],
    'decor': ['vase', 'flowers', 'bowl', 'books'],
}

DEFAULT_MOUNT = {
    'appliance': 'floor',
    'sink_tap': 'surface',
    'chair': 'floor',
    'decor': 'surface',
}


class Model3D(models.Model):
    class Category(models.TextChoices):
        APPLIANCE = 'appliance', 'Appliance'
        SINK_TAP = 'sink_tap', 'Sink and tap'
        CHAIR = 'chair', 'Chair and stool'
        DECOR = 'decor', 'Decor'

    class Mount(models.TextChoices):
        FLOOR = 'floor', 'Floor'
        WALL = 'wall', 'Wall'
        SURFACE = 'surface', 'Surface'

    tenant = models.ForeignKey(Company, on_delete=models.CASCADE, related_name='models_3d', null=True, blank=True)
    name = models.CharField(max_length=150)
    brand = models.CharField(max_length=100, blank=True, default='')
    category = models.CharField(max_length=20, choices=Category.choices)
    kind = models.CharField(max_length=30, blank=True, default='')
    file = models.FileField(upload_to='models3d/')
    thumbnail = models.ImageField(upload_to='models3d/thumbs/', null=True, blank=True)
    width_mm = models.PositiveIntegerField()
    height_mm = models.PositiveIntegerField()
    depth_mm = models.PositiveIntegerField()
    mount_type = models.CharField(max_length=10, choices=Mount.choices, default=Mount.FLOOR)
    mount_height_mm = models.PositiveIntegerField(null=True, blank=True)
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
