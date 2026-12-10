from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('manufacturing', '0008_short_work_order_numbers'),
    ]

    operations = [
        migrations.AddField(
            model_name='cuttingjob',
            name='trim_right',
            field=models.DecimalField(decimal_places=2, default=0, max_digits=4),
        ),
        migrations.AddField(
            model_name='cuttingjob',
            name='trim_bottom',
            field=models.DecimalField(decimal_places=2, default=0, max_digits=4),
        ),
    ]
