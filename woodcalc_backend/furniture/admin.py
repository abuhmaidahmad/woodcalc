from django.contrib import admin

from .models import CustomDesign, DesignPart


class DesignPartInline(admin.TabularInline):
    model = DesignPart
    extra = 0
    fields = ('label', 'part_role', 'material', 'thickness', 'width', 'height', 'grain_direction', 'excluded_from_bom')


@admin.register(CustomDesign)
class CustomDesignAdmin(admin.ModelAdmin):
    list_display = ('name', 'room', 'tenant', 'updated_at')
    list_filter = ('tenant',)
    inlines = [DesignPartInline]
