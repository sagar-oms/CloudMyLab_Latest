from __future__ import annotations

from datetime import UTC, datetime
from decimal import Decimal

import pytest
from rest_framework.test import APIClient

from apps.accounts.models import UserRole
from apps.audit.models import AuditLog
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

pytestmark = pytest.mark.django_db


@pytest.fixture
def customer(django_user_model):
    return django_user_model.objects.create_user(
        email="phase9-customer@example.com",
        password="Customer123!",
        first_name="Phase",
        last_name="Nine",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def other_customer(django_user_model):
    return django_user_model.objects.create_user(
        email="phase9-other@example.com",
        password="Customer123!",
        first_name="Phase",
        last_name="NineOther",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def admin_user(django_user_model):
    return django_user_model.objects.create_user(
        email="phase9-admin@example.com",
        password="Admin123!",
        first_name="Phase",
        last_name="NineAdmin",
        role=UserRole.ADMIN,
        email_verified=True,
        is_staff=True,
    )


@pytest.fixture
def customer_client(customer) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=customer)
    return client


@pytest.fixture
def admin_client(admin_user) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=admin_user)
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


def _make_resource(*, customer, plan, power_state: str) -> CloudInstanceResource:
    subscription = CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=plan,
        status=CloudInstanceStatus.READY,
    )
    return CloudInstanceResource.objects.create(
        subscription=subscription,
        instance_name=f"phase9-{power_state}",
        openstack_instance_id=f"os-{power_state}",
        private_ip="10.10.0.30",
        vcpu=16,
        memory_gb=32,
        storage_gb=160,
        access_mode=CloudInstanceAccessMode.WEB_RDP,
        jump_host_details={"url": "https://webrdp.example.com"},
        inuvika_username="phase9-user",
        credential_reference="vault://cloud/p9",
        power_state=power_state,
        provisioned_at=datetime.now(tz=UTC),
    )


def test_customer_owner_can_start_instance_and_action_is_audited(customer_client, customer, active_plan):
    resource = _make_resource(customer=customer, plan=active_plan, power_state="stopped")

    response = customer_client.post(f"/api/v1/cloud-instances/resources/{resource.id}/power/start", {}, format="json")
    assert response.status_code == 200
    payload = response.json()
    assert payload["resource_id"] == str(resource.id)
    assert payload["power_state"] == "running"
    assert payload["action"] == "start"

    resource.refresh_from_db()
    assert resource.power_state == "running"

    audit = AuditLog.objects.filter(event_type="cloud_instance_power_started", actor=customer).first()
    assert audit is not None
    assert audit.metadata["resource_id"] == str(resource.id)


def test_power_action_rejects_invalid_transition(customer_client, customer, active_plan):
    resource = _make_resource(customer=customer, plan=active_plan, power_state="stopped")

    response = customer_client.post(f"/api/v1/cloud-instances/resources/{resource.id}/power/stop", {}, format="json")
    assert response.status_code == 400
    assert "Cannot stop instance" in response.json()["detail"]


def test_customer_cannot_control_another_customer_resource(customer_client, other_customer, active_plan):
    resource = _make_resource(customer=other_customer, plan=active_plan, power_state="running")
    response = customer_client.post(f"/api/v1/cloud-instances/resources/{resource.id}/power/stop", {}, format="json")
    assert response.status_code == 404


def test_admin_can_stop_any_instance_and_action_is_audited(admin_client, admin_user, customer, active_plan):
    resource = _make_resource(customer=customer, plan=active_plan, power_state="running")

    response = admin_client.post(f"/api/v1/cloud-instances/resources/{resource.id}/power/stop", {}, format="json")
    assert response.status_code == 200
    payload = response.json()
    assert payload["power_state"] == "stopped"
    assert payload["action"] == "stop"

    resource.refresh_from_db()
    assert resource.power_state == "stopped"

    audit = AuditLog.objects.filter(event_type="cloud_instance_power_stopped", actor=admin_user).first()
    assert audit is not None
    assert audit.metadata["resource_id"] == str(resource.id)
