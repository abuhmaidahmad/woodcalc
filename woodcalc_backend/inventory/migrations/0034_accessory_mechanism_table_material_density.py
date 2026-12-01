from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("inventory", "0033_seed_default_accessories"),
    ]

    operations = [
        migrations.AddField(
            model_name="accessory",
            name="mechanism_table",
            field=models.JSONField(blank=True, default=list),
        ),
        migrations.AddField(
            model_name="material",
            name="density_kg_m3",
            field=models.PositiveIntegerField(blank=True, help_text="Board density (kg/m3) for front weights (lift-up sizing); blank uses the core material default", null=True),
        ),
    ]
