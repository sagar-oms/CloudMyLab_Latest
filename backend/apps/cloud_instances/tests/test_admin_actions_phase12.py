from __future__ import annotations

from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import UserRole
from apps.audit.helpers import write_audit
from apps.audit.models import AuditLog
from apps.cloud_instances.constants import (
    CloudInstanceBillingInterval,
    CloudInstanceFamily,
    CloudInstanceSize,
    CloudInstanceStatus,
)
from apps.cloud_instances.models import (
    CloudDeploymentRecord,
    CloudDeploymentStatus,
    CloudInstanceAccessMode,
    CloudInstancePlan,
    CloudInstanceResource,
    CloudProductFamily,
    CloudSubscriptionPlanChange,
    CustomerCloudSubscription,
)

pytestmark = pytest.mark.django_db


@pytest.fixture
def admin_user(django_user_model):
    return django_user_model.objects.create_user(
        email="phase12-admin@example.com",
        password="Admin123!",
        first_name="Phase",
        last_name="TwelveAdmin",
        role=UserRole.ADMIN,
        email_verified=True,
        is_staff=True,
    )


@pytest.fixture
def customer(django_user_model):
    return django_user_model.objects.create_user(
        email="phase12-customer@example.com",
        password="Customer123!",
        first_name="Phase",
        last_name="TwelveCustomer",
        role=UserRole.CUSTOMER,
        email_verified=True,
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
            stripe_price_id="price_small",
            vcpu=8,
            memory_gb=16,
            storage_gb=80,
            is_active=True,
        ),
        "large": CloudInstancePlan.objects.create(
            family=family,
            size=CloudInstanceSize.LARGE,
            billing_interval=CloudInstanceBillingInterval.MONTHLY,
            display_name="EVE Large Monthly",
            price_usd=Decimal("220.00"),
            currency="USD",
            stripe_price_id="price_large",
            vcpu=20,
            memory_gb=64,
            storage_gb=200,
            is_active=True,
        ),
    }


def _create_resource(*, customer, plan, power_state: str = "running"):
    subscription = CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=plan,
        status=CloudInstanceStatus.READY,
        expires_at=timezone.now() + timedelta(days=10),
        billing_period_end=timezone.now() + timedelta(days=10),
    )
    resource = CloudInstanceResource.objects.create(
        subscription=subscription,
        instance_name="phase12-instance",
        openstack_instance_id="os-phase12",
        private_ip="10.10.0.40",
        vcpu=plan.vcpu,
        memory_gb=plan.memory_gb,
        storage_gb=plan.storage_gb,
        access_mode=CloudInstanceAccessMode.WEB_RDP,
        jump_host_details={"url": "https://webrdp.example.com/session/phase12"},
        inuvika_username="phase12-user",
        credential_reference="vault://cloud/phase12",
        power_state=power_state,
        provisioned_at=datetime.now(tz=UTC),
    )
    return subscription, resource


def test_admin_can_list_instances(admin_client, customer, plans):
    subscription, resource = _create_resource(customer=customer, plan=plans["small"])
    response = admin_client.get("/api/v1/admin/cloud-instances/instances")
    assert response.status_code == 200
    payload = response.json()
    row = next(item for item in payload if item["resource_id"] == str(resource.id))
    assert row["subscription_id"] == str(subscription.id)
    assert row["customer_email"] == customer.email
    assert row["power_state"] == "running"


def test_admin_force_stop_updates_power_state_and_writes_audit(admin_client, admin_user, customer, plans):
    _, resource = _create_resource(customer=customer, plan=plans["small"], power_state="running")
    response = admin_client.post(
        f"/api/v1/admin/cloud-instances/resources/{resource.id}/force-stop",
        {"reason": "manual intervention"},
        format="json",
    )
    assert response.status_code == 200
    assert response.json()["power_state"] == "stopped"

    resource.refresh_from_db()
    assert resource.power_state == "stopped"
    audit = AuditLog.objects.filter(event_type="cloud_instance_admin_force_stop", actor=admin_user).first()
    assert audit is not None
    assert audit.metadata["resource_id"] == str(resource.id)


