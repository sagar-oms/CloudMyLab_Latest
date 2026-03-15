from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ("support", "0010_add_canned_response"),
    ]

    operations = [
        migrations.DeleteModel(
            name="SupportSwapRequest",
        ),
        migrations.DeleteModel(
            name="SupportRosterPresenceStatus",
        ),
        migrations.DeleteModel(
            name="SupportRosterAssignment",
        ),
    ]
