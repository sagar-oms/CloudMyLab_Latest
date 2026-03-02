from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User, UserRole
from apps.awx.models import AWXJob, AWXJobStatus, AWXJobType, AWXWebhookLog
from apps.orders.models import Order, OrderItem, OrderState
from apps.products.models import Product, QAChecklistTemplate

pytestmark = pytest.mark.django_db


@pytest.fixture
def customer() -> User:
    return User.objects.create_user(
        email="awx-customer@example.com",
        password="Customer123!",
        first_name="Awx",
        last_name="Customer",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def provisioning_context(customer: User):
    product = Product.objects.create(
        name="AWX Product",
        description="",
        product_type="network_lab",
        lab_name="awx-lab",
        per_day_cost_usd=Decimal("100.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_active=True,
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )
    QAChecklistTemplate.objects.create(
        product=product,
        checklist_key="verify_lab_accessible",
        label="Verify lab is accessible",
        description="",
        is_required=True,
        order=1,
    )

    order = Order.objects.create(
        customer=customer,
        state=OrderState.PROVISIONING,
        total_amount_usd=Decimal("100.00"),
    )
    order_item = OrderItem.objects.create(
        order=order,
        product=product,
        start_time=timezone.now() + timedelta(hours=2),
        end_time=timezone.now() + timedelta(days=1, hours=2),
        duration_days=1,
        provision_trigger_time=timezone.now() - timedelta(hours=1),
        unit_price_usd=Decimal("100.00"),
        state=OrderState.PROVISIONING,
    )

    awx_job = AWXJob.objects.create(
        order_item=order_item,
        awx_job_id=4321,
        job_type=AWXJobType.PROVISION,
        status=AWXJobStatus.RUNNING,
        launch_payload={},
    )
    order_item.current_awx_job_id = awx_job.id
    order_item.save(update_fields=["current_awx_job_id", "updated_at"])

    return order, order_item, awx_job


@pytest.fixture
def destroy_context(customer: User):
    product = Product.objects.create(
        name="Destroy Product",
        description="",
        product_type="network_lab",
        lab_name="destroy-lab",
        per_day_cost_usd=Decimal("100.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_active=True,
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )
    order = Order.objects.create(
        customer=customer,
        state=OrderState.ACTIVE,
        total_amount_usd=Decimal("100.00"),
    )
    order_item = OrderItem.objects.create(
        order=order,
        product=product,
        start_time=timezone.now() - timedelta(days=1),
        end_time=timezone.now() - timedelta(minutes=5),
        duration_days=1,
        provision_trigger_time=timezone.now() - timedelta(days=2),
        unit_price_usd=Decimal("100.00"),
        state=OrderState.ACTIVE,
        vm_id="vm-1",
        network_id="net-1",
        router_id="router-1",
    )

    awx_job = AWXJob.objects.create(
        order_item=order_item,
        awx_job_id=5331,
        job_type=AWXJobType.DESTROY,
        status=AWXJobStatus.RUNNING,
        launch_payload={},
    )
    order_item.current_awx_job_id = awx_job.id
    order_item.save(update_fields=["current_awx_job_id", "updated_at"])
    return order, order_item, awx_job


@override_settings(AWX_CALLBACK_SECRET="test-awx-secret")
def test_awx_webhook_success_transitions_to_support_qa_and_logs_idempotency(provisioning_context, monkeypatch):
    monkeypatch.setattr("apps.notifications.tasks.notify_staff_qa_ready.delay", lambda *_args, **_kwargs: None)

    order, order_item, _awx_job = provisioning_context
    client = APIClient()

    payload = {
        "order_item_id": str(order_item.id),
        "awx_job_id": 4321,
        "job_type": "provision",
        "status": "success",
        "lab_access_url": "https://eveng.example/lab/1",
        "lab_credentials": {"username": "u", "password": "p"},
        "infrastructure": {
            "vm_id": "vm-1",
            "network_id": "net-1",
            "router_id": "r-1",
            "vm_ip": "10.0.0.5",
        },
        "steps_completed": {"openstack": {"status": "success"}},
        "failure_step": "",
    }

    response = client.post(
        "/api/v1/webhooks/awx",
        payload,
        format="json",
        HTTP_X_AWX_TOKEN="test-awx-secret",
    )

    assert response.status_code == 200
    order.refresh_from_db()
    order_item.refresh_from_db()

    assert order.state == OrderState.SUPPORT_QA
    assert order_item.state == OrderState.PROVISIONING_COMPLETE
    assert order_item.vm_id == "vm-1"
    assert AWXWebhookLog.objects.filter(awx_job_id=4321).exists()


@override_settings(AWX_CALLBACK_SECRET="test-awx-secret")
def test_awx_webhook_failure_transitions_order_to_failed(provisioning_context):
    order, order_item, awx_job = provisioning_context
    awx_job.awx_job_id = 4322
    awx_job.save(update_fields=["awx_job_id", "updated_at"])

    client = APIClient()
    payload = {
        "order_item_id": str(order_item.id),
        "awx_job_id": 4322,
        "job_type": "provision",
        "status": "failure",
        "failure_step": "openstack",
        "error_message": "VM boot timeout",
        "steps_completed": {"openstack": {"status": "failed"}},
    }

    response = client.post(
        "/api/v1/webhooks/awx",
        payload,
        format="json",
        HTTP_X_AWX_TOKEN="test-awx-secret",
    )

    assert response.status_code == 200

    order.refresh_from_db()
    order_item.refresh_from_db()
    awx_job.refresh_from_db()

    assert order.state == OrderState.FAILED
    assert order_item.state == OrderState.FAILED
    assert order_item.failure_step == "openstack"
    assert awx_job.status == AWXJobStatus.FAILURE


@override_settings(AWX_CALLBACK_SECRET="test-awx-secret")
def test_awx_webhook_duplicate_callback_is_idempotent(provisioning_context, monkeypatch):
    monkeypatch.setattr("apps.notifications.tasks.notify_staff_qa_ready.delay", lambda *_args, **_kwargs: None)

    _order, order_item, _awx_job = provisioning_context
    client = APIClient()

    payload = {
        "order_item_id": str(order_item.id),
        "awx_job_id": 4321,
        "job_type": "provision",
        "status": "success",
    }

    first = client.post(
        "/api/v1/webhooks/awx",
        payload,
        format="json",
        HTTP_X_AWX_TOKEN="test-awx-secret",
    )
    second = client.post(
        "/api/v1/webhooks/awx",
        payload,
        format="json",
        HTTP_X_AWX_TOKEN="test-awx-secret",
    )

    assert first.status_code == 200
    assert second.status_code == 200
    assert AWXWebhookLog.objects.filter(awx_job_id=4321).count() == 1


@override_settings(AWX_CALLBACK_SECRET="test-awx-secret")
def test_awx_destroy_webhook_success_transitions_to_destroyed(destroy_context):
    order, order_item, _awx_job = destroy_context
    client = APIClient()

    payload = {
        "order_item_id": str(order_item.id),
        "awx_job_id": 5331,
        "job_type": "destroy",
        "status": "success",
        "infrastructure": {"vm_id": "vm-1", "network_id": "net-1", "router_id": "router-1"},
    }

    response = client.post(
        "/api/v1/webhooks/awx",
        payload,
        format="json",
        HTTP_X_AWX_TOKEN="test-awx-secret",
    )

    assert response.status_code == 200
    order.refresh_from_db()
    order_item.refresh_from_db()
    assert order.state == OrderState.DESTROYED
    assert order_item.state == OrderState.DESTROYED
