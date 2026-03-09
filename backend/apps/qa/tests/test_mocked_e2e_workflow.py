from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User, UserRole
from apps.awx.models import AWXJob, AWXJobStatus, AWXJobType
from apps.orders.models import Order, OrderItem, OrderState
from apps.products.models import Product, QAChecklistTemplate
from apps.qa.models import QAItemStatus

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _patch_async_tasks(monkeypatch):
    monkeypatch.setattr("apps.notifications.tasks.notify_staff_qa_ready.delay", lambda *_args, **_kwargs: None)
    monkeypatch.setattr("apps.notifications.tasks.send_lab_ready_email.delay", lambda *_args, **_kwargs: None)


@pytest.fixture
def admin_user() -> User:
    return User.objects.create_user(
        email="mock-e2e-admin@example.com",
        password="Admin123!",
        first_name="Mock",
        last_name="Admin",
        role=UserRole.ADMIN,
        email_verified=True,
    )


@pytest.fixture
def support_user() -> User:
    return User.objects.create_user(
        email="mock-e2e-support@example.com",
        password="Support123!",
        first_name="Mock",
        last_name="Support",
        role=UserRole.L1_SUPPORT,
        email_verified=True,
    )


@pytest.fixture
def customer_user() -> User:
    return User.objects.create_user(
        email="mock-e2e-customer@example.com",
        password="Customer123!",
        first_name="Mock",
        last_name="Customer",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def product() -> Product:
    return Product.objects.create(
        name="Mocked E2E Product",
        description="",
        product_type="network_lab",
        lab_name="mocked-e2e-lab",
        per_day_cost_usd=Decimal("90.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_active=True,
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )


@pytest.fixture
def admin_client(admin_user: User) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=admin_user)
    return client


@pytest.fixture
def support_client(support_user: User) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=support_user)
    return client


@pytest.fixture
def customer_client(customer_user: User) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=customer_user)
    return client


def test_mocked_e2e_order_and_support_flow(
    settings,
    monkeypatch,
    admin_client: APIClient,
    support_client: APIClient,
    customer_client: APIClient,
    customer_user: User,
    product: Product,
):
    settings.ENABLE_ADMIN_DEV_ENDPOINTS = True

    def _fake_launch(self, order_item):
        return AWXJob.objects.create(
            order_item=order_item,
            awx_job_id=12001,
            job_type=AWXJobType.PROVISION,
            status=AWXJobStatus.PENDING,
            launch_payload={},
        )

    monkeypatch.setattr("apps.awx.services.AWXService.launch_provision_job", _fake_launch)

    QAChecklistTemplate.objects.create(
        product=product,
        checklist_key="console_access",
        label="Validate console access",
        description="Ensure customer can reach jump host and console.",
        is_required=True,
        order=1,
    )

    order = Order.objects.create(
        customer=customer_user,
        state=OrderState.FAILED,
        total_amount_usd=Decimal("90.00"),
    )
    item = OrderItem.objects.create(
        order=order,
        product=product,
        start_time=timezone.now() - timedelta(hours=1),
        end_time=timezone.now() + timedelta(days=1),
        duration_days=1,
        provision_trigger_time=timezone.now() - timedelta(hours=2),
        unit_price_usd=Decimal("90.00"),
        state=OrderState.FAILED,
        failure_step="openstack",
        provisioning_error="Port binding failed during previous run.",
    )

    retry_response = admin_client.post(
        f"/api/v1/admin/orders/{order.id}/retry-provisioning",
        {"notes": "retry mocked e2e", "strategy": "FAILED_STEP"},
        format="json",
    )
    assert retry_response.status_code == 200
    retry_payload = retry_response.json()
    assert retry_payload["order_state"] == OrderState.PROVISIONING
    assert retry_payload["retry_strategy"] == "FAILED_STEP"
    assert retry_payload["failed_step_context"] == "openstack"

    callback_response = admin_client.post(
        "/api/v1/admin/dev/mock-awx-callback",
        {
            "order_item_id": str(item.id),
            "job_type": "provision",
            "status": "success",
        },
        format="json",
    )
    assert callback_response.status_code == 200

    order.refresh_from_db()
    item.refresh_from_db()
    assert order.state == OrderState.SUPPORT_QA
    assert item.state == OrderState.PROVISIONING_COMPLETE

    detail_response = support_client.get(f"/api/v1/admin/orders/{order.id}")
    assert detail_response.status_code == 200
    detail_payload = detail_response.json()
    assert len(detail_payload["qa_items"]) == 1
    assert detail_payload["qa_items"][0]["status"] == QAItemStatus.PENDING

    complete_response = support_client.post(
        f"/api/v1/admin/orders/{order.id}/qa/complete-item",
        {"checklist_key": "console_access", "notes": "Validated by mocked flow"},
        format="json",
    )
    assert complete_response.status_code == 200
    assert complete_response.json()["order_state"] == OrderState.READY_FOR_DELIVERY

    deliver_response = admin_client.post(f"/api/v1/admin/orders/{order.id}/deliver", {}, format="json")
    assert deliver_response.status_code == 200
    assert deliver_response.json()["order_state"] == OrderState.ACTIVE

    ticket_response = customer_client.post(
        "/api/v1/support/tickets",
        {
            "order_id": str(order.id),
            "subject": "Need post-delivery support",
            "category": "access",
            "priority": "HIGH",
            "message": "Please help confirm access policy.",
        },
        format="json",
    )
    assert ticket_response.status_code == 201
    ticket_id = ticket_response.json()["id"]

    staff_message = support_client.post(
        f"/api/v1/admin/support/tickets/{ticket_id}/messages",
        {"message": "We are validating your access policy now."},
        format="json",
    )
    assert staff_message.status_code == 201

    customer_reply = customer_client.post(
        f"/api/v1/support/tickets/{ticket_id}/messages",
        {"message": "Thanks, sharing additional details now."},
        format="json",
    )
    assert customer_reply.status_code == 201

    close_response = support_client.patch(
        f"/api/v1/admin/support/tickets/{ticket_id}/update",
        {
            "status": "CLOSED",
            "problem_description": "Access policy did not include customer group.",
            "troubleshooting_done": "Reviewed group mapping and reconciled role assignment.",
            "resolution_summary": "Access policy now includes customer group and works as expected.",
        },
        format="json",
    )
    assert close_response.status_code == 200
    assert close_response.json()["status"] == "CLOSED"
    assert close_response.json()["resolution_summary"].startswith("Access policy now includes")
