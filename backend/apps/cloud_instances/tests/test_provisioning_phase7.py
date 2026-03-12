from __future__ import annotations

from decimal import Decimal

import pytest

from apps.accounts.models import UserRole
from apps.cloud_instances.constants import (
    CloudInstanceBillingInterval,
    CloudInstanceFamily,
    CloudInstanceSize,
    CloudInstanceStatus,
)
from apps.cloud_instances.models import (
    CloudDeploymentRecord,
    CloudDeploymentStatus,
    CloudInstancePlan,
    CloudProductFamily,
    CustomerCloudSubscription,
)
from apps.cloud_instances.provisioning_service import CloudProvisioningService

pytestmark = pytest.mark.django_db


@pytest.fixture
def customer(django_user_model):
    return django_user_model.objects.create_user(
        email="phase7-customer@example.com",
        password="Customer123!",
        first_name="Phase",
        last_name="Seven",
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


@pytest.fixture
def confirmed_subscription(customer, active_plan) -> CustomerCloudSubscription:
    return CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=active_plan,
        status=CloudInstanceStatus.PAYMENT_CONFIRMED,
    )


def test_trigger_provisioning_success_creates_single_deployment_and_sets_ready(confirmed_subscription):
    class SuccessAdapter:
        def provision(self, *, subscription, deployment):
            db_subscription = CustomerCloudSubscription.objects.get(id=subscription.id)
            assert db_subscription.status == CloudInstanceStatus.PROVISIONING
            return {
                "success": True,
                "external_request_id": "mock-req-1",
                "request_payload": {"subscription_id": str(subscription.id)},
                "response_payload": {"job_id": "mock-job-1"},
            }

    service = CloudProvisioningService(adapter=SuccessAdapter())
    deployment = service.trigger_provisioning(subscription=confirmed_subscription, idempotency_key="phase7-success-1")

    deployment.refresh_from_db()
    confirmed_subscription.refresh_from_db()

    assert deployment.status == CloudDeploymentStatus.SUCCESS
    assert deployment.external_request_id == "mock-req-1"
    assert confirmed_subscription.status == CloudInstanceStatus.READY
    assert CloudDeploymentRecord.objects.filter(subscription=confirmed_subscription).count() == 1


def test_trigger_provisioning_is_idempotent_for_same_key(confirmed_subscription):
    class CountingAdapter:
        def __init__(self):
            self.calls = 0

        def provision(self, *, subscription, deployment):
            self.calls += 1
            return {
                "success": True,
                "external_request_id": "mock-req-2",
                "request_payload": {},
                "response_payload": {},
            }

    adapter = CountingAdapter()
    service = CloudProvisioningService(adapter=adapter)
    first = service.trigger_provisioning(subscription=confirmed_subscription, idempotency_key="phase7-idempotent-1")
    second = service.trigger_provisioning(subscription=confirmed_subscription, idempotency_key="phase7-idempotent-1")

    assert first.id == second.id
    assert adapter.calls == 1
    assert CloudDeploymentRecord.objects.filter(subscription=confirmed_subscription).count() == 1


def test_trigger_provisioning_failure_sets_error(confirmed_subscription):
    class FailureAdapter:
        def provision(self, *, subscription, deployment):
            return {
                "success": False,
                "external_request_id": "mock-req-3",
                "request_payload": {"subscription_id": str(subscription.id)},
                "response_payload": {"message": "provider error"},
                "error_message": "Provider unavailable",
            }

    service = CloudProvisioningService(adapter=FailureAdapter())
    deployment = service.trigger_provisioning(subscription=confirmed_subscription, idempotency_key="phase7-failure-1")

    deployment.refresh_from_db()
    confirmed_subscription.refresh_from_db()

    assert deployment.status == CloudDeploymentStatus.FAILURE
    assert deployment.error_message == "Provider unavailable"
    assert confirmed_subscription.status == CloudInstanceStatus.ERROR


def test_trigger_provisioning_skips_when_subscription_is_already_ready(confirmed_subscription):
    class SuccessAdapter:
        def __init__(self):
            self.calls = 0

        def provision(self, *, subscription, deployment):
            self.calls += 1
            return {
                "success": True,
                "external_request_id": "mock-req-4",
                "request_payload": {},
                "response_payload": {},
            }

    adapter = SuccessAdapter()
    service = CloudProvisioningService(adapter=adapter)

    first = service.trigger_provisioning(subscription=confirmed_subscription, idempotency_key="phase7-ready-1")
    confirmed_subscription.refresh_from_db()
    assert confirmed_subscription.status == CloudInstanceStatus.READY

    second = service.trigger_provisioning(subscription=confirmed_subscription, idempotency_key="phase7-ready-2")

    assert first.id == second.id
    assert adapter.calls == 1
    assert CloudDeploymentRecord.objects.filter(subscription=confirmed_subscription).count() == 1
