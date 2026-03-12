from __future__ import annotations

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
        email="phase5-customer@example.com",
        password="Customer123!",
        first_name="Phase",
        last_name="Five",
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


def test_cloud_subscription_checkout_creates_pending_record_and_session(
    settings,
    customer_client: APIClient,
    active_plan: CloudInstancePlan,
):
    settings.STRIPE_MOCK_MODE = True

    response = customer_client.post(
        "/api/v1/cloud-instances/checkout/session",
        {
            "plan_id": str(active_plan.id),
            "success_url": "https://example.com/cloud/success",
            "cancel_url": "https://example.com/cloud/cancel",
        },
        format="json",
    )

    assert response.status_code == 201
    payload = response.json()
    assert payload["checkout_url"].startswith("https://example.com/cloud/success")
    assert payload["stripe_session_id"].startswith("cs_test_")

    sub = CustomerCloudSubscription.objects.get(id=payload["subscription_id"])
    assert sub.status == CloudInstanceStatus.PAYMENT_PENDING
    assert sub.plan_id == active_plan.id
    assert sub.stripe_checkout_session_id == payload["stripe_session_id"]


def test_cloud_subscription_webhook_checkout_completed_maps_stripe_ids(settings, customer, active_plan):
    settings.STRIPE_MOCK_MODE = True
    subscription = CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=active_plan,
        status=CloudInstanceStatus.PAYMENT_PENDING,
    )

    client = APIClient()
    payload = {
        "id": "evt_cloud_checkout_1",
        "type": "checkout.session.completed",
        "data": {
            "object": {
                "id": "cs_cloud_1",
                "customer": "cus_cloud_1",
                "subscription": "sub_cloud_1",
                "metadata": {
                    "payment_scope": "cloud_instance",
                    "internal_subscription_id": str(subscription.id),
                },
            }
        },
    }

    response = client.post("/api/v1/cloud-instances/webhooks/stripe", payload, format="json")

    assert response.status_code == 200
    subscription.refresh_from_db()
    assert subscription.stripe_customer_id == "cus_cloud_1"
    assert subscription.stripe_subscription_id == "sub_cloud_1"
    assert subscription.stripe_checkout_session_id == "cs_cloud_1"


def test_cloud_subscription_webhook_invoice_paid_and_failed_updates_status(settings, customer, active_plan):
    settings.STRIPE_MOCK_MODE = True
    subscription = CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=active_plan,
        status=CloudInstanceStatus.PAYMENT_PENDING,
        stripe_subscription_id="sub_cloud_2",
        stripe_customer_id="cus_cloud_2",
    )

    client = APIClient()
    paid_event = {
        "id": "evt_cloud_invoice_paid_1",
        "type": "invoice.paid",
        "data": {
            "object": {
                "id": "in_cloud_1",
                "customer": "cus_cloud_2",
                "subscription": "sub_cloud_2",
            }
        },
    }
    failed_event = {
        "id": "evt_cloud_invoice_failed_1",
        "type": "invoice.payment_failed",
        "data": {
            "object": {
                "id": "in_cloud_2",
                "customer": "cus_cloud_2",
                "subscription": "sub_cloud_2",
            }
        },
    }

    paid_response = client.post("/api/v1/cloud-instances/webhooks/stripe", paid_event, format="json")
    assert paid_response.status_code == 200

    subscription.refresh_from_db()
    assert subscription.status == CloudInstanceStatus.PAYMENT_CONFIRMED

    failed_response = client.post("/api/v1/cloud-instances/webhooks/stripe", failed_event, format="json")
    assert failed_response.status_code == 200

    subscription.refresh_from_db()
    assert subscription.status == CloudInstanceStatus.ERROR


def test_cloud_subscription_webhook_subscription_updated_and_deleted(settings, customer, active_plan):
    settings.STRIPE_MOCK_MODE = True
    subscription = CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=active_plan,
        status=CloudInstanceStatus.PAYMENT_CONFIRMED,
        stripe_subscription_id="sub_cloud_3",
        stripe_customer_id="cus_cloud_3",
    )

    client = APIClient()
    updated_event = {
        "id": "evt_cloud_sub_updated_1",
        "type": "customer.subscription.updated",
        "data": {
            "object": {
                "id": "sub_cloud_3",
                "customer": "cus_cloud_3",
                "cancel_at_period_end": True,
                "current_period_start": 1700000000,
                "current_period_end": 1702592000,
            }
        },
    }
    deleted_event = {
        "id": "evt_cloud_sub_deleted_1",
        "type": "customer.subscription.deleted",
        "data": {
            "object": {
                "id": "sub_cloud_3",
                "customer": "cus_cloud_3",
            }
        },
    }

    updated_response = client.post("/api/v1/cloud-instances/webhooks/stripe", updated_event, format="json")
    assert updated_response.status_code == 200

    subscription.refresh_from_db()
    assert subscription.cancel_at_period_end is True
    assert subscription.billing_period_start is not None
    assert subscription.billing_period_end is not None

    deleted_response = client.post("/api/v1/cloud-instances/webhooks/stripe", deleted_event, format="json")
    assert deleted_response.status_code == 200

    subscription.refresh_from_db()
    assert subscription.status == CloudInstanceStatus.EXPIRED


def test_cloud_subscription_webhook_is_idempotent(settings, customer, active_plan):
    settings.STRIPE_MOCK_MODE = True
    subscription = CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=active_plan,
        status=CloudInstanceStatus.PAYMENT_PENDING,
        stripe_subscription_id="sub_cloud_4",
    )

    client = APIClient()
    event = {
        "id": "evt_cloud_idempotent_1",
        "type": "invoice.paid",
        "data": {
            "object": {
                "id": "in_cloud_idempotent",
                "customer": "cus_cloud_4",
                "subscription": "sub_cloud_4",
            }
        },
    }

    first = client.post("/api/v1/cloud-instances/webhooks/stripe", event, format="json")
    second = client.post("/api/v1/cloud-instances/webhooks/stripe", event, format="json")

    assert first.status_code == 200
    assert second.status_code == 200
    assert second.json().get("duplicate") is True

    from apps.cloud_instances.models import CloudStripeWebhookLog

    assert CloudStripeWebhookLog.objects.filter(stripe_event_id="evt_cloud_idempotent_1").count() == 1
    subscription.refresh_from_db()
    assert subscription.status == CloudInstanceStatus.PAYMENT_CONFIRMED
