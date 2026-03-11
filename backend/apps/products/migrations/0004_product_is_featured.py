from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("products", "0003_product_draft_data_product_draft_updated_at_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="product",
            name="is_featured",
            field=models.BooleanField(default=False),
        ),
    ]
