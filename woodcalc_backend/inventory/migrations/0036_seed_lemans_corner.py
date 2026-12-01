from django.db import migrations

LEMANS = dict(
    sku='ACC-CRN-LEMANS', name='LeMans corner', category='corner', subtype='lemans',
    compatible_cabinet_types=['blind_corner'], min_door_opening=450, min_height=600, min_depth=500,
    replaces_shelves=True,
    hardware_lines=[{'name': 'LeMans tray set (2 kidney trays)', 'qty': 1},
                    {'name': 'LeMans swing-out fitting', 'qty': 1}],
    sort_order=21,
)


def seed(apps, schema_editor):
    Company = apps.get_model('tenants', 'Company')
    Accessory = apps.get_model('inventory', 'Accessory')
    have = set(Accessory.objects.filter(sku=LEMANS['sku']).values_list('tenant_id', flat=True))
    Accessory.objects.bulk_create([
        Accessory(tenant=c, **LEMANS) for c in Company.objects.all() if c.pk not in have
    ])


class Migration(migrations.Migration):

    dependencies = [
        ("inventory", "0035_accessory_min_door_opening"),
    ]

    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
