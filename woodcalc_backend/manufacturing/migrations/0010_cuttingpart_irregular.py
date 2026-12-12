from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("manufacturing", "0009_cuttingjob_trim_right_bottom"),
    ]

    operations = [
        migrations.AddField(
            model_name="cuttingpart",
            name="irregular",
            field=models.BooleanField(default=False),
        ),
    ]
