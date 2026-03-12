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
    CloudSubscriptionPlanChange,
    CustomerCloudSubscription,
)

pytestmark = pytest.mark.django_db


@pytest.fixture
def customer(django_user_model):
    return django_user_model.objects.create_user(
        email="phase11-customer@example.com",
        password="Customer123!",
        first_name="Phase",
        last_name="Eleven",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def other_customer(django_user_model):
    return django_user_model.objects.create_user(
        email="phase11-other@example.com",
        password="Customer123!",
        first_name="Phase",
        last_name="ElevenOther",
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
    eve_family = CloudProductFamily.objects.create(
        code=CloudInstanceFamily.EVE_NG_PROFESSIONAL,
        display_name="EVE-NG Professional",
        description="EVE plans",
        is_active=True,
    )
    gns3_family = CloudProductFamily.objects.create(
        code=CloudInstanceFamily.GNS3,
        display_name="GNS3",
        description="GNS3 plans",
        is_active=True,
    )
    return {
        "eve_small": CloudInstancePlan.objects.create(
            family=eve_family,
            size=CloudInstanceSize.SMALL,
            billing_interval=CloudInstanceBillingInterval.MONTHLY,
            display_name="EVE Small Monthly",
            price_usd=Decimal("100.00"),
            currency="USD",
            stripe_price_id="price_eve_small",
            vcpu=8,
            memory_gb=16,
            storage_gb=80,
            is_active=True,
        ),
        "eve_medium": CloudInstancePlan.objects.create(
            family=eve_family,
            size=CloudInstanceSize.MEDIUM,
            billing_interval=CloudInstanceBillingInterval.MONTHLY,
            display_name="EVE Medium Monthly",
            price_usd=Decimal("180.00"),
            currency="USD",
            stripe_price_id="price_eve_medium",
            vcpu=16,
            memory_gb=32,
            storage_gb=160,
            is_active=True,
        ),
        "eve_large": CloudInstancePlan.objects.create(
            family=eve_family,
            size=CloudInstanceSize.LARGE,
            billing_interval=CloudInstanceBillingInterval.MONTHLY,
            display_name="EVE Large Monthly",
            price_usd=Decimal("220.00"),
            currency="USD",
            stripe_price_id="price_eve_large",
            vcpu=20,
            memory_gb=64,
            storage_gb=200,
            is_active=True,
        ),
        "gns3_large": CloudInstancePlan.objects.create(
            family=gns3_family,
            size=CloudInstanceSize.LARGE,
            billing_interval=CloudInstanceBillingInterval.MONTHLY,
            display_name="GNS3 Large Monthly",
            price_usd=Decimal("210.00"),
            currency="USD",
            stripe_price_id="price_gns3_large",
            vcpu=20,
            memory_gb=64,
            storage_gb=200,
            is_active=True,
        ),
    }


def test_upgrade_preview_returns_proration_quote(customer_client, customer, plans):
    subscription = CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=plans["eve_small"],
        status=CloudInstanceStatus.READY,
    )

    response = customer_client.post(
        f"/api/v1/cloud-instances/subscriptions/{subscription.id}/upgrade/preview",
        {"target_plan_id": str(plans["eve_medium"].id)},
        format="json",
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["subscription_id"] == str(subscription.id)
    assert payload["current_plan_id"] == str(plans["eve_small"].id)
    assert payload["target_plan_id"] == str(plans["eve_medium"].id)
    assert payload["proration_charge_usd"] == "40.00"
    assert payload["upgrade_allowed"] is True


def test_upgrade_preview_rejects_downgrade(customer_client, customer, plans):
    subscription = CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=plans["eve_medium"],
        status=CloudInstanceStatus.READY,
    )

    response = customer_client.post(
        f"/api/v1/cloud-instances/subscriptions/{subscription.id}/upgrade/preview",
        {"target_plan_id": str(plans["eve_small"].id)},
        format="json",
    )
    assert response.status_code == 400
    assert "upgrade" in response.json()["detail"].lower()


def test_upgrade_preview_rejects_cross_family(customer_client, customer, plans):
    subscription = CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=plans["eve_small"],
        status=CloudInstanceStatus.READY,
    )
    response = customer_client.post(
        f"/api/v1/cloud-instances/subscriptions/{subscription.id}/upgrade/preview",
        {"target_plan_id": str(plans["gns3_large"].id)},
        format="json",
    )
    assert response.status_code == 400
    assert "family" in response.json()["detail"].lower()


def test_upgrade_confirm_updates_subscription_and_records_change(customer_client, customer, plans):
    subscription = CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=plans["eve_small"],
        status=CloudInstanceStatus.READY,
    )

    response = customer_client.post(
        f"/api/v1/cloud-instances/subscriptions/{subscription.id}/upgrade",
        {"target_plan_id": str(plans["eve_large"].id)},
        format="json",
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["subscription_id"] == str(subscription.id)
    assert payload["previous_plan_id"] == str(plans["eve_small"].id)
    assert payload["new_plan_id"] == str(plans["eve_large"].id)
    assert payload["proration_charge_usd"] == "60.00"

    subscription.refresh_from_db()
    assert subscription.plan_id == plans["eve_large"].id

    change = CloudSubscriptionPlanChange.objects.get(subscription=subscription)
    assert change.previous_plan_id == plans["eve_small"].id
    assert change.new_plan_id == plans["eve_large"].id
    assert change.proration_charge_usd == Decimal("60.00")


def test_customer_cannot_upgrade_other_customer_subscription(customer_client, other_customer, plans):
    subscription = CustomerCloudSubscription.objects.create(
        customer=other_customer,
        plan=plans["eve_small"],
        status=CloudInstanceStatus.READY,
    )
    response = customer_client.post(
        f"/api/v1/cloud-instances/subscriptions/{subscription.id}/upgrade/preview",
        {"target_plan_id": str(plans["eve_medium"].id)},
        format="json",
    )
    assert response.status_code == 404
