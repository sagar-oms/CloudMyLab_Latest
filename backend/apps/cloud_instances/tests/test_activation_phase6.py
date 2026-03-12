from __future__ import annotations

from datetime import UTC, datetime
from decimal import Decimal

import pytest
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
        email="phase6-customer@example.com",
        password="Customer123!",
        first_name="Phase",
        last_name="Six",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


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


def test_invoice_paid_persists_billing_period_and_expiry(settings, customer, active_plan):
    settings.STRIPE_MOCK_MODE = True
    subscription = CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=active_plan,
        status=CloudInstanceStatus.PAYMENT_PENDING,
        stripe_subscription_id="sub_phase6_1",
    )

    event = {
        "id": "evt_phase6_paid_1",
        "type": "invoice.paid",
        "data": {
            "object": {
                "id": "in_phase6_1",
                "customer": "cus_phase6_1",
                "subscription": "sub_phase6_1",
                "lines": {
                    "data": [
                        {
                            "period": {
                                "start": 1700000000,
                                "end": 1702592000,
                            }
                        }
                    ]
                },
            }
        },
    }

    response = APIClient().post("/api/v1/cloud-instances/webhooks/stripe", event, format="json")
    assert response.status_code == 200

    subscription.refresh_from_db()
    assert subscription.status == CloudInstanceStatus.PAYMENT_CONFIRMED
    assert subscription.billing_period_start == datetime.fromtimestamp(1700000000, tz=UTC)
    assert subscription.billing_period_end == datetime.fromtimestamp(1702592000, tz=UTC)
    assert subscription.expires_at == datetime.fromtimestamp(1702592000, tz=UTC)


def test_subscription_updated_sets_cancel_and_decommission_schedule(settings, customer, active_plan):
    settings.STRIPE_MOCK_MODE = True
    subscription = CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=active_plan,
        status=CloudInstanceStatus.PAYMENT_CONFIRMED,
        stripe_subscription_id="sub_phase6_2",
    )

    event = {
        "id": "evt_phase6_updated_1",
        "type": "customer.subscription.updated",
        "data": {
            "object": {
                "id": "sub_phase6_2",
                "customer": "cus_phase6_2",
                "cancel_at_period_end": True,
                "current_period_start": 1700000000,
                "current_period_end": 1702592000,
            }
        },
    }

    response = APIClient().post("/api/v1/cloud-instances/webhooks/stripe", event, format="json")
    assert response.status_code == 200

    subscription.refresh_from_db()
    expected_end = datetime.fromtimestamp(1702592000, tz=UTC)
    assert subscription.cancel_at_period_end is True
    assert subscription.expires_at == expected_end
    assert subscription.decommission_scheduled_at == expected_end


def test_subscription_updated_uncancel_clears_decommission_schedule(settings, customer, active_plan):
    settings.STRIPE_MOCK_MODE = True
    subscription = CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=active_plan,
        status=CloudInstanceStatus.PAYMENT_CONFIRMED,
        stripe_subscription_id="sub_phase6_3",
        cancel_at_period_end=True,
        decommission_scheduled_at=datetime.fromtimestamp(1702592000, tz=UTC),
    )

    event = {
        "id": "evt_phase6_updated_2",
        "type": "customer.subscription.updated",
        "data": {
            "object": {
                "id": "sub_phase6_3",
                "customer": "cus_phase6_3",
                "cancel_at_period_end": False,
                "current_period_start": 1700000000,
                "current_period_end": 1705184000,
            }
        },
    }

    response = APIClient().post("/api/v1/cloud-instances/webhooks/stripe", event, format="json")
    assert response.status_code == 200

    subscription.refresh_from_db()
    assert subscription.cancel_at_period_end is False
    assert subscription.decommission_scheduled_at is None
    assert subscription.expires_at == datetime.fromtimestamp(1705184000, tz=UTC)


def test_subscription_deleted_marks_expired_and_schedules_decommission(settings, customer, active_plan):
    settings.STRIPE_MOCK_MODE = True
    subscription = CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=active_plan,
        status=CloudInstanceStatus.PAYMENT_CONFIRMED,
        stripe_subscription_id="sub_phase6_4",
    )

    event = {
        "id": "evt_phase6_deleted_1",
        "type": "customer.subscription.deleted",
        "data": {
            "object": {
                "id": "sub_phase6_4",
                "customer": "cus_phase6_4",
            }
        },
    }

    response = APIClient().post("/api/v1/cloud-instances/webhooks/stripe", event, format="json")
    assert response.status_code == 200

    subscription.refresh_from_db()
    assert subscription.status == CloudInstanceStatus.EXPIRED
    assert subscription.canceled_at is not None
    assert subscription.decommission_scheduled_at is not None
