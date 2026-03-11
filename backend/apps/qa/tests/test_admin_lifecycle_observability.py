from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User, UserRole
from apps.audit.models import AuditLog
from apps.awx.models import AWXJob, AWXJobStatus, AWXJobType, AWXWebhookLog
from apps.billing.models import StripeWebhookLog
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


def test_admin_retry_provisioning_from_failed(
    admin_client: APIClient,
    customer_user: User,
    product: Product,
    monkeypatch,
):
    order = _make_order(customer=customer_user, product=product, state=OrderState.FAILED, with_infra=False)
    item = order.items.first()
    assert item is not None
    item.failure_step = "openstack"
    item.provisioning_error = "No valid host was found."
    item.save(update_fields=["failure_step", "provisioning_error", "updated_at"])

    def _fake_launch(self, order_item):
        return AWXJob.objects.create(
            order_item=order_item,
            awx_job_id=9921,
            job_type=AWXJobType.PROVISION,
            status=AWXJobStatus.PENDING,
            launch_payload={},
        )

    monkeypatch.setattr("apps.awx.services.AWXService.launch_provision_job", _fake_launch)

    response = admin_client.post(
        f"/api/v1/admin/orders/{order.id}/retry-provisioning",
        {"notes": "retry now", "strategy": "FAILED_STEP"},
        format="json",
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["retry_strategy"] == "FAILED_STEP"
    assert payload["failed_step_context"] == "openstack"
    assert payload["scope_behavior"] == "logical_failed_step_context"
    order.refresh_from_db()
    assert order.state == OrderState.PROVISIONING
    assert AWXJob.objects.filter(order_item__order=order, job_type=AWXJobType.PROVISION).exists()

    retry_audit = (
        AuditLog.objects.filter(order=order, event_type="provisioning_retry_triggered")
        .order_by("-created_at")
        .first()
    )
    assert retry_audit is not None
    assert retry_audit.metadata["retry_strategy"] == "FAILED_STEP"
    assert retry_audit.metadata["failed_step_context"] == "openstack"


def test_admin_awx_jobs_endpoint_lists_order_jobs(staff_client: APIClient, customer_user: User, product: Product):
    order = _make_order(customer=customer_user, product=product, state=OrderState.PROVISIONING, with_infra=False)

    response = staff_client.get(f"/api/v1/admin/orders/{order.id}/awx-jobs")

    assert response.status_code == 200
    payload = response.json()
    assert len(payload) >= 1
    assert payload[0]["awx_job_id"] == 9991


def test_admin_order_detail_exposes_failure_recovery_context(staff_client: APIClient, customer_user: User, product: Product):
    order = _make_order(customer=customer_user, product=product, state=OrderState.FAILED, with_infra=False)
    item = order.items.first()
    assert item is not None
    item.failure_step = "inuvika"
    item.provisioning_error = "Inuvika auth failed"
    item.save(update_fields=["failure_step", "provisioning_error", "updated_at"])

    response = staff_client.get(f"/api/v1/admin/orders/{order.id}")

    assert response.status_code == 200
    payload = response.json()
    recovery = payload["failure_recovery"]
    assert recovery["can_retry"] is True
    assert recovery["default_strategy"] == "FAILED_STEP"
    assert "FAILED_STEP" in recovery["available_strategies"]
    assert recovery["last_failure_step"] == "inuvika"
    assert recovery["last_error_message"] == "Inuvika auth failed"
    assert "Inuvika" in recovery["recommended_action"]


def test_admin_order_logs_endpoint_returns_correlated_channels(staff_client: APIClient, customer_user: User, product: Product):
    order = _make_order(customer=customer_user, product=product, state=OrderState.PROVISIONING, with_infra=False)
    item = order.items.first()
    assert item is not None

    AWXWebhookLog.objects.create(
        awx_job_id=9991,
        order_item_id=item.id,
        status="success",
    )
    StripeWebhookLog.objects.create(
        stripe_event_id="evt_ops_1",
        event_type="payment_intent.succeeded",
        payload={
            "id": "evt_ops_1",
            "type": "payment_intent.succeeded",
            "data": {
                "object": {
                    "id": "pi_ops_1",
                    "metadata": {"payment_scope": "order", "order_id": str(order.id)},
                }
            },
        },
    )
    AuditLog.objects.create(
        order=order,
        actor=customer_user,
        event_type="state_transitioned",
        triggered_by="system",
        before_state=OrderState.PROVISIONING_SCHEDULED,
        after_state=OrderState.PROVISIONING,
        metadata={"notes": "workflow started"},
    )

    response = staff_client.get(f"/api/v1/admin/orders/{order.id}/logs")

    assert response.status_code == 200
    payload = response.json()
    assert len(payload["awx"]) >= 1
    assert len(payload["stripe"]) >= 1
    assert len(payload["api"]) >= 1
    assert len(payload["system"]) >= 1
    assert "container_runtime_stdout" in payload["unavailable_sources"]
    assert payload["awx"][0]["channel"] == "awx"
    assert payload["stripe"][0]["channel"] == "stripe"


def test_admin_awx_raw_log_endpoint_returns_runner_file(
    staff_client: APIClient,
    customer_user: User,
    product: Product,
    settings,
    tmp_path,
):
    order = _make_order(customer=customer_user, product=product, state=OrderState.PROVISIONING, with_infra=False)
    job = AWXJob.objects.filter(order_item__order=order).first()
    assert job is not None

    log_dir = tmp_path / "ansible-logs"
    log_dir.mkdir(parents=True)
    log_path = log_dir / f"{job.awx_job_id}.log"
    log_path.write_text("TASK [bootstrap]\nok: [localhost]\n", encoding="utf-8")
    settings.ANSIBLE_LOG_DIR = str(log_dir)

    response = staff_client.get(
        f"/api/v1/admin/orders/{order.id}/awx-jobs/{job.id}/raw-log",
        {"lines": 200},
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["source"] == "runner_file"
    assert payload["awx_job_id"] == job.awx_job_id
    assert "TASK [bootstrap]" in payload["content"]
    assert payload["line_count"] >= 1


def test_admin_awx_raw_log_endpoint_scoped_to_order(staff_client: APIClient, customer_user: User, product: Product):
    order_a = _make_order(customer=customer_user, product=product, state=OrderState.PROVISIONING, with_infra=False)
    order_b = _make_order(customer=customer_user, product=product, state=OrderState.PROVISIONING, with_infra=False)
    job_b = AWXJob.objects.filter(order_item__order=order_b).first()
    assert job_b is not None

    response = staff_client.get(f"/api/v1/admin/orders/{order_a.id}/awx-jobs/{job_b.id}/raw-log")
    assert response.status_code == 404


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
    assert "summary" in payload
    if payload["results"]:
        first = payload["results"][0]
        assert "order_id" in first
        assert "actor_email" in first


def test_staff_can_read_global_audit_log(staff_client: APIClient, customer_user: User, product: Product):
    order = _make_order(customer=customer_user, product=product, state=OrderState.SUPPORT_QA, with_infra=False)
    AuditLog.objects.create(
        order=order,
        actor=customer_user,
        event_type="qa_item_passed",
        triggered_by="staff",
        before_state=OrderState.SUPPORT_QA,
        after_state=OrderState.SUPPORT_QA,
        metadata={"checklist_key": "connectivity"},
    )

    response = staff_client.get("/api/v1/admin/logs/audit")

    assert response.status_code == 200
    payload = response.json()
    assert payload["count"] >= 1
    assert "summary" in payload


def test_staff_team_scope_filters_audit_rows(staff_client: APIClient, staff_user: User, customer_user: User, product: Product):
    support_order = _make_order(customer=customer_user, product=product, state=OrderState.SUPPORT_QA, with_infra=False)
    active_order = _make_order(customer=customer_user, product=product, state=OrderState.ACTIVE, with_infra=False)

    AuditLog.objects.create(
        order=support_order,
        actor=customer_user,
        event_type="team_scope_support_queue_event",
        triggered_by="system",
        before_state=OrderState.PROVISIONING,
        after_state=OrderState.SUPPORT_QA,
        metadata={},
    )
    AuditLog.objects.create(
        order=active_order,
        actor=customer_user,
        event_type="team_scope_outside_queue_event",
        triggered_by="system",
        before_state=OrderState.READY_FOR_DELIVERY,
        after_state=OrderState.ACTIVE,
        metadata={},
    )
    AuditLog.objects.create(
        order=None,
        actor=staff_user,
        event_type="team_scope_staff_actor_event",
        triggered_by="staff",
        before_state="",
        after_state="",
        metadata={"note": "manual triage"},
    )

    response = staff_client.get("/api/v1/admin/logs/audit", {"scope": "team", "per_page": 200})

    assert response.status_code == 200
    payload = response.json()
    event_types = {entry["event_type"] for entry in payload["results"]}
    assert "team_scope_support_queue_event" in event_types
    assert "team_scope_staff_actor_event" in event_types
    assert "team_scope_outside_queue_event" not in event_types


def test_admin_audit_supports_query_search(admin_client: APIClient, customer_user: User, product: Product):
    order = _make_order(customer=customer_user, product=product, state=OrderState.SUPPORT_QA, with_infra=False)
    AuditLog.objects.create(
        order=order,
        actor=customer_user,
        event_type="query_search_marker_event",
        triggered_by="system",
        before_state=OrderState.PROVISIONING,
        after_state=OrderState.SUPPORT_QA,
        metadata={"marker": "audit-search"},
    )

    response = admin_client.get("/api/v1/admin/logs/audit", {"q": "audit-search"})

    assert response.status_code == 200
    payload = response.json()
    assert payload["count"] >= 1
    assert any(entry["event_type"] == "query_search_marker_event" for entry in payload["results"])
