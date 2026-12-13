import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = [
        ("tenants", "0011_sliding_style_prices"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="Model3D",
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
                ("name", models.CharField(max_length=150)),
                ("brand", models.CharField(blank=True, default="", max_length=100)),
                (
                    "category",
                    models.CharField(
                        choices=[
                            ("appliance", "Appliance"),
                            ("sink_tap", "Sink and tap"),
                            ("chair", "Chair and stool"),
                            ("decor", "Decor"),
                        ],
                        max_length=20,
                    ),
                ),
                ("kind", models.CharField(blank=True, default="", max_length=30)),
                ("file", models.FileField(upload_to="models3d/")),
                (
                    "thumbnail",
                    models.ImageField(
                        blank=True, null=True, upload_to="models3d/thumbs/"
                    ),
                ),
                ("width_mm", models.PositiveIntegerField()),
                ("height_mm", models.PositiveIntegerField()),
                ("depth_mm", models.PositiveIntegerField()),
                (
                    "mount_type",
                    models.CharField(
                        choices=[
                            ("floor", "Floor"),
                            ("wall", "Wall"),
                            ("surface", "Surface"),
                        ],
                        default="floor",
                        max_length=10,
                    ),
                ),
                ("mount_height_mm", models.PositiveIntegerField(blank=True, null=True)),
                (
                    "unit_price",
                    models.DecimalField(decimal_places=2, default=0, max_digits=10),
                ),
                ("in_proposal", models.BooleanField(default=True)),
                ("licence", models.CharField(blank=True, default="", max_length=200)),
                ("source", models.CharField(blank=True, default="", max_length=500)),
                ("file_size", models.PositiveIntegerField(default=0)),
                ("triangle_count", models.PositiveIntegerField(default=0)),
                ("checks", models.JSONField(blank=True, default=dict)),
                ("is_active", models.BooleanField(default=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "created_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="+",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "tenant",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="models_3d",
                        to="tenants.company",
                    ),
                ),
            ],
            options={
                "ordering": ["category", "name", "id"],
            },
        ),
        migrations.CreateModel(
            name="Model3DFavorite",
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
                ("created_at", models.DateTimeField(auto_now_add=True)),
                (
                    "model",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="favorites",
                        to="library.model3d",
                    ),
                ),
                (
                    "user",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="model_favorites",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "constraints": [
                    models.UniqueConstraint(
                        fields=("user", "model"), name="unique_model_favorite"
                    )
                ],
            },
        ),
    ]
