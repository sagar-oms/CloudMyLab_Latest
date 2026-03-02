from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User, UserRole
from apps.audit.models import AuditLog
from apps.awx.models import AWXJob, AWXJobStatus, AWXJobType
from apps.orders.models import Order, OrderItem, OrderState
from apps.products.models import Product

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _patch_async_tasks(monkeypatch):
    monkeypatch.setattr("apps.notifications.tasks.notify_staff_qa_ready.delay", lambda *_args, **_kwargs: None)
    monkeypatch.setattr("apps.notifications.tasks.send_lab_ready_email.delay", lambda *_args, **_kwargs: None)


@pytest.fixture
def admin_user() -> User:
    return User.objects.create_user(
        email="admin@example.com",
        password="Admin123!",
        first_name="Admin",
        last_name="User",
        role=UserRole.ADMIN,
        email_verified=True,
    )


@pytest.fixture
def staff_user() -> User:
    return User.objects.create_user(
        email="staff-observe@example.com",
        password="Staff123!",
        first_name="Staff",
        last_name="Observe",
        role=UserRole.L1_SUPPORT,
        email_verified=True,
    )


@pytest.fixture
def customer_user() -> User:
    return User.objects.create_user(
        email="lifecycle-customer@example.com",
        password="Customer123!",
        first_name="Life",
        last_name="Cycle",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def product() -> Product:
    return Product.objects.create(
        name="Lifecycle Product",
        description="",
        product_type="network_lab",
        lab_name="lifecycle-lab",
        per_day_cost_usd=Decimal("120.00"),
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
def staff_client(staff_user: User) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=staff_user)
    return client


def _make_order(*, customer: User, product: Product, state: str, with_infra: bool = False) -> Order:
    order = Order.objects.create(customer=customer, state=state, total_amount_usd=Decimal("120.00"))
    item = OrderItem.objects.create(
        order=order,
        product=product,
        start_time=timezone.now() - timedelta(hours=3),
        end_time=timezone.now() + timedelta(hours=3),
        duration_days=1,
        provision_trigger_time=timezone.now() - timedelta(days=1),
        unit_price_usd=Decimal("120.00"),
        state=state,
        vm_id="vm-1" if with_infra else "",
        network_id="net-1" if with_infra else "",
        router_id="router-1" if with_infra else "",
        lab_access_url="https://lab" if with_infra else "",
    )

    if state == OrderState.PROVISIONING:
        awx_job = AWXJob.objects.create(
            order_item=item,
            awx_job_id=9991,
            job_type=AWXJobType.PROVISION,
            status=AWXJobStatus.RUNNING,
            launch_payload={},
        )
        item.current_awx_job_id = awx_job.id
        item.save(update_fields=["current_awx_job_id", "updated_at"])

    return order


@pytest.mark.parametrize(
    "state,with_infra",
    [
        (OrderState.PENDING_PAYMENT, False),
        (OrderState.PROVISIONING, False),
        (OrderState.ACTIVE, True),
        (OrderState.FAILED, False),
    ],
)
def test_admin_cancel_order_supported_states(admin_client: APIClient, customer_user: User, product: Product, state: str, with_infra: bool):
    order = _make_order(customer=customer_user, product=product, state=state, with_infra=with_infra)

    response = admin_client.post(
        f"/api/v1/admin/orders/{order.id}/cancel",
        {"reason": "Requested by admin"},
        format="json",
    )

    assert response.status_code == 200
    order.refresh_from_db()
    assert order.state == OrderState.CANCELLED
    assert order.cancellation_reason == "Requested by admin"


def test_admin_cancel_order_rejects_destroyed(admin_client: APIClient, customer_user: User, product: Product):
    order = _make_order(customer=customer_user, product=product, state=OrderState.DESTROYED, with_infra=False)

    response = admin_client.post(
        f"/api/v1/admin/orders/{order.id}/cancel",
        {"reason": "No-op"},
        format="json",
    )

    assert response.status_code == 400


def test_admin_retry_provisioning_from_failed(admin_client: APIClient, customer_user: User, product: Product):
    order = _make_order(customer=customer_user, product=product, state=OrderState.FAILED, with_infra=False)

    response = admin_client.post(
        f"/api/v1/admin/orders/{order.id}/retry-provisioning",
        {"notes": "retry now"},
        format="json",
    )

    assert response.status_code == 200
    order.refresh_from_db()
    assert order.state == OrderState.PROVISIONING
    assert AWXJob.objects.filter(order_item__order=order, job_type=AWXJobType.PROVISION).exists()


def test_admin_awx_jobs_endpoint_lists_order_jobs(staff_client: APIClient, customer_user: User, product: Product):
    order = _make_order(customer=customer_user, product=product, state=OrderState.PROVISIONING, with_infra=False)

    response = staff_client.get(f"/api/v1/admin/orders/{order.id}/awx-jobs")

    assert response.status_code == 200
    payload = response.json()
    assert len(payload) >= 1
    assert payload[0]["awx_job_id"] == 9991


def test_admin_audit_filters_by_event_type(admin_client: APIClient, customer_user: User, product: Product):
    order = _make_order(customer=customer_user, product=product, state=OrderState.ACTIVE, with_infra=False)
    AuditLog.objects.create(
        order=order,
        actor=customer_user,
        event_type="state_transitioned",
        triggered_by="system",
        before_state=OrderState.READY_FOR_DELIVERY,
        after_state=OrderState.ACTIVE,
        metadata={},
    )
    AuditLog.objects.create(
        order=order,
        actor=customer_user,
        event_type="qa_item_passed",
        triggered_by="staff",
        before_state=OrderState.SUPPORT_QA,
        after_state=OrderState.SUPPORT_QA,
        metadata={},
    )

    response = admin_client.get("/api/v1/admin/logs/audit?event_type=qa_item_passed")

    assert response.status_code == 200
    payload = response.json()
    assert payload["count"] >= 1
    assert all(entry["event_type"] == "qa_item_passed" for entry in payload["results"])
