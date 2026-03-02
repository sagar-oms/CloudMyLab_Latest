import os

from celery import Celery
from celery.schedules import crontab

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.development")

app = Celery("config")
app.config_from_object("django.conf:settings", namespace="CELERY")
app.autodiscover_tasks()

app.conf.beat_schedule = {
    "trigger-provisioning-jobs": {
        "task": "orders.trigger_due_provisioning_jobs",
        "schedule": crontab(minute="*/2"),
    },
    "trigger-destroy-jobs": {
        "task": "orders.trigger_due_destroy_jobs",
        "schedule": crontab(minute="*/5"),
    },
    "send-expiry-warnings": {
        "task": "notifications.send_expiry_warnings",
        "schedule": crontab(minute=0),
    },
}
