from django.contrib import admin
from .models import Client, Lead, Quotation, QuotationItem, QuickOrder, QuickOrderLine, QuickOrderLineAccessory

admin.site.register(Client)
admin.site.register(Lead)
admin.site.register(Quotation)
admin.site.register(QuotationItem)


class QuickOrderLineAccessoryInline(admin.TabularInline):
    model = QuickOrderLineAccessory
    extra = 0


class QuickOrderLineInline(admin.TabularInline):
    model = QuickOrderLine
    extra = 0
    fields = ('line_no', 'item_type', 'category', 'subtype', 'width', 'height', 'depth', 'qty', 'hinge_side', 'lighting', 'line_price', 'line_cost')


@admin.register(QuickOrder)
class QuickOrderAdmin(admin.ModelAdmin):
    list_display = ('reference', 'tenant', 'client', 'status', 'price_total', 'cost_total', 'created_at')
    list_filter = ('status', 'tenant')
    search_fields = ('reference', 'client__name')
    raw_id_fields = ('client', 'project', 'carcass_material', 'front_material', 'countertop_material', 'drawer_system', 'work_order')
    inlines = [QuickOrderLineInline]


@admin.register(QuickOrderLine)
class QuickOrderLineAdmin(admin.ModelAdmin):
    list_display = ('order', 'line_no', 'subtype', 'width', 'qty')
    raw_id_fields = ('order', 'carcass_material', 'front_material', 'drawer_system')
    inlines = [QuickOrderLineAccessoryInline]
