from __future__ import annotations

from datetime import timedelta

from celery import shared_task
from django.db import transaction
from django.utils import timezone

from apps.audit.helpers import write_audit
from apps.cloud_instances.constants import CloudInstanceStatus
from apps.cloud_instances.models import CloudInstanceResource, CustomerCloudSubscription


@shared_task(name="cloud_instances.sync_stripe_subscription_statuses")
def sync_cloud_stripe_subscription_statuses() -> int:
    now = timezone.now()
    processed = 0
    queryset = CustomerCloudSubscription.objects.exclude(stripe_subscription_id="").exclude(
        status=CloudInstanceStatus.DECOMMISSIONED
    )

    for subscription in queryset:
        before = subscription.status
        metadata = dict(subscription.metadata or {})
        metadata["last_stripe_sync_at"] = now.isoformat()
        subscription.metadata = metadata

        if subscription.expires_at and subscription.expires_at <= now and subscription.status != CloudInstanceStatus.EXPIRED:
            subscription.status = CloudInstanceStatus.EXPIRED.value

        subscription.save(update_fields=["status", "metadata", "updated_at"])
        write_audit(
            order=None,
            actor=None,
            event_type="cloud_instance_stripe_sync_checked",
            triggered_by="system",
            before_state=str(before)[:30],
            after_state=str(subscription.status)[:30],
            metadata={
                "subscription_id": str(subscription.id),
                "stripe_subscription_id": subscription.stripe_subscription_id,
            },
        )
        processed += 1

    return processed


@shared_task(name="cloud_instances.compute_expiry_statuses")
def compute_cloud_expiry_statuses() -> int:
    now = timezone.now()
    soon_threshold = now + timedelta(days=7)
    changed = 0

    queryset = CustomerCloudSubscription.objects.exclude(status=CloudInstanceStatus.DECOMMISSIONED).exclude(expires_at=None)
    for subscription in queryset:
        old_status = subscription.status
        if subscription.expires_at and subscription.expires_at <= now:
            new_status = CloudInstanceStatus.EXPIRED.value
        elif subscription.expires_at and subscription.expires_at <= soon_threshold and subscription.status in {
            CloudInstanceStatus.READY,
            CloudInstanceStatus.PAYMENT_CONFIRMED,
        }:
            new_status = CloudInstanceStatus.EXPIRING_SOON.value
        else:
            new_status = old_status

        if new_status == old_status:
            continue

        subscription.status = new_status
        subscription.save(update_fields=["status", "updated_at"])
        write_audit(
            order=None,
            actor=None,
            event_type="cloud_instance_expiry_status_computed",
            triggered_by="system",
            before_state=str(old_status)[:30],
            after_state=str(new_status)[:30],
            metadata={
                "subscription_id": str(subscription.id),
                "expires_at": subscription.expires_at.isoformat() if subscription.expires_at else None,
            },
        )
        changed += 1

    return changed


@shared_task(name="cloud_instances.schedule_decommission_for_expired")
def schedule_decommission_for_expired_cloud_instances() -> int:
    now = timezone.now()
    scheduled = 0
    queryset = CustomerCloudSubscription.objects.filter(
        status=CloudInstanceStatus.EXPIRED,
        decommission_scheduled_at=None,
    )
    for subscription in queryset:
        schedule_at = subscription.expires_at or now
        subscription.decommission_scheduled_at = schedule_at
        subscription.save(update_fields=["decommission_scheduled_at", "updated_at"])
        write_audit(
            order=None,
            actor=None,
            event_type="cloud_instance_decommission_scheduled",
            triggered_by="system",
            before_state="expired",
            after_state="expired",
            metadata={
                "subscription_id": str(subscription.id),
                "decommission_scheduled_at": schedule_at.isoformat(),
            },
        )
        scheduled += 1

    return scheduled


@shared_task(name="cloud_instances.execute_due_decommission_placeholders")
def execute_due_cloud_decommission_placeholders() -> int:
    now = timezone.now()
    processed = 0
    queryset = CustomerCloudSubscription.objects.filter(
        status=CloudInstanceStatus.EXPIRED,
        decommission_scheduled_at__lte=now,
    )

    for subscription in queryset:
        with transaction.atomic():
            locked = CustomerCloudSubscription.objects.select_for_update().filter(id=subscription.id).first()
            if locked is None or locked.status != CloudInstanceStatus.EXPIRED:
                continue
            if locked.decommission_scheduled_at is None or locked.decommission_scheduled_at > now:
                continue

            locked.status = CloudInstanceStatus.DECOMMISSIONED.value
            locked.cancel_at_period_end = False
            if locked.expires_at is None:
                locked.expires_at = now
            locked.save(
                update_fields=[
                    "status",
                    "cancel_at_period_end",
                    "expires_at",
                    "updated_at",
                ]
            )

            resource = CloudInstanceResource.objects.filter(subscription=locked).first()
            if resource is not None:
                resource.power_state = "deleted"
                resource.save(update_fields=["power_state", "updated_at"])

            write_audit(
                order=None,
                actor=None,
                event_type="cloud_instance_decommission_executed",
                triggered_by="system",
                before_state="expired",
                after_state="decommissioned",
                metadata={
                    "subscription_id": str(locked.id),
                    "resource_id": str(resource.id) if resource else None,
                },
            )
            processed += 1

    return processed


@shared_task(name="cloud_instances.ingest_monitoring_snapshots_placeholder")
def ingest_cloud_monitoring_snapshots_placeholder() -> int:
    resources = CloudInstanceResource.objects.exclude(power_state="deleted")
    ingested = 0
    for resource in resources:
        write_audit(
            order=None,
            actor=None,
            event_type="cloud_instance_monitoring_snapshot_ingested",
            triggered_by="system",
            before_state="",
            after_state="",
            metadata={
                "subscription_id": str(resource.subscription_id),
                "resource_id": str(resource.id),
                "source": "placeholder",
            },
        )
        ingested += 1
    return ingested
