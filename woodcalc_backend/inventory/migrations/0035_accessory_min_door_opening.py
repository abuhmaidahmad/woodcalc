from django.db import migrations, models


def half_moon_by_opening(apps, schema_editor):
    # The default half-moon was limited by total cabinet width (900), which lets
    # a 900 blind corner through with only a 250mm door. Where a company still
    # has that untouched default, check the door opening instead.
    Accessory = apps.get_model('inventory', 'Accessory')
    Accessory.objects.filter(sku='ACC-CRN-HALFMOON', min_width=900, min_door_opening__isnull=True) \
        .update(min_width=None, min_door_opening=400)


class Migration(migrations.Migration):

    dependencies = [
        ("inventory", "0034_accessory_mechanism_table_material_density"),
    ]

    operations = [
        migrations.AddField(
            model_name="accessory",
            name="min_door_opening",
            field=models.PositiveIntegerField(blank=True, help_text="mm, blind corners only", null=True),
        ),
        migrations.RunPython(half_moon_by_opening, migrations.RunPython.noop),
    ]
