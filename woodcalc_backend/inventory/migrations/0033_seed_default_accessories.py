from django.db import migrations

# Frozen copy of inventory/accessory_defaults.py at the time of this migration, so
# later edits to the defaults don't change what this migration did.
DEFAULTS = [
    dict(sku='ACC-LIFT-STAY', name='Stay lift', category='lift_up', subtype='stay_lift',
         compatible_cabinet_types=['wall'], min_width=300, max_width=1200, min_height=300, max_height=600,
         replaces_hinges=True, hardware_lines=[{'name': 'Stay lift mechanism (pair)', 'qty': 1}], sort_order=10),
    dict(sku='ACC-LIFT-BIFOLD', name='Bi-fold lift', category='lift_up', subtype='bi_fold',
         compatible_cabinet_types=['wall'], min_width=450, max_width=1200, min_height=480, max_height=1040,
         replaces_hinges=True, front_split='two_fronts',
         hardware_lines=[{'name': 'Bi-fold lift mechanism (pair)', 'qty': 1},
                         {'name': 'Centre hinge (joins the two fronts)', 'qty': 2}], sort_order=11),
    dict(sku='ACC-LIFT-VERT', name='Vertical lift', category='lift_up', subtype='vertical_lift',
         compatible_cabinet_types=['wall'], min_width=450, max_width=1200, min_height=300, max_height=580,
         replaces_hinges=True, hardware_lines=[{'name': 'Vertical lift mechanism (pair)', 'qty': 1}], sort_order=12),
    dict(sku='ACC-LIFT-UPOVER', name='Up-and-over lift', category='lift_up', subtype='up_and_over',
         compatible_cabinet_types=['wall'], min_width=450, max_width=1200, min_height=350, max_height=800,
         replaces_hinges=True, hardware_lines=[{'name': 'Up-and-over lift mechanism (pair)', 'qty': 1}], sort_order=13),
    dict(sku='ACC-CRN-HALFMOON', name='Half-moon corner', category='corner', subtype='half_moon',
         compatible_cabinet_types=['blind_corner'], min_width=900, min_height=600, min_depth=500,
         replaces_shelves=True,
         hardware_lines=[{'name': 'Half-moon tray set (2 trays)', 'qty': 1},
                         {'name': 'Swing-out pivot fitting', 'qty': 1}], sort_order=20),
    dict(sku='ACC-BSK-WIRE', name='Wire basket pull-out', category='pull_out_basket', subtype='wire_basket',
         compatible_cabinet_types=['base'], min_width=300, max_width=900, min_depth=450,
         replaces_shelves=True,
         hardware_lines=[{'name': 'Wire basket', 'qty': 2},
                         {'name': 'Full-extension runner pair', 'qty': 2}], sort_order=30),
    dict(sku='ACC-BSK-BOTTLE', name='Bottle pull-out', category='bottle_pull_out', subtype='bottle_pull_out',
         compatible_cabinet_types=['base'], fixed_widths=[150, 200, 300], min_depth=450,
         replaces_shelves=True,
         hardware_lines=[{'name': 'Bottle basket frame (2 tiers)', 'qty': 1},
                         {'name': 'Full-extension runner pair', 'qty': 1}], sort_order=31),
]


def seed(apps, schema_editor):
    Company = apps.get_model('tenants', 'Company')
    Accessory = apps.get_model('inventory', 'Accessory')
    for company in Company.objects.all():
        existing = set(Accessory.objects.filter(tenant=company).values_list('sku', flat=True))
        Accessory.objects.bulk_create([
            Accessory(tenant=company, **d) for d in DEFAULTS if d['sku'] not in existing
        ])


class Migration(migrations.Migration):

    dependencies = [
        ("inventory", "0032_accessory"),
    ]

    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
