import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("inventory", "0031_material_waste_pct"),
        ("tenants", "0010_company_plan_configurable"),
    ]

    operations = [
        migrations.CreateModel(
            name="Accessory",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("name", models.CharField(max_length=150)),
                ("sku", models.CharField(max_length=60)),
                ("brand", models.CharField(blank=True, default="", max_length=100)),
                ("category", models.CharField(choices=[("lift_up", "Lift-up system"), ("corner", "Corner fitting"), ("pull_out_basket", "Pull-out basket"), ("bottle_pull_out", "Bottle pull-out"), ("waste_bin", "Waste bin"), ("cutlery_insert", "Cutlery insert"), ("larder", "Larder pull-out"), ("other", "Other")], default="other", max_length=20)),
                ("subtype", models.CharField(blank=True, default="", max_length=40)),
                ("compatible_cabinet_types", models.JSONField(blank=True, default=list, help_text="Any of: base, wall, tall, blind_corner")),
                ("min_width", models.PositiveIntegerField(blank=True, help_text="mm", null=True)),
                ("max_width", models.PositiveIntegerField(blank=True, help_text="mm", null=True)),
                ("fixed_widths", models.JSONField(blank=True, default=list, help_text="mm; when set, the cabinet width must be one of these")),
                ("min_height", models.PositiveIntegerField(blank=True, help_text="mm", null=True)),
                ("max_height", models.PositiveIntegerField(blank=True, help_text="mm", null=True)),
                ("min_depth", models.PositiveIntegerField(blank=True, help_text="mm", null=True)),
                ("replaces_shelves", models.BooleanField(default=False)),
                ("replaces_hinges", models.BooleanField(default=False)),
                ("front_split", models.CharField(choices=[("none", "No change"), ("two_fronts", "Two fronts (height split)")], default="none", max_length=15)),
                ("hardware_lines", models.JSONField(blank=True, default=list)),
                ("price", models.DecimalField(blank=True, decimal_places=2, help_text="Per set", max_digits=10, null=True)),
                ("currency", models.CharField(default="JOD", max_length=3)),
                ("image", models.ImageField(blank=True, null=True, upload_to="accessories/")),
                ("is_active", models.BooleanField(default=True)),
                ("sort_order", models.PositiveIntegerField(default=0)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("supplier", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="accessories", to="inventory.supplier")),
                ("tenant", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="accessories", to="tenants.company")),
            ],
            options={
                "ordering": ["sort_order", "category", "name"],
                "unique_together": {("tenant", "sku")},
            },
        ),
    ]
