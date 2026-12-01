from django.db import migrations

OLD = [{'name': 'Wire basket', 'qty': 2}, {'name': 'Full-extension runner pair', 'qty': 2}]
NEW = [{'name': 'Wire basket', 'qty': 1}, {'name': 'Full-extension runner pair', 'qty': 1}]


def per_basket(apps, schema_editor):
    # Wire basket hardware lines and price now count per basket (the planner
    # multiplies by the number of baskets), so the untouched default that listed
    # two baskets per set becomes one.
    Accessory = apps.get_model('inventory', 'Accessory')
    for acc in Accessory.objects.filter(sku='ACC-BSK-WIRE'):
        if acc.hardware_lines == OLD:
            acc.hardware_lines = NEW
            acc.save(update_fields=['hardware_lines'])


class Migration(migrations.Migration):

    dependencies = [
        ("inventory", "0036_seed_lemans_corner"),
    ]

    operations = [migrations.RunPython(per_basket, migrations.RunPython.noop)]
