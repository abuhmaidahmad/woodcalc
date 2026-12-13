from django.contrib import admin

from .models import Model3D


@admin.register(Model3D)
class Model3DAdmin(admin.ModelAdmin):
    list_display = ('name', 'brand', 'category', 'kind', 'tenant', 'mount_type', 'unit_price', 'is_active')
    list_filter = ('category', 'mount_type', 'is_active')
    search_fields = ('name', 'brand')
