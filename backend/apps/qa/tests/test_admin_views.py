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
from apps.products.models import Product, QAChecklistTemplate
from apps.qa.models import QAChecklistItem, QAItemStatus

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _patch_async_tasks(monkeypatch):
    monkeypatch.setattr("apps.notifications.tasks.notify_staff_qa_ready.delay", lambda *_args, **_kwargs: None)
    monkeypatch.setattr("apps.notifications.tasks.send_lab_ready_email.delay", lambda *_args, **_kwargs: None)


@pytest.fixture
def staff_user() -> User:
    return User.objects.create_user(
        email="support@example.com",
        password="Support123!",
        first_name="Support",
        last_name="Agent",
        role=UserRole.L1_SUPPORT,
        email_verified=True,
    )


@pytest.fixture
def customer_user() -> User:
    return User.objects.create_user(
        email="qa-customer@example.com",
        password="Customer123!",
        first_name="Qa",
        last_name="Customer",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def qa_order(customer_user: User):
    product = Product.objects.create(
        name="QA Product",
        description="",
        product_type="network_lab",
        lab_name="qa-lab",
        per_day_cost_usd=Decimal("100.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_active=True,
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )
    order = Order.objects.create(
        customer=customer_user,
        state=OrderState.SUPPORT_QA,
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
        state=OrderState.PROVISIONING_COMPLETE,
        lab_access_url="https://example.com/lab/1",
    )

    qa_item = QAChecklistItem.objects.create(
        order=order,
        checklist_key="verify_lab_accessible",
        label="Verify lab is accessible",
        description="",
        is_required=True,
        display_order=1,
        status=QAItemStatus.PENDING,
    )

    AWXJob.objects.create(
        order_item=order_item,
        awx_job_id=9876,
        job_type=AWXJobType.PROVISION,
        status=AWXJobStatus.SUCCESS,
        launch_payload={},
        callback_payload={},
    )
    AuditLog.objects.create(
        order=order,
        actor=customer_user,
        event_type="seed_event",
        triggered_by="system",
        before_state="",
        after_state=OrderState.SUPPORT_QA,
        metadata={},
    )

    return order, qa_item


@pytest.fixture
def api_client(staff_user: User) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=staff_user)
    return client


def test_admin_queue_defaults_to_support_qa(api_client: APIClient, qa_order):
    order, _qa_item = qa_order
    Order.objects.create(
        customer=order.customer,
        state=OrderState.ACTIVE,
        total_amount_usd=Decimal("50.00"),
    )

    response = api_client.get("/api/v1/admin/orders/queue")

    assert response.status_code == 200
    assert response.json()["count"] == 1
    assert response.json()["results"][0]["id"] == str(order.id)


def test_admin_order_detail_includes_qa_and_awx_and_audit(api_client: APIClient, qa_order):
    order, _qa_item = qa_order

    response = api_client.get(f"/api/v1/admin/orders/{order.id}")

    assert response.status_code == 200
    payload = response.json()
    assert payload["id"] == str(order.id)
    assert len(payload["qa_items"]) == 1
    assert "checked_by_name" in payload["qa_items"][0]
    assert payload["qa_items"][0]["checked_by_name"] is None
    assert payload["qa_items_initialized"] is True
    assert payload["qa_template_preview"] == []
    assert len(payload["awx_jobs"]) == 1
    assert len(payload["audit_entries"]) >= 1


def test_admin_order_detail_falls_back_to_awx_launch_payload_access_data(
    api_client: APIClient,
    qa_order,
):
    order, _qa_item = qa_order
    item = order.items.first()
    assert item is not None
    item.lab_access_url = ""
    item.lab_credentials = {}
    item.save(update_fields=["lab_access_url", "lab_credentials", "updated_at"])

    awx_job = AWXJob.objects.filter(order_item=item).first()
    assert awx_job is not None
    awx_job.launch_payload = {
        "EVENG_BASE_URL": "https://172.16.15.2",
        "username": "qa-user",
        "new_password": "qa-pass-123",
    }
    awx_job.callback_payload = {}
    awx_job.status = AWXJobStatus.SUCCESS
    awx_job.save(update_fields=["launch_payload", "callback_payload", "status", "updated_at"])

    response = api_client.get(f"/api/v1/admin/orders/{order.id}")
    assert response.status_code == 200
    payload = response.json()
    assert payload["items"][0]["lab_access_url"] == "https://172.16.15.2"
    assert payload["items"][0]["lab_credentials"]["username"] == "qa-user"
    assert payload["items"][0]["lab_credentials"]["password"] == "qa-pass-123"
    assert payload["items"][0]["access_details"]["lab"]["access_url"] == "https://172.16.15.2"
    assert payload["items"][0]["access_details"]["eveng"]["username"] == "qa-user"
    assert payload["items"][0]["access_details"]["eveng"]["password"] == "qa-pass-123"


def test_admin_order_detail_does_not_expose_env_service_credentials_without_job_data(
    api_client: APIClient,
    customer_user: User,
    monkeypatch,
):
    monkeypatch.setenv("EVENG_BASE_URL", "https://env-service-console")
    monkeypatch.setenv("EVENG_API_USER", "monitoring")
    monkeypatch.setenv("EVENG_API_PASS", "monitoring-pass")

    product = Product.objects.create(
        name="Env Leak Product",
        description="",
        product_type="network_lab",
        lab_name="env-leak-lab",
        per_day_cost_usd=Decimal("100.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_active=True,
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )
    order = Order.objects.create(
        customer=customer_user,
        state=OrderState.PROVISIONING_SCHEDULED,
        total_amount_usd=Decimal("100.00"),
    )
    OrderItem.objects.create(
        order=order,
        product=product,
        start_time=timezone.now() + timedelta(hours=2),
        end_time=timezone.now() + timedelta(days=1, hours=2),
        duration_days=1,
        provision_trigger_time=timezone.now() + timedelta(hours=1),
        unit_price_usd=Decimal("100.00"),
        state=OrderState.PROVISIONING_SCHEDULED,
        lab_access_url="",
        lab_credentials={},
    )

    response = api_client.get(f"/api/v1/admin/orders/{order.id}")
    assert response.status_code == 200
    payload = response.json()
    assert payload["items"][0]["lab_access_url"] == ""
    assert payload["items"][0]["lab_credentials"] == {}
    assert payload["items"][0]["access_details"] == {}


def test_admin_access_guide_regenerate_supports_docx_and_pdf(api_client: APIClient, qa_order):
    import base64

    order, _qa_item = qa_order

    response_docx = api_client.post(
        f"/api/v1/admin/orders/{order.id}/access-guide/regenerate",
        {"output_format": "docx"},
        format="json",
    )
    assert response_docx.status_code == 200
    docx_payload = response_docx.json()
    assert docx_payload["filename"].endswith(".docx")
    assert docx_payload["mime_type"] == "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    assert base64.b64decode(docx_payload["content_base64"])[:2] == b"PK"

    response_pdf = api_client.post(
        f"/api/v1/admin/orders/{order.id}/access-guide/regenerate",
        {"output_format": "pdf"},
        format="json",
    )
    assert response_pdf.status_code == 200
    pdf_payload = response_pdf.json()
    assert pdf_payload["filename"].endswith(".pdf")
    assert pdf_payload["mime_type"] == "application/pdf"
    assert base64.b64decode(pdf_payload["content_base64"]).startswith(b"%PDF")


def test_admin_order_detail_includes_template_preview_before_support_qa(
    api_client: APIClient,
    customer_user: User,
):
    product = Product.objects.create(
        name="Preview Product",
        description="",
        product_type="network_lab",
        lab_name="preview-lab",
        per_day_cost_usd=Decimal("120.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_active=True,
        awx_provision_template_id=11,
        awx_destroy_template_id=12,
        resource_metadata={},
    )
    QAChecklistTemplate.objects.create(
        product=product,
        checklist_key="verify_access",
        label="Verify access",
        description="Template preview item",
        is_required=True,
        order=1,
    )
    order = Order.objects.create(
        customer=customer_user,
        state=OrderState.PROVISIONING,
        total_amount_usd=Decimal("120.00"),
    )
    OrderItem.objects.create(
        order=order,
        product=product,
        start_time=timezone.now() + timedelta(hours=2),
        end_time=timezone.now() + timedelta(days=1, hours=2),
        duration_days=1,
        provision_trigger_time=timezone.now() - timedelta(hours=1),
        unit_price_usd=Decimal("120.00"),
        state=OrderState.PROVISIONING,
    )

    response = api_client.get(f"/api/v1/admin/orders/{order.id}")

    assert response.status_code == 200
    payload = response.json()
    assert payload["qa_items"] == []
    assert payload["qa_items_initialized"] is False
    assert len(payload["qa_template_preview"]) == 1
    assert payload["qa_template_preview"][0]["checklist_key"] == "verify_access"
    assert payload["qa_template_preview"][0]["display_order"] == 1


def test_complete_item_auto_transitions_to_ready_for_delivery(api_client: APIClient, qa_order):
    order, qa_item = qa_order

    response = api_client.post(
        f"/api/v1/admin/orders/{order.id}/qa/complete-item",
        {"checklist_key": qa_item.checklist_key, "notes": "All good"},
        format="json",
    )

    assert response.status_code == 200
    order.refresh_from_db()
    qa_item.refresh_from_db()
    assert qa_item.status == QAItemStatus.PASSED
    assert order.state == OrderState.READY_FOR_DELIVERY
    assert response.json()["can_deliver"] is True


def test_complete_item_rejects_when_order_not_support_qa(api_client: APIClient, qa_order):
    order, qa_item = qa_order
    order.state = OrderState.QA_FAILED
    order.save(update_fields=["state", "updated_at"])

    response = api_client.post(
        f"/api/v1/admin/orders/{order.id}/qa/complete-item",
        {"checklist_key": qa_item.checklist_key},
        format="json",
    )

    assert response.status_code == 400
    assert "SUPPORT_QA" in str(response.json())


def test_fail_item_transitions_order_to_qa_failed(api_client: APIClient, qa_order):
    order, qa_item = qa_order

    response = api_client.post(
        f"/api/v1/admin/orders/{order.id}/qa/fail-item",
        {"checklist_key": qa_item.checklist_key, "failure_reason": "Lab unreachable"},
        format="json",
    )

    assert response.status_code == 200
    order.refresh_from_db()
    qa_item.refresh_from_db()
    assert qa_item.status == QAItemStatus.FAILED
    assert order.state == OrderState.QA_FAILED


def test_resolve_item_transitions_order_back_to_support_qa(api_client: APIClient, qa_order):
    order, qa_item = qa_order
    qa_item.status = QAItemStatus.FAILED
    qa_item.save(update_fields=["status", "updated_at"])
    order.state = OrderState.QA_FAILED
    order.save(update_fields=["state", "updated_at"])

    response = api_client.post(
        f"/api/v1/admin/orders/{order.id}/qa/resolve-item",
        {"checklist_key": qa_item.checklist_key, "notes": "Fixed"},
        format="json",
    )

    assert response.status_code == 200
    order.refresh_from_db()
    qa_item.refresh_from_db()
    assert qa_item.status == QAItemStatus.RESOLVED
    assert order.state == OrderState.SUPPORT_QA


def test_deliver_rejects_when_not_ready_for_delivery(api_client: APIClient, qa_order):
    order, _qa_item = qa_order

    response = api_client.post(f"/api/v1/admin/orders/{order.id}/deliver", {}, format="json")

    assert response.status_code == 400
    assert "READY_FOR_DELIVERY" in str(response.json())


def test_deliver_transitions_to_active_and_sets_delivery_fields(api_client: APIClient, qa_order, monkeypatch):
    calls: list[str] = []

    def _fake_delay(order_id: str):
        calls.append(order_id)

    monkeypatch.setattr("apps.qa.services.transaction.on_commit", lambda callback: callback())
    monkeypatch.setattr("apps.notifications.tasks.send_lab_ready_email.delay", _fake_delay)

    order, qa_item = qa_order
    qa_item.status = QAItemStatus.PASSED
    qa_item.save(update_fields=["status", "updated_at"])
    order.state = OrderState.READY_FOR_DELIVERY
    order.save(update_fields=["state", "updated_at"])

    response = api_client.post(f"/api/v1/admin/orders/{order.id}/deliver", {}, format="json")

    assert response.status_code == 200
    order.refresh_from_db()
    assert order.state == OrderState.ACTIVE
    assert order.delivered_by_id is not None
    assert order.delivered_at is not None
    assert calls == [str(order.id)]
