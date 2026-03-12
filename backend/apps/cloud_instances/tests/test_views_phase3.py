from __future__ import annotations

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

pytestmark = pytest.mark.django_db


@pytest.fixture
def customer(django_user_model):
    return django_user_model.objects.create_user(
        email="phase3-customer@example.com",
        password="Customer123!",
        first_name="Phase",
        last_name="Three",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def other_customer(django_user_model):
    return django_user_model.objects.create_user(
        email="phase3-other@example.com",
        password="Customer123!",
        first_name="Other",
        last_name="Customer",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def authed_client(customer) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=customer)
    return client


@pytest.fixture
def sample_catalog() -> dict:
    eve = CloudProductFamily.objects.create(
        code=CloudInstanceFamily.EVE_NG_PROFESSIONAL,
        display_name="EVE-NG Professional",
        description="EVE-NG family",
        is_active=True,
    )
    gns3 = CloudProductFamily.objects.create(
        code=CloudInstanceFamily.GNS3,
        display_name="GNS3",
        description="GNS3 family",
        is_active=True,
    )
    CloudProductFamily.objects.create(
        code=CloudInstanceFamily.CISCO_CML,
        display_name="Cisco CML",
        description="Inactive family",
        is_active=False,
    )

    eve_monthly = CloudInstancePlan.objects.create(
        family=eve,
        size=CloudInstanceSize.MEDIUM,
        billing_interval=CloudInstanceBillingInterval.MONTHLY,
        display_name="EVE-NG Pro Medium Monthly",
        price_usd=Decimal("180.00"),
        vcpu=16,
        memory_gb=32,
        storage_gb=160,
        is_active=True,
    )
    eve_yearly = CloudInstancePlan.objects.create(
        family=eve,
        size=CloudInstanceSize.MEDIUM,
        billing_interval=CloudInstanceBillingInterval.YEARLY,
        display_name="EVE-NG Pro Medium Yearly",
        price_usd=Decimal("1765.00"),
        vcpu=16,
        memory_gb=32,
        storage_gb=160,
        is_active=True,
    )
    gns3_monthly = CloudInstancePlan.objects.create(
        family=gns3,
        size=CloudInstanceSize.SMALL,
        billing_interval=CloudInstanceBillingInterval.MONTHLY,
        display_name="GNS3 Small Monthly",
        price_usd=Decimal("90.00"),
        vcpu=8,
        memory_gb=16,
        storage_gb=80,
        is_active=False,
    )

    return {
        "eve": eve,
        "gns3": gns3,
        "eve_monthly": eve_monthly,
        "eve_yearly": eve_yearly,
        "gns3_monthly": gns3_monthly,
    }


@pytest.fixture
def sample_subscriptions(customer, other_customer, sample_catalog: dict) -> dict:
    own_ready = CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=sample_catalog["eve_monthly"],
        status=CloudInstanceStatus.READY,
        billing_period_start=timezone.now(),
        billing_period_end=timezone.now(),
    )
    own_expired = CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=sample_catalog["eve_yearly"],
        status=CloudInstanceStatus.EXPIRED,
    )
    other_ready = CustomerCloudSubscription.objects.create(
        customer=other_customer,
        plan=sample_catalog["eve_monthly"],
        status=CloudInstanceStatus.READY,
    )

    own_resource = CloudInstanceResource.objects.create(
        subscription=own_ready,
        instance_name="phase3-own",
        access_mode="web_rdp",
        private_ip="10.9.0.11",
    )
    CloudInstanceResource.objects.create(
        subscription=other_ready,
        instance_name="phase3-other",
        access_mode="web_rdp",
        private_ip="10.9.0.12",
    )

    return {
        "own_ready": own_ready,
        "own_expired": own_expired,
        "other_ready": other_ready,
        "own_resource": own_resource,
    }


def test_cloud_instance_endpoints_require_authentication(sample_catalog: dict) -> None:
    client = APIClient()

    response = client.get("/api/v1/cloud-instances/families")

    assert response.status_code == 401


def test_list_families_returns_active_by_default(authed_client: APIClient, sample_catalog: dict) -> None:
    response = authed_client.get("/api/v1/cloud-instances/families")

    assert response.status_code == 200
    payload = response.json()
    assert [item["code"] for item in payload] == [
        CloudInstanceFamily.EVE_NG_PROFESSIONAL,
        CloudInstanceFamily.GNS3,
    ]


def test_list_plans_supports_filters(authed_client: APIClient, sample_catalog: dict) -> None:
    response = authed_client.get(
        "/api/v1/cloud-instances/plans",
        {
            "family": CloudInstanceFamily.EVE_NG_PROFESSIONAL,
            "billing_interval": CloudInstanceBillingInterval.MONTHLY,
            "active": "true",
        },
    )

    assert response.status_code == 200
    payload = response.json()
    assert len(payload) == 1
    assert payload[0]["display_name"] == "EVE-NG Pro Medium Monthly"


def test_subscriptions_and_resources_are_isolated_to_current_user(
    authed_client: APIClient,
    sample_subscriptions: dict,
) -> None:
    subs_response = authed_client.get("/api/v1/cloud-instances/subscriptions")
    resources_response = authed_client.get("/api/v1/cloud-instances/resources")

    assert subs_response.status_code == 200
    assert resources_response.status_code == 200

    subs = subs_response.json()
    resources = resources_response.json()

    assert len(subs) == 2
    assert all(item["customer_id"] != str(sample_subscriptions["other_ready"].customer_id) for item in subs)
    assert len(resources) == 1
    assert resources[0]["instance_name"] == "phase3-own"


def test_subscriptions_active_filter_excludes_expired(
    authed_client: APIClient,
    sample_subscriptions: dict,
) -> None:
    response = authed_client.get("/api/v1/cloud-instances/subscriptions", {"active": "true"})

    assert response.status_code == 200
    payload = response.json()
    assert len(payload) == 1
    assert payload[0]["status"] == CloudInstanceStatus.READY


def test_cloud_instance_detail_is_owner_scoped(
    authed_client: APIClient,
    sample_subscriptions: dict,
) -> None:
    detail_ok = authed_client.get(f"/api/v1/cloud-instances/resources/{sample_subscriptions['own_resource'].id}")
    detail_missing = authed_client.get("/api/v1/cloud-instances/resources/ffffffff-ffff-ffff-ffff-ffffffffffff")

    assert detail_ok.status_code == 200
    assert detail_ok.json()["instance_name"] == "phase3-own"
    assert detail_missing.status_code == 404
