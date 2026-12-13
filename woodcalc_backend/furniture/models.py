from django.db import models

from crm.models import Room
from inventory.models import Material
from tenants.models import Company


def default_vector():
    return {'x': 0, 'y': 0, 'z': 0}


def default_mirror():
    return {'x': False, 'y': False, 'z': False}


class CustomDesign(models.Model):
    tenant = models.ForeignKey(Company, on_delete=models.CASCADE, related_name='custom_designs')
    room = models.ForeignKey(Room, on_delete=models.CASCADE, related_name='custom_designs')
    name = models.CharField(max_length=200)
    parameters = models.JSONField(default=dict, blank=True)
    template_key = models.CharField(max_length=60, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['created_at', 'id']

    def __str__(self):
        return f'{self.room} — {self.name}'


class DesignPart(models.Model):
    class GrainDirection(models.TextChoices):
        WIDTH = 'width', 'Along width'
        HEIGHT = 'height', 'Along height'
        NONE = 'none', 'None'

    class Role(models.TextChoices):
        PANEL = 'panel', 'Panel'
        SHELF = 'shelf', 'Shelf'
        DRAWER_FRONT = 'drawer_front', 'Drawer front'
        BACK = 'back', 'Back'
        STRINGER = 'stringer', 'Stringer'
        TREAD = 'tread', 'Tread'
        DOOR = 'door', 'Door'
        DECOR = 'decor', 'Decor'
        TRIM = 'trim', 'Trim'

    tenant = models.ForeignKey(Company, on_delete=models.CASCADE, related_name='design_parts')
    design = models.ForeignKey(CustomDesign, on_delete=models.CASCADE, related_name='parts')
    label = models.CharField(max_length=200, blank=True)
    group_id = models.CharField(max_length=60, null=True, blank=True)
    material = models.ForeignKey(Material, on_delete=models.PROTECT, null=True, blank=True, related_name='design_parts')
    thickness = models.DecimalField(max_digits=7, decimal_places=2)
    width = models.DecimalField(max_digits=9, decimal_places=2)
    height = models.DecimalField(max_digits=9, decimal_places=2)
    position = models.JSONField(default=default_vector, blank=True)
    rotation = models.JSONField(default=default_vector, blank=True)
    mirror = models.JSONField(default=default_mirror, blank=True)
    outline = models.JSONField(default=dict, blank=True)
    outline_source = models.JSONField(default=dict, blank=True)
    features = models.JSONField(default=list, blank=True)
    bend = models.JSONField(default=dict, blank=True)
    edge_banding = models.JSONField(default=dict, blank=True)
    grain_direction = models.CharField(max_length=10, choices=GrainDirection.choices, default=GrainDirection.HEIGHT)
    part_role = models.CharField(max_length=20, choices=Role.choices, default=Role.PANEL)
    excluded_from_bom = models.BooleanField(default=False)
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['sort_order', 'id']

    def __str__(self):
        return f'{self.design.name} — {self.label or self.part_role}'
