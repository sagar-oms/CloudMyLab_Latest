from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import UserRole
from apps.cloud_instances.constants import (
    CloudInstanceBillingInterval,
    CloudInstanceFamily,
    CloudInstanceSize,
    CloudInstanceStatus,
)
from apps.cloud_instances.models import (
    CloudInstancePlan,
    CloudProductFamily,
    CustomerCloudSubscription,
)

pytestmark = pytest.mark.django_db


@pytest.fixture
def customer(django_user_model):
    return django_user_model.objects.create_user(
        email="phase10-customer@example.com",
        password="Customer123!",
        first_name="Phase",
        last_name="Ten",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def other_customer(django_user_model):
    return django_user_model.objects.create_user(
        email="phase10-other@example.com",
        password="Customer123!",
        first_name="Phase",
        last_name="TenOther",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def customer_client(customer) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=customer)
    return client


@pytest.fixture
def active_plan() -> CloudInstancePlan:
    family = CloudProductFamily.objects.create(
        code=CloudInstanceFamily.EVE_NG_PROFESSIONAL,
        display_name="EVE-NG Professional",
        description="EVE-NG plans",
        is_active=True,
    )
    return CloudInstancePlan.objects.create(
        family=family,
        size=CloudInstanceSize.MEDIUM,
        billing_interval=CloudInstanceBillingInterval.MONTHLY,
        display_name="EVE-NG Pro Medium Monthly",
        price_usd=Decimal("180.00"),
        currency="USD",
        stripe_price_id=None,
        vcpu=16,
        memory_gb=32,
        storage_gb=160,
        is_active=True,
    )


def _create_subscription(*, customer, plan, status: str, expires_in_days: int | None = None) -> CustomerCloudSubscription:
    expires_at = None
    if expires_in_days is not None:
        expires_at = timezone.now() + timedelta(days=expires_in_days)
    return CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=plan,
        status=status,
        expires_at=expires_at,
        billing_period_end=expires_at,
    )


def test_subscription_list_marks_expiring_soon_within_7_days(customer_client, customer, active_plan):
    sub = _create_subscription(
        customer=customer,
        plan=active_plan,
        status=CloudInstanceStatus.PAYMENT_CONFIRMED,
        expires_in_days=6,
    )

    response = customer_client.get("/api/v1/cloud-instances/subscriptions")
    assert response.status_code == 200
    payload = response.json()
    row = next(item for item in payload if item["id"] == str(sub.id))
    assert row["is_expiring_soon"] is True
    assert row["is_expired"] is False
    assert row["display_status"] == CloudInstanceStatus.EXPIRING_SOON
    assert 0 <= row["days_until_expiry"] <= 7


def test_cancel_subscription_sets_cancel_at_period_end_and_decommission_schedule(customer_client, customer, active_plan):
    sub = _create_subscription(
        customer=customer,
        plan=active_plan,
        status=CloudInstanceStatus.PAYMENT_CONFIRMED,
        expires_in_days=10,
    )

    response = customer_client.post(f"/api/v1/cloud-instances/subscriptions/{sub.id}/cancel", {}, format="json")
    assert response.status_code == 200
    payload = response.json()
    assert payload["cancel_at_period_end"] is True
    assert payload["decommission_scheduled_at"] is not None

    sub.refresh_from_db()
    assert sub.cancel_at_period_end is True
    assert sub.decommission_scheduled_at is not None


def test_renew_subscription_clears_cancel_schedule(customer_client, customer, active_plan):
    sub = _create_subscription(
        customer=customer,
        plan=active_plan,
        status=CloudInstanceStatus.PAYMENT_CONFIRMED,
        expires_in_days=10,
    )
    sub.cancel_at_period_end = True
    sub.decommission_scheduled_at = timezone.now() + timedelta(days=10)
    sub.save(update_fields=["cancel_at_period_end", "decommission_scheduled_at", "updated_at"])

    response = customer_client.post(f"/api/v1/cloud-instances/subscriptions/{sub.id}/renew", {}, format="json")
    assert response.status_code == 200
    payload = response.json()
    assert payload["cancel_at_period_end"] is False
    assert payload["decommission_scheduled_at"] is None

    sub.refresh_from_db()
    assert sub.cancel_at_period_end is False
    assert sub.decommission_scheduled_at is None


def test_expired_subscription_representation_and_reactivate_placeholder(customer_client, customer, active_plan):
    sub = _create_subscription(
        customer=customer,
        plan=active_plan,
        status=CloudInstanceStatus.EXPIRED,
        expires_in_days=-1,
    )

    list_response = customer_client.get("/api/v1/cloud-instances/subscriptions")
    assert list_response.status_code == 200
    row = next(item for item in list_response.json() if item["id"] == str(sub.id))
    assert row["is_expired"] is True
    assert row["is_expiring_soon"] is False
    assert row["display_status"] == CloudInstanceStatus.EXPIRED

    renew_response = customer_client.post(f"/api/v1/cloud-instances/subscriptions/{sub.id}/renew", {}, format="json")
    assert renew_response.status_code == 202
    renew_payload = renew_response.json()
    assert renew_payload["reactivation_requested"] is True

    sub.refresh_from_db()
    assert sub.status == CloudInstanceStatus.EXPIRED
    assert bool(sub.metadata.get("reactivation_requested")) is True


def test_customer_cannot_manage_other_customer_subscription(customer_client, other_customer, active_plan):
    sub = _create_subscription(
        customer=other_customer,
        plan=active_plan,
        status=CloudInstanceStatus.PAYMENT_CONFIRMED,
        expires_in_days=5,
    )
    response = customer_client.post(f"/api/v1/cloud-instances/subscriptions/{sub.id}/cancel", {}, format="json")
    assert response.status_code == 404
