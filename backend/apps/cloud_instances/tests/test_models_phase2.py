from __future__ import annotations

from decimal import Decimal

import pytest
from django.db import IntegrityError
from django.utils import timezone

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
    CloudInstanceResource,
    CloudProductFamily,
    CustomerCloudSubscription,
)

pytestmark = pytest.mark.django_db


@pytest.fixture
def customer(django_user_model):
    return django_user_model.objects.create_user(
        email="cloud-model-customer@example.com",
        password="Customer123!",
        first_name="Cloud",
        last_name="Customer",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def product_family() -> CloudProductFamily:
    return CloudProductFamily.objects.create(
        code=CloudInstanceFamily.EVE_NG_PROFESSIONAL,
        display_name="EVE-NG Professional",
        description="Hosted EVE-NG professional family",
        is_active=True,
    )


def test_cloud_instance_model_relationships_can_be_created(
    customer,
    product_family: CloudProductFamily,
) -> None:
    plan = CloudInstancePlan.objects.create(
        family=product_family,
        size=CloudInstanceSize.MEDIUM,
        billing_interval=CloudInstanceBillingInterval.MONTHLY,
        display_name="EVE-NG Pro Medium Monthly",
        price_usd=Decimal("180.00"),
        vcpu=16,
        memory_gb=32,
        storage_gb=160,
        is_active=True,
    )
    subscription = CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=plan,
        status=CloudInstanceStatus.PAYMENT_PENDING,
        billing_period_start=timezone.now(),
        billing_period_end=timezone.now(),
    )
    resource = CloudInstanceResource.objects.create(
        subscription=subscription,
        instance_name="cml-cloud-001",
        openstack_instance_id="os-001",
        private_ip="10.0.0.10",
        vcpu=16,
        memory_gb=32,
        storage_gb=160,
        access_mode="jump_host",
        inuvika_username="cloudcustomer",
        credential_reference="vault://cloud/instance/001",
    )
    record = CloudDeploymentRecord.objects.create(
        subscription=subscription,
        resource=resource,
        status=CloudDeploymentStatus.PENDING,
        provider="openstack",
        idempotency_key="sub-001-initial-provision",
    )

    assert plan.family_id == product_family.id
    assert subscription.plan_id == plan.id
    assert resource.subscription_id == subscription.id
    assert record.subscription_id == subscription.id


def test_plan_combo_is_unique_per_family(
    product_family: CloudProductFamily,
) -> None:
    CloudInstancePlan.objects.create(
        family=product_family,
        size=CloudInstanceSize.SMALL,
        billing_interval=CloudInstanceBillingInterval.MONTHLY,
        display_name="EVE-NG Pro Small Monthly",
        price_usd=Decimal("100.00"),
        vcpu=8,
        memory_gb=16,
        storage_gb=80,
    )

    with pytest.raises(IntegrityError):
        CloudInstancePlan.objects.create(
            family=product_family,
            size=CloudInstanceSize.SMALL,
            billing_interval=CloudInstanceBillingInterval.MONTHLY,
            display_name="Duplicate",
            price_usd=Decimal("100.00"),
            vcpu=8,
            memory_gb=16,
            storage_gb=80,
        )


def test_one_resource_per_subscription(
    customer,
    product_family: CloudProductFamily,
) -> None:
    plan = CloudInstancePlan.objects.create(
        family=product_family,
        size=CloudInstanceSize.LARGE,
        billing_interval=CloudInstanceBillingInterval.MONTHLY,
        display_name="EVE-NG Pro Large Monthly",
        price_usd=Decimal("220.00"),
        vcpu=20,
        memory_gb=64,
        storage_gb=200,
    )
    subscription = CustomerCloudSubscription.objects.create(
        customer=customer,
        plan=plan,
        status=CloudInstanceStatus.PAYMENT_CONFIRMED,
    )
    CloudInstanceResource.objects.create(
        subscription=subscription,
        instance_name="cml-cloud-002",
        access_mode="web_rdp",
    )

    with pytest.raises(IntegrityError):
        CloudInstanceResource.objects.create(
            subscription=subscription,
            instance_name="cml-cloud-003",
            access_mode="web_rdp",
        )
