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
    CloudInstanceResource,
    CloudProductFamily,
    CustomerCloudSubscription,
)
from apps.cloud_instances.provisioning_service import CloudProvisioningService

pytestmark = pytest.mark.django_db


@pytest.fixture
def customer(django_user_model):
    return django_user_model.objects.create_user(
        email="phase14-customer@example.com",
        password="Customer123!",
        first_name="Phase",
        last_name="FourteenCustomer",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def other_customer(django_user_model):
    return django_user_model.objects.create_user(
        email="phase14-other@example.com",
        password="Customer123!",
        first_name="Phase",
        last_name="FourteenOther",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def customer_client(customer) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=customer)
    return client


@pytest.fixture
def plans() -> dict[str, CloudInstancePlan]:
    family = CloudProductFamily.objects.create(
        code=CloudInstanceFamily.EVE_NG_PROFESSIONAL,
        display_name="EVE-NG Professional",
        description="EVE plans",
        is_active=True,
    )
    return {
        "small": CloudInstancePlan.objects.create(
            family=family,
            size=CloudInstanceSize.SMALL,
            billing_interval=CloudInstanceBillingInterval.MONTHLY,
            display_name="EVE Small Monthly",
            price_usd=Decimal("100.00"),
            currency="USD",
            stripe_price_id="price_phase14_small",
            vcpu=8,
            memory_gb=16,
            storage_gb=80,
            is_active=True,
        ),
        "medium": CloudInstancePlan.objects.create(
            family=family,
            size=CloudInstanceSize.MEDIUM,
            billing_interval=CloudInstanceBillingInterval.MONTHLY,
            display_name="EVE Medium Monthly",
            price_usd=Decimal("180.00"),
            currency="USD",
            stripe_price_id="price_phase14_medium",
            vcpu=16,
            memory_gb=32,
            storage_gb=160,
            is_active=True,
        ),
        "large": CloudInstancePlan.objects.create(
            family=family,
            size=CloudInstanceSize.LARGE,
            billing_interval=CloudInstanceBillingInterval.MONTHLY,
            display_name="EVE Large Monthly",
            price_usd=Decimal("220.00"),
            currency="USD",
            stripe_price_id="price_phase14_large",
            vcpu=20,
            memory_gb=64,
            storage_gb=200,
            is_active=True,
        ),
    }


def test_phase14_plan_listing_api(customer_client, plans):
    response = customer_client.get("/api/v1/cloud-instances/plans")
    assert response.status_code == 200
    ids = {row["id"] for row in response.json()}
    assert str(plans["small"].id) in ids


def test_phase14_customer_instance_isolation(customer_client, customer, other_customer, plans):
    own_sub = CustomerCloudSubscription.objects.create(customer=customer, plan=plans["small"], status=CloudInstanceStatus.READY)
    own_resource = CloudInstanceResource.objects.create(subscription=own_sub, instance_name="own")
    other_sub = CustomerCloudSubscription.objects.create(
        customer=other_customer,
        plan=plans["small"],
        status=CloudInstanceStatus.READY,
    )
    other_resource = CloudInstanceResource.objects.create(subscription=other_sub, instance_name="other")

    response = customer_client.get("/api/v1/cloud-instances/resources")
    assert response.status_code == 200
    ids = {row["id"] for row in response.json()}
    assert str(own_resource.id) in ids
    assert str(other_resource.id) not in ids


def test_phase14_checkout_session_creation(customer_client, plans, settings):
    settings.STRIPE_MOCK_MODE = True
    response = customer_client.post(
        "/api/v1/cloud-instances/checkout/session",
        {
            "plan_id": str(plans["small"].id),
            "success_url": "https://example.com/success",
            "cancel_url": "https://example.com/cancel",
        },
        format="json",
    )
    assert response.status_code == 201
    assert response.json()["stripe_session_id"].startswith("cs_test_")


def test_phase14_webhook_idempotency(customer, plans, settings):
    settings.STRIPE_MOCK_MODE = True
    subscription = CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=plans["small"],
        status=CloudInstanceStatus.PAYMENT_PENDING,
        stripe_subscription_id="sub_phase14_idem",
    )
    payload = {
        "id": "evt_phase14_idem",
        "type": "invoice.paid",
        "data": {"object": {"subscription": "sub_phase14_idem", "customer": "cus_phase14"}},
    }
    client = APIClient()
    first = client.post("/api/v1/cloud-instances/webhooks/stripe", payload, format="json")
    second = client.post("/api/v1/cloud-instances/webhooks/stripe", payload, format="json")
    assert first.status_code == 200
    assert second.status_code == 200
    assert second.json().get("duplicate") is True
    subscription.refresh_from_db()
    assert subscription.status == CloudInstanceStatus.PAYMENT_CONFIRMED


def test_phase14_subscription_activation_via_invoice_paid(customer, plans, settings):
    settings.STRIPE_MOCK_MODE = True
    subscription = CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=plans["small"],
        status=CloudInstanceStatus.PAYMENT_PENDING,
        stripe_subscription_id="sub_phase14_activate",
    )
    payload = {
        "id": "evt_phase14_activate",
        "type": "invoice.paid",
        "data": {
            "object": {
                "subscription": "sub_phase14_activate",
                "customer": "cus_phase14_activate",
                "lines": {"data": [{"period": {"start": 1700000000, "end": 1702592000}}]},
            }
        },
    }
    response = APIClient().post("/api/v1/cloud-instances/webhooks/stripe", payload, format="json")
    assert response.status_code == 200
    subscription.refresh_from_db()
    assert subscription.status == CloudInstanceStatus.PAYMENT_CONFIRMED
    assert subscription.expires_at is not None


def test_phase14_provisioning_idempotency(customer, plans):
    subscription = CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=plans["small"],
        status=CloudInstanceStatus.PAYMENT_CONFIRMED,
    )
    first = CloudProvisioningService().trigger_provisioning(subscription=subscription, idempotency_key="phase14-prov")
    second = CloudProvisioningService().trigger_provisioning(subscription=subscription, idempotency_key="phase14-prov")
    assert first.id == second.id


def test_phase14_expiry_warning_logic(customer_client, customer, plans):
    CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=plans["small"],
        status=CloudInstanceStatus.PAYMENT_CONFIRMED,
        expires_at=timezone.now() + timedelta(days=3),
        billing_period_end=timezone.now() + timedelta(days=3),
    )
    response = customer_client.get("/api/v1/cloud-instances/subscriptions")
    assert response.status_code == 200
    row = response.json()[0]
    assert row["is_expiring_soon"] is True


def test_phase14_valid_upgrade_path(customer_client, customer, plans):
    subscription = CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=plans["small"],
        status=CloudInstanceStatus.READY,
    )
    response = customer_client.post(
        f"/api/v1/cloud-instances/subscriptions/{subscription.id}/upgrade",
        {"target_plan_id": str(plans["large"].id)},
        format="json",
    )
    assert response.status_code == 200
    subscription.refresh_from_db()
    assert subscription.plan_id == plans["large"].id


def test_phase14_invalid_upgrade_rejection(customer_client, customer, plans):
    subscription = CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=plans["medium"],
        status=CloudInstanceStatus.READY,
    )
    response = customer_client.post(
        f"/api/v1/cloud-instances/subscriptions/{subscription.id}/upgrade/preview",
        {"target_plan_id": str(plans["small"].id)},
        format="json",
    )
    assert response.status_code == 400
