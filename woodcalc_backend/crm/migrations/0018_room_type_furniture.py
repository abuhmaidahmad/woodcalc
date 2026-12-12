from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("crm", "0017_client_archive"),
    ]

    operations = [
        migrations.AlterField(
            model_name="room",
            name="room_type",
            field=models.CharField(
                choices=[
                    ("kitchen", "Kitchen"),
                    ("bathroom", "Bathroom"),
                    ("bedroom", "Bedroom"),
                    ("living", "Living Room"),
                    ("office", "Office"),
                    ("laundry", "Laundry"),
                    ("wardrobe", "Wardrobe"),
                    ("closet", "Walk-in closet"),
                    ("furniture", "Custom furniture"),
                    ("other", "Other"),
                ],
                default="kitchen",
                max_length=20,
            ),
        ),
    ]
