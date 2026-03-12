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
    CloudInstanceAccessMode,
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
        email="phase8-customer@example.com",
        password="Customer123!",
        first_name="Phase",
        last_name="Eight",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def other_customer(django_user_model):
    return django_user_model.objects.create_user(
        email="phase8-other@example.com",
        password="Customer123!",
        first_name="Phase",
        last_name="EightOther",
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


@pytest.fixture
def confirmed_subscription(customer, active_plan) -> CustomerCloudSubscription:
    return CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=active_plan,
        status=CloudInstanceStatus.PAYMENT_CONFIRMED,
    )


def test_provisioning_success_creates_instance_resource_with_access_details(confirmed_subscription):
    class SuccessAdapter:
        def provision(self, *, subscription, deployment):
            return {
                "success": True,
                "external_request_id": "phase8-req-1",
                "request_payload": {},
                "response_payload": {},
                "resource": {
                    "instance_name": "cml-phase8-vm",
                    "openstack_instance_id": "os-inst-123",
                    "private_ip": "10.10.0.15",
                    "vcpu": 16,
                    "memory_gb": 32,
                    "storage_gb": 160,
                    "access_mode": CloudInstanceAccessMode.JUMP_HOST,
                    "jump_host_details": {"host": "jump.example.com", "port": 3389},
                    "inuvika_username": "phase8-user",
                    "credential_reference": "vault://cloud/phase8/cred1",
                    "power_state": "running",
                    "provisioned_at": datetime(2026, 3, 12, 16, 0, tzinfo=UTC),
                },
            }

    deployment = CloudProvisioningService(adapter=SuccessAdapter()).trigger_provisioning(
        subscription=confirmed_subscription,
        idempotency_key="phase8-success-1",
    )
    deployment.refresh_from_db()
    confirmed_subscription.refresh_from_db()

    resource = CloudInstanceResource.objects.get(subscription=confirmed_subscription)
    assert confirmed_subscription.status == CloudInstanceStatus.READY
    assert resource.instance_name == "cml-phase8-vm"
    assert resource.openstack_instance_id == "os-inst-123"
    assert str(resource.private_ip) == "10.10.0.15"
    assert resource.access_mode == CloudInstanceAccessMode.JUMP_HOST
    assert resource.inuvika_username == "phase8-user"
    assert resource.credential_reference == "vault://cloud/phase8/cred1"


def test_access_details_endpoint_returns_only_owner_resource(customer_client, confirmed_subscription, other_customer, active_plan):
    resource = CloudInstanceResource.objects.create(
        subscription=confirmed_subscription,
        instance_name="cml-access-1",
        openstack_instance_id="os-inst-access",
        private_ip="10.10.0.20",
        vcpu=16,
        memory_gb=32,
        storage_gb=160,
        access_mode=CloudInstanceAccessMode.WEB_RDP,
        jump_host_details={"url": "https://webrdp.example.com/session/abc"},
        inuvika_username="access-user",
        credential_reference="vault://cloud/cred",
        power_state="running",
        provisioned_at=datetime.now(tz=UTC),
    )
    other_subscription = CustomerCloudSubscription.objects.create(
        customer=other_customer,
        plan=active_plan,
        status=CloudInstanceStatus.READY,
    )
    other_resource = CloudInstanceResource.objects.create(
        subscription=other_subscription,
        instance_name="other-access",
    )

    own_response = customer_client.get(f"/api/v1/cloud-instances/resources/{resource.id}/access")
    assert own_response.status_code == 200
    own_payload = own_response.json()
    assert own_payload["resource_id"] == str(resource.id)
    assert own_payload["access_mode"] == CloudInstanceAccessMode.WEB_RDP
    assert own_payload["has_credentials"] is True
    assert "credential_reference" not in own_payload

    forbidden_response = customer_client.get(f"/api/v1/cloud-instances/resources/{other_resource.id}/access")
    assert forbidden_response.status_code == 404


def test_metrics_placeholder_endpoint_returns_stable_shape(customer_client, confirmed_subscription):
    resource = CloudInstanceResource.objects.create(
        subscription=confirmed_subscription,
        instance_name="cml-metrics-1",
    )

    response = customer_client.get(f"/api/v1/cloud-instances/resources/{resource.id}/metrics")
    assert response.status_code == 200
    payload = response.json()
    assert payload["resource_id"] == str(resource.id)
    assert payload["source"] == "placeholder"
    assert payload["cpu_usage_percent"] is None
    assert payload["memory_usage_percent"] is None
    assert payload["storage_usage_percent"] is None
    assert payload["network_rx_kbps"] is None
    assert payload["network_tx_kbps"] is None
    assert payload["collected_at"] is None
