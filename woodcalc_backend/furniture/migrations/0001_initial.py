
import django.db.models.deletion
import furniture.models
from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = [
        ("crm", "0017_client_archive"),
        ("inventory", "0037_wire_basket_lines_per_basket"),
        ("tenants", "0011_sliding_style_prices"),
    ]

    operations = [
        migrations.CreateModel(
            name="CustomDesign",
            fields=[
                (
                    "id",
                    models.BigAutoField(
                        auto_created=True,
                        primary_key=True,
                        serialize=False,
                        verbose_name="ID",
                    ),
                ),
                ("name", models.CharField(max_length=200)),
                ("parameters", models.JSONField(blank=True, default=dict)),
                (
                    "template_key",
                    models.CharField(blank=True, max_length=60, null=True),
                ),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "room",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="custom_designs",
                        to="crm.room",
                    ),
                ),
                (
                    "tenant",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="custom_designs",
                        to="tenants.company",
                    ),
                ),
            ],
            options={
                "ordering": ["created_at", "id"],
            },
        ),
        migrations.CreateModel(
            name="DesignPart",
            fields=[
                (
                    "id",
                    models.BigAutoField(
                        auto_created=True,
                        primary_key=True,
                        serialize=False,
                        verbose_name="ID",
                    ),
                ),
                ("label", models.CharField(blank=True, max_length=200)),
                ("group_id", models.CharField(blank=True, max_length=60, null=True)),
                ("thickness", models.DecimalField(decimal_places=2, max_digits=7)),
                ("width", models.DecimalField(decimal_places=2, max_digits=9)),
                ("height", models.DecimalField(decimal_places=2, max_digits=9)),
                (
                    "position",
                    models.JSONField(
                        blank=True, default=furniture.models.default_vector
                    ),
                ),
                (
                    "rotation",
                    models.JSONField(
                        blank=True, default=furniture.models.default_vector
                    ),
                ),
                (
                    "mirror",
                    models.JSONField(
                        blank=True, default=furniture.models.default_mirror
                    ),
                ),
                ("outline", models.JSONField(blank=True, default=dict)),
                ("outline_source", models.JSONField(blank=True, default=dict)),
                ("features", models.JSONField(blank=True, default=list)),
                ("edge_banding", models.JSONField(blank=True, default=dict)),
                (
                    "grain_direction",
                    models.CharField(
                        choices=[
                            ("width", "Along width"),
                            ("height", "Along height"),
                            ("none", "None"),
                        ],
                        default="height",
                        max_length=10,
                    ),
                ),
                (
                    "part_role",
                    models.CharField(
                        choices=[
                            ("panel", "Panel"),
                            ("shelf", "Shelf"),
                            ("drawer_front", "Drawer front"),
                            ("back", "Back"),
                            ("stringer", "Stringer"),
                            ("tread", "Tread"),
                            ("door", "Door"),
                            ("decor", "Decor"),
                        ],
                        default="panel",
                        max_length=20,
                    ),
                ),
                ("excluded_from_bom", models.BooleanField(default=False)),
                ("sort_order", models.PositiveIntegerField(default=0)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "design",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="parts",
                        to="furniture.customdesign",
                    ),
                ),
                (
                    "material",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="design_parts",
                        to="inventory.material",
                    ),
                ),
                (
                    "tenant",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="design_parts",
                        to="tenants.company",
                    ),
                ),
            ],
            options={
                "ordering": ["sort_order", "id"],
            },
        ),
    ]