def test_admin_extend_subscription_updates_dates_and_writes_audit(admin_client, admin_user, customer, plans):
    subscription, _ = _create_resource(customer=customer, plan=plans["small"])
    old_expires = subscription.expires_at

    response = admin_client.post(
        f"/api/v1/admin/cloud-instances/subscriptions/{subscription.id}/extend",
        {"extend_days": 7, "reason": "goodwill"},
        format="json",
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["extended_by_days"] == 7

    subscription.refresh_from_db()
    assert subscription.expires_at > old_expires
    audit = AuditLog.objects.filter(event_type="cloud_instance_admin_extend_subscription", actor=admin_user).first()
    assert audit is not None


def test_admin_change_size_updates_plan_records_change_and_writes_audit(admin_client, admin_user, customer, plans):
    subscription, _ = _create_resource(customer=customer, plan=plans["small"])
    response = admin_client.post(
        f"/api/v1/admin/cloud-instances/subscriptions/{subscription.id}/change-size",
        {"target_plan_id": str(plans["large"].id), "reason": "customer requested upgrade"},
        format="json",
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["new_plan_id"] == str(plans["large"].id)

    subscription.refresh_from_db()
    assert subscription.plan_id == plans["large"].id
    assert CloudSubscriptionPlanChange.objects.filter(subscription=subscription).count() == 1
    audit = AuditLog.objects.filter(event_type="cloud_instance_admin_change_size", actor=admin_user).first()
    assert audit is not None


def test_admin_reinstall_requires_confirm_and_writes_deployment_and_audit(admin_client, admin_user, customer, plans):
    subscription, resource = _create_resource(customer=customer, plan=plans["small"])
    reject = admin_client.post(
        f"/api/v1/admin/cloud-instances/resources/{resource.id}/reinstall",
        {"reason": "reset"},
        format="json",
    )
    assert reject.status_code == 400

    accept = admin_client.post(
        f"/api/v1/admin/cloud-instances/resources/{resource.id}/reinstall",
        {"confirm": True, "reason": "reset"},
        format="json",
    )
    assert accept.status_code == 202

    deployment = CloudDeploymentRecord.objects.filter(subscription=subscription).first()
    assert deployment is not None
    assert deployment.status == CloudDeploymentStatus.PENDING
    audit = AuditLog.objects.filter(event_type="cloud_instance_admin_reinstall_requested", actor=admin_user).first()
    assert audit is not None


def test_admin_delete_requires_confirm_marks_decommissioned_and_writes_audit(admin_client, admin_user, customer, plans):
    subscription, resource = _create_resource(customer=customer, plan=plans["small"])
    reject = admin_client.post(f"/api/v1/admin/cloud-instances/resources/{resource.id}/delete", {}, format="json")
    assert reject.status_code == 400

    accept = admin_client.post(
        f"/api/v1/admin/cloud-instances/resources/{resource.id}/delete",
        {"confirm": True, "reason": "abuse"},
        format="json",
    )
    assert accept.status_code == 202

    subscription.refresh_from_db()
    resource.refresh_from_db()
    assert subscription.status == CloudInstanceStatus.DECOMMISSIONED
    assert resource.power_state == "deleted"
    audit = AuditLog.objects.filter(event_type="cloud_instance_admin_delete", actor=admin_user).first()
    assert audit is not None


def test_admin_observability_endpoints_for_deployments_audit_and_logs(admin_client, admin_user, customer, plans):
    subscription, resource = _create_resource(customer=customer, plan=plans["small"])
    CloudDeploymentRecord.objects.create(
        subscription=subscription,
        resource=resource,
        status=CloudDeploymentStatus.SUCCESS,
        provider="openstack",
        triggered_by="system",
        request_payload={"k": "v"},
        response_payload={"job": 1},
        started_at=timezone.now() - timedelta(minutes=5),
        completed_at=timezone.now() - timedelta(minutes=3),
    )
    write_audit(
        order=None,
        actor=admin_user,
        event_type="cloud_instance_admin_custom_note",
        triggered_by="admin",
        before_state="",
        after_state="",
        metadata={"subscription_id": str(subscription.id), "resource_id": str(resource.id)},
    )

    dep_response = admin_client.get(f"/api/v1/admin/cloud-instances/subscriptions/{subscription.id}/deployments")
    assert dep_response.status_code == 200
    assert len(dep_response.json()) >= 1

    audit_response = admin_client.get(f"/api/v1/admin/cloud-instances/subscriptions/{subscription.id}/audit")
    assert audit_response.status_code == 200
    assert any(item["event_type"] == "cloud_instance_admin_custom_note" for item in audit_response.json())

    logs_response = admin_client.get(f"/api/v1/admin/cloud-instances/resources/{resource.id}/logs")
    assert logs_response.status_code == 200
    logs_payload = logs_response.json()
    assert logs_payload["resource_id"] == str(resource.id)
    assert logs_payload["source"] == "placeholder"


def test_customer_cannot_access_admin_instance_actions(customer_client, customer, plans):
    _, resource = _create_resource(customer=customer, plan=plans["small"])
    response = customer_client.post(f"/api/v1/admin/cloud-instances/resources/{resource.id}/force-stop", {}, format="json")
    assert response.status_code == 403
