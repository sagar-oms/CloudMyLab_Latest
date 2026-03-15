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
    "cloud-sync-stripe-subscriptions": {
        "task": "cloud_instances.sync_stripe_subscription_statuses",
        "schedule": crontab(minute="*/10"),
    },
    "cloud-compute-expiry-statuses": {
        "task": "cloud_instances.compute_expiry_statuses",
        "schedule": crontab(minute="*/10"),
    },
    "cloud-schedule-decommission": {
        "task": "cloud_instances.schedule_decommission_for_expired",
        "schedule": crontab(minute="*/15"),
    },
    "cloud-execute-decommission-placeholder": {
        "task": "cloud_instances.execute_due_decommission_placeholders",
        "schedule": crontab(minute="*/15"),
    },
    "cloud-ingest-monitoring-placeholder": {
        "task": "cloud_instances.ingest_monitoring_snapshots_placeholder",
        "schedule": crontab(minute="*/20"),
    },
    "check-sla-breaches": {
        "task": "apps.support.tasks.check_sla_breaches",
        "schedule": 300.0,
    },
}
