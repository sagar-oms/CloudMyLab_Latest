from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.audit.models import AuditLog
from apps.cloud_instances.constants import (
    CloudInstanceBillingInterval,
    CloudInstanceFamily,
    CloudInstanceSize,
    CloudInstanceStatus,
)
from apps.cloud_instances.models import (
    CloudInstancePlan,
    CloudInstanceResource,
    CloudProductFamily,
    CustomerCloudSubscription,
)
from apps.cloud_instances.tasks import (
    compute_cloud_expiry_statuses,
    execute_due_cloud_decommission_placeholders,
    ingest_cloud_monitoring_snapshots_placeholder,
    schedule_decommission_for_expired_cloud_instances,
    sync_cloud_stripe_subscription_statuses,
)

pytestmark = pytest.mark.django_db


@pytest.fixture
def customer(django_user_model):
    return django_user_model.objects.create_user(
        email="phase13-customer@example.com",
        password="Customer123!",
        first_name="Phase",
        last_name="Thirteen",
        email_verified=True,
    )


@pytest.fixture
def active_plan() -> CloudInstancePlan:
    family = CloudProductFamily.objects.create(
        code=CloudInstanceFamily.EVE_NG_PROFESSIONAL,
        display_name="EVE-NG Professional",
        description="EVE plans",
        is_active=True,
    )
    return CloudInstancePlan.objects.create(
        family=family,
        size=CloudInstanceSize.MEDIUM,
        billing_interval=CloudInstanceBillingInterval.MONTHLY,
        display_name="EVE Medium Monthly",
        price_usd=Decimal("180.00"),
        currency="USD",
        stripe_price_id="price_phase13",
        vcpu=16,
        memory_gb=32,
        storage_gb=160,
        is_active=True,
    )


def _make_subscription(*, customer, plan, status: str, expires_delta_days: int, stripe_id: str = ""):
    expires_at = timezone.now() + timedelta(days=expires_delta_days)
    return CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=plan,
        status=status,
        expires_at=expires_at,
        billing_period_end=expires_at,
        stripe_subscription_id=stripe_id,
    )


def test_compute_cloud_expiry_statuses_marks_expiring_and_expired(customer, active_plan):
    soon = _make_subscription(
        customer=customer,
        plan=active_plan,
        status=CloudInstanceStatus.READY,
        expires_delta_days=5,
    )
    past = _make_subscription(
        customer=customer,
        plan=active_plan,
        status=CloudInstanceStatus.READY,
        expires_delta_days=-1,
    )

    changed = compute_cloud_expiry_statuses()
    assert changed >= 2

    soon.refresh_from_db()
    past.refresh_from_db()
    assert soon.status == CloudInstanceStatus.EXPIRING_SOON
    assert past.status == CloudInstanceStatus.EXPIRED
    assert AuditLog.objects.filter(event_type="cloud_instance_expiry_status_computed").count() >= 2


def test_schedule_decommission_for_expired_is_idempotent(customer, active_plan):
    subscription = _make_subscription(
        customer=customer,
        plan=active_plan,
        status=CloudInstanceStatus.EXPIRED,
        expires_delta_days=-2,
    )

    first = schedule_decommission_for_expired_cloud_instances()
    second = schedule_decommission_for_expired_cloud_instances()

    subscription.refresh_from_db()
    assert first == 1
    assert second == 0
    assert subscription.decommission_scheduled_at is not None
    assert (
        AuditLog.objects.filter(
            event_type="cloud_instance_decommission_scheduled",
            metadata__subscription_id=str(subscription.id),
        ).count()
        == 1
    )


def test_execute_due_decommission_placeholder_is_idempotent(customer, active_plan):
    subscription = _make_subscription(
        customer=customer,
        plan=active_plan,
        status=CloudInstanceStatus.EXPIRED,
        expires_delta_days=-3,
    )
    subscription.decommission_scheduled_at = timezone.now() - timedelta(hours=1)
    subscription.save(update_fields=["decommission_scheduled_at", "updated_at"])
    resource = CloudInstanceResource.objects.create(subscription=subscription, instance_name="phase13-vm", power_state="running")

    first = execute_due_cloud_decommission_placeholders()
    second = execute_due_cloud_decommission_placeholders()

    subscription.refresh_from_db()
    resource.refresh_from_db()
    assert first == 1
    assert second == 0
    assert subscription.status == CloudInstanceStatus.DECOMMISSIONED
    assert resource.power_state == "deleted"
    assert (
        AuditLog.objects.filter(
            event_type="cloud_instance_decommission_executed",
            metadata__subscription_id=str(subscription.id),
        ).count()
        == 1
    )


def test_sync_cloud_stripe_subscription_statuses_is_safe_to_rerun(customer, active_plan):
    subscription = _make_subscription(
        customer=customer,
        plan=active_plan,
        status=CloudInstanceStatus.PAYMENT_CONFIRMED,
        expires_delta_days=15,
        stripe_id="sub_phase13_sync",
    )

    first = sync_cloud_stripe_subscription_statuses()
    second = sync_cloud_stripe_subscription_statuses()
    assert first == 1
    assert second == 1

    subscription.refresh_from_db()
    assert "last_stripe_sync_at" in subscription.metadata
    assert (
        AuditLog.objects.filter(
            event_type="cloud_instance_stripe_sync_checked",
            metadata__subscription_id=str(subscription.id),
        ).count()
        >= 2
    )


def test_ingest_monitoring_snapshots_placeholder_runs_safely(customer, active_plan):
    subscription = _make_subscription(
        customer=customer,
        plan=active_plan,
        status=CloudInstanceStatus.READY,
        expires_delta_days=4,
    )
    CloudInstanceResource.objects.create(subscription=subscription, instance_name="phase13-monitor", power_state="running")

    first = ingest_cloud_monitoring_snapshots_placeholder()
    second = ingest_cloud_monitoring_snapshots_placeholder()

    assert first == 1
    assert second == 1
    assert AuditLog.objects.filter(event_type="cloud_instance_monitoring_snapshot_ingested").count() >= 2
