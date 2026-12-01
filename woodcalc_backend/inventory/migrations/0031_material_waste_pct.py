from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("inventory", "0030_corematerial_custom_core"),
    ]

    operations = [
        migrations.AddField(
            model_name="material",
            name="waste_pct",
            field=models.DecimalField(blank=True, decimal_places=2, help_text="Offcut waste % added to this board in proposals; blank uses the company default", max_digits=5, null=True),
        ),
    ]
