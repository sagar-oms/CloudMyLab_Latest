from __future__ import annotations

from decimal import Decimal

import pytest
from django.core.management import call_command
from rest_framework.test import APIClient

from apps.accounts.models import UserRole
from apps.cloud_instances.constants import (
    CloudInstanceBillingInterval,
    CloudInstanceFamily,
    CloudInstanceSize,
)
from apps.cloud_instances.models import CloudInstancePlan, CloudProductFamily

pytestmark = pytest.mark.django_db


@pytest.fixture
def admin_user(django_user_model):
    return django_user_model.objects.create_user(
        email="cloud-admin@example.com",
        password="Admin123!",
        first_name="Cloud",
        last_name="Admin",
        role=UserRole.ADMIN,
        email_verified=True,
    )


@pytest.fixture
def customer_user(django_user_model):
    return django_user_model.objects.create_user(
        email="cloud-customer@example.com",
        password="Customer123!",
        first_name="Cloud",
        last_name="Customer",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def admin_client(admin_user) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=admin_user)
    return client


@pytest.fixture
def customer_client(customer_user) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=customer_user)
    return client


def test_admin_cloud_catalog_endpoints_require_admin(customer_client: APIClient) -> None:
    response = customer_client.get("/api/v1/admin/cloud-instances/families")

    assert response.status_code == 403


def test_admin_can_create_family_and_plan(admin_client: APIClient) -> None:
    family_response = admin_client.post(
        "/api/v1/admin/cloud-instances/families",
        {
            "code": CloudInstanceFamily.EVE_NG_PROFESSIONAL,
            "display_name": "EVE-NG Professional",
            "description": "EVE-NG hosted offerings",
            "is_active": True,
        },
        format="json",
    )
    assert family_response.status_code == 201
    family_id = family_response.json()["id"]

    plan_response = admin_client.post(
        "/api/v1/admin/cloud-instances/plans",
        {
            "family": family_id,
            "size": CloudInstanceSize.MEDIUM,
            "billing_interval": CloudInstanceBillingInterval.MONTHLY,
            "display_name": "EVE-NG Pro Medium Monthly",
            "description": "Monthly plan",
            "price_usd": "180.00",
            "currency": "USD",
            "stripe_price_id": None,
            "vcpu": 16,
            "memory_gb": 32,
            "storage_gb": 160,
            "is_active": True,
        },
        format="json",
    )
    assert plan_response.status_code == 201
    payload = plan_response.json()
    assert payload["display_name"] == "EVE-NG Pro Medium Monthly"
    assert payload["stripe_price_id"] is None


def test_admin_can_deactivate_plan_and_customer_default_listing_hides_it(
    admin_client: APIClient,
    customer_client: APIClient,
) -> None:
    family = CloudProductFamily.objects.create(
        code=CloudInstanceFamily.GNS3,
        display_name="GNS3",
        description="GNS3 family",
        is_active=True,
    )
    plan = CloudInstancePlan.objects.create(
        family=family,
        size=CloudInstanceSize.SMALL,
        billing_interval=CloudInstanceBillingInterval.MONTHLY,
        display_name="GNS3 Small Monthly",
        price_usd=Decimal("90.00"),
        vcpu=8,
        memory_gb=16,
        storage_gb=80,
        is_active=True,
    )

    deactivate = admin_client.patch(
        f"/api/v1/admin/cloud-instances/plans/{plan.id}",
        {"is_active": False},
        format="json",
    )
    assert deactivate.status_code == 200
    assert deactivate.json()["is_active"] is False

    customer_plans = customer_client.get("/api/v1/cloud-instances/plans")
    assert customer_plans.status_code == 200
    assert customer_plans.json() == []


def test_seed_cloud_instance_plans_creates_known_pricing_idempotently() -> None:
    call_command("seed_cloud_instance_plans")
    call_command("seed_cloud_instance_plans")

    eve_pro = CloudProductFamily.objects.get(code=CloudInstanceFamily.EVE_NG_PROFESSIONAL)
    gns3 = CloudProductFamily.objects.get(code=CloudInstanceFamily.GNS3)

    assert CloudInstancePlan.objects.filter(family=eve_pro).count() == 9
    assert CloudInstancePlan.objects.filter(family=gns3).count() == 3

    eve_monthly_small = CloudInstancePlan.objects.get(
        family=eve_pro,
        size=CloudInstanceSize.SMALL,
        billing_interval=CloudInstanceBillingInterval.MONTHLY,
    )
    assert eve_monthly_small.price_usd == Decimal("100.00")

    gns3_monthly_large = CloudInstancePlan.objects.get(
        family=gns3,
        size=CloudInstanceSize.LARGE,
        billing_interval=CloudInstanceBillingInterval.MONTHLY,
    )
    assert gns3_monthly_large.price_usd == Decimal("210.00")
