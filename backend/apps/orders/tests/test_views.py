from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User, UserRole
from apps.awx.models import AWXJob, AWXJobStatus, AWXJobType
from apps.orders.models import (
    Order,
    OrderExtension,
    OrderItem,
    OrderState,
    OrderStateHistory,
    TriggeredBy,
)
from apps.products.models import Product

pytestmark = pytest.mark.django_db


@pytest.fixture
def customer() -> User:
    return User.objects.create_user(
        email="order-customer@example.com",
        password="Customer123!",
        first_name="Order",
        last_name="Customer",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def inactive_product() -> Product:
    return Product.objects.create(
        name="Inactive",
        description="",
        product_type="network_lab",
        lab_name="inactive",
        per_day_cost_usd=Decimal("100.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_active=False,
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )


@pytest.fixture
def active_product() -> Product:
    return Product.objects.create(
        name="Active",
        description="",
        product_type="network_lab",
        lab_name="active",
        per_day_cost_usd=Decimal("100.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_active=True,
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )


@pytest.fixture
def offline_marketplace_product() -> Product:
    return Product.objects.create(
        name="Offline Marketplace Product",
        description="",
        product_type="network_lab",
        lab_name="offline-marketplace",
        per_day_cost_usd=Decimal("100.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_active=True,
        marketplace_status="OFFLINE",
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )


def test_create_order_rejects_start_time_before_lead_time(customer: User, active_product: Product):
    client = APIClient()
    client.force_authenticate(user=customer)

    start_time = timezone.now() + timedelta(minutes=30)
    response = client.post(
        "/api/v1/orders",
        {
            "items": [
                {
                    "product_id": str(active_product.id),
                    "start_time": start_time.isoformat(),
                    "duration_days": 1,
                }
            ]
        },
        format="json",
    )

    assert response.status_code == 400
    assert "lead time" in response.json()[0]


def test_create_order_rejects_start_time_outside_horizon(customer: User, active_product: Product, settings):
    client = APIClient()
    client.force_authenticate(user=customer)

    start_time = timezone.now() + timedelta(days=settings.BOOKING_HORIZON_DAYS + 1)
    response = client.post(
        "/api/v1/orders",
        {
            "items": [
                {
                    "product_id": str(active_product.id),
                    "start_time": start_time.isoformat(),
                    "duration_days": 1,
                }
            ]
        },
        format="json",
    )

    assert response.status_code == 400
    assert "booking horizon" in response.json()[0]


def test_create_order_rejects_inactive_product(customer: User, inactive_product: Product):
    client = APIClient()
    client.force_authenticate(user=customer)

    start_time = timezone.now() + timedelta(hours=3)
    response = client.post(
        "/api/v1/orders",
        {
            "items": [
                {
                    "product_id": str(inactive_product.id),
                    "start_time": start_time.isoformat(),
                    "duration_days": 1,
                }
            ]
        },
        format="json",
    )

    assert response.status_code == 400
    assert "Product is not active" in response.json()[0]


def test_create_order_rejects_offline_marketplace_product(customer: User, offline_marketplace_product: Product):
    client = APIClient()
    client.force_authenticate(user=customer)

    start_time = timezone.now() + timedelta(hours=3)
    response = client.post(
        "/api/v1/orders",
        {
            "items": [
                {
                    "product_id": str(offline_marketplace_product.id),
                    "start_time": start_time.isoformat(),
                    "duration_days": 1,
                }
            ]
        },
        format="json",
    )

    assert response.status_code == 409
    assert response.json()["code"] == "product_offline"
    assert "offline" in response.json()["detail"].lower()


def test_create_order_success_creates_pending_order_and_item(customer: User, active_product: Product):
    client = APIClient()
    client.force_authenticate(user=customer)

    start_time = timezone.now() + timedelta(hours=4)
    response = client.post(
        "/api/v1/orders",
        {
            "items": [
                {
                    "product_id": str(active_product.id),
                    "start_time": start_time.isoformat(),
                    "duration_days": 2,
                }
            ]
        },
        format="json",
    )

    assert response.status_code == 201
    order = Order.objects.get(id=response.json()["id"])
    assert order.state == OrderState.PENDING_PAYMENT
    assert order.total_amount_usd == Decimal("100.00")
    assert order.items.count() == 1
    assert order.items.first().duration_days == active_product.default_duration_days


def test_create_order_uses_product_default_duration_when_payload_duration_is_higher(customer: User, active_product: Product):
    client = APIClient()
    client.force_authenticate(user=customer)

    start_time = timezone.now() + timedelta(hours=4)
    response = client.post(
        "/api/v1/orders",
        {
            "items": [
                {
                    "product_id": str(active_product.id),
                    "start_time": start_time.isoformat(),
                    "duration_days": 7,
                }
            ]
        },
        format="json",
    )

    assert response.status_code == 201
    order = Order.objects.get(id=response.json()["id"])
    item = order.items.first()
    assert item.duration_days == active_product.default_duration_days
    assert item.unit_price_usd == Decimal("100.00")


def test_create_order_accepts_payload_without_duration_days(customer: User, active_product: Product):
    client = APIClient()
    client.force_authenticate(user=customer)

    start_time = timezone.now() + timedelta(hours=4)
    response = client.post(
        "/api/v1/orders",
        {
            "items": [
                {
                    "product_id": str(active_product.id),
                    "start_time": start_time.isoformat(),
                }
            ]
        },
        format="json",
    )

    assert response.status_code == 201
    order = Order.objects.get(id=response.json()["id"])
    item = order.items.first()
    assert item.duration_days == active_product.default_duration_days


def test_list_orders_includes_primary_product_fields(customer: User, active_product: Product):
    client = APIClient()
    client.force_authenticate(user=customer)

    start_time = timezone.now() + timedelta(hours=4)
    order = Order.objects.create(
        customer=customer,
        state=OrderState.PENDING_PAYMENT,
        total_amount_usd=Decimal("100.00"),
    )
    OrderItem.objects.create(
        order=order,
        product=active_product,
        start_time=start_time,
        end_time=start_time + timedelta(days=active_product.default_duration_days),
        duration_days=active_product.default_duration_days,
        provision_trigger_time=start_time - timedelta(minutes=30),
        unit_price_usd=active_product.per_day_cost_usd,
        state=OrderState.PENDING_PAYMENT,
    )

    response = client.get("/api/v1/orders")
    assert response.status_code == 200
    payload = response.json()
    assert payload["count"] >= 1
    first = payload["results"][0]
    assert first["primary_product_name"] == active_product.name
    assert first["primary_product_id"] == str(active_product.id)
    assert first["duration_days"] == active_product.default_duration_days
    assert first["start_time"] is not None


def test_order_detail_includes_access_and_product_fields(customer: User, active_product: Product):
    client = APIClient()
    client.force_authenticate(user=customer)

    start_time = timezone.now() + timedelta(hours=4)
    order = Order.objects.create(
        customer=customer,
        state=OrderState.ACTIVE,
        total_amount_usd=Decimal("100.00"),
        stripe_payment_intent_id="pi_test_123",
    )
    item = OrderItem.objects.create(
        order=order,
        product=active_product,
        start_time=start_time,
        end_time=start_time + timedelta(days=active_product.default_duration_days),
        duration_days=active_product.default_duration_days,
        provision_trigger_time=start_time - timedelta(minutes=30),
        unit_price_usd=active_product.per_day_cost_usd,
        state=OrderState.ACTIVE,
        lab_access_url="https://console.example/lab",
        lab_credentials={"username": "student", "password": "secret"},
    )
    OrderStateHistory.objects.create(
        order=order,
        from_state=OrderState.PROVISIONING_SCHEDULED,
        to_state=OrderState.PROVISIONING,
        triggered_by=TriggeredBy.SYSTEM,
        notes="Provisioning started by scheduler",
    )
    extension = OrderExtension.objects.create(
        order=order,
        extension_days=3,
        cost_usd=Decimal("300.00"),
        stripe_session_id="cs_test_extension",
        stripe_payment_intent_id="pi_test_extension",
        paid_at=timezone.now(),
    )

    response = client.get(f"/api/v1/orders/{order.id}")
    assert response.status_code == 200
    payload = response.json()
    assert payload["stripe_payment_intent_id"] == "pi_test_123"
    assert payload["items"][0]["id"] == str(item.id)
    assert payload["items"][0]["product_name"] == active_product.name
    assert payload["items"][0]["product_type"] == active_product.product_type
    assert payload["items"][0]["lab_name"] == active_product.lab_name
    assert payload["items"][0]["lab_access_url"] == "https://console.example/lab"
    assert payload["items"][0]["lab_credentials"]["username"] == "student"
    assert payload["items"][0]["access_details"]["lab"]["access_url"] == "https://console.example/lab"
    assert payload["items"][0]["access_details"]["eveng"]["username"] == "student"
    assert payload["items"][0]["access_details"]["eveng"]["password"] == "secret"
    assert payload["items"][0]["access_details"]["openstack"]["vm_id"] == ""
    assert payload["items"][0]["access_details"]["inuvika"]["vdi_session_url"] == ""
    assert payload["provisioning_started_at"] is not None
    assert payload["lab_start_time"] is not None
    assert payload["lab_end_time"] is not None
    assert payload["last_extended_at"] is not None
    assert payload["total_extended_days"] == 3
    assert len(payload["extensions"]) == 1
    assert payload["extensions"][0]["id"] == str(extension.id)


def test_order_detail_falls_back_to_awx_launch_payload_access_fields(customer: User, active_product: Product):
    client = APIClient()
    client.force_authenticate(user=customer)

    start_time = timezone.now() + timedelta(hours=4)
    order = Order.objects.create(
        customer=customer,
        state=OrderState.ACTIVE,
        total_amount_usd=Decimal("100.00"),
    )
    item = OrderItem.objects.create(
        order=order,
        product=active_product,
        start_time=start_time,
        end_time=start_time + timedelta(days=active_product.default_duration_days),
        duration_days=active_product.default_duration_days,
        provision_trigger_time=start_time - timedelta(minutes=30),
        unit_price_usd=active_product.per_day_cost_usd,
        state=OrderState.ACTIVE,
        lab_access_url="",
        lab_credentials={},
    )
    AWXJob.objects.create(
        order_item=item,
        awx_job_id=5678,
        job_type=AWXJobType.PROVISION,
        status=AWXJobStatus.SUCCESS,
        launch_payload={
            "EVENG_BASE_URL": "https://172.16.15.2",
            "username": "student01",
            "new_password": "strongpass123",
        },
        callback_payload={},
    )

    response = client.get(f"/api/v1/orders/{order.id}")
    assert response.status_code == 200
    payload = response.json()
    assert payload["items"][0]["lab_access_url"] == "https://172.16.15.2"
    assert payload["items"][0]["lab_credentials"]["username"] == "student01"
    assert payload["items"][0]["lab_credentials"]["password"] == "strongpass123"
    assert payload["items"][0]["access_details"]["lab"]["access_url"] == "https://172.16.15.2"
    assert payload["items"][0]["access_details"]["eveng"]["username"] == "student01"
    assert payload["items"][0]["access_details"]["eveng"]["password"] == "strongpass123"


def test_order_detail_prefers_inuvika_credentials_from_callback(customer: User, active_product: Product):
    client = APIClient()
    client.force_authenticate(user=customer)

    start_time = timezone.now() + timedelta(hours=4)
    order = Order.objects.create(
        customer=customer,
        state=OrderState.ACTIVE,
        total_amount_usd=Decimal("100.00"),
    )
    item = OrderItem.objects.create(
        order=order,
        product=active_product,
        start_time=start_time,
        end_time=start_time + timedelta(days=active_product.default_duration_days),
        duration_days=active_product.default_duration_days,
        provision_trigger_time=start_time - timedelta(minutes=30),
        unit_price_usd=active_product.per_day_cost_usd,
        state=OrderState.ACTIVE,
        lab_access_url="https://console.example/lab",
        lab_credentials={"eveng_username": "student01", "eveng_password": "eveng-secret"},
    )
    AWXJob.objects.create(
        order_item=item,
        awx_job_id=7878,
        job_type=AWXJobType.PROVISION,
        status=AWXJobStatus.SUCCESS,
        launch_payload={
            "INUVIKA_HOST": "vdi.example.com",
        },
        callback_payload={
            "lab_credentials": {
                "inuvika_username": "student01vdi",
                "inuvika_password": "inuvika-secret",
                "vdi_session_url": "https://vdi.example.com/ovd/client/start?login=student01vdi",
            },
            "steps_completed": {
                "inuvika": {
                    "status": "success",
                }
            },
        },
    )

    response = client.get(f"/api/v1/orders/{order.id}")
    assert response.status_code == 200
    payload = response.json()
    assert payload["items"][0]["access_details"]["inuvika"]["username"] == "student01vdi"
    assert payload["items"][0]["access_details"]["inuvika"]["password"] == "inuvika-secret"
    assert payload["items"][0]["access_details"]["inuvika"]["vdi_session_url"] == "https://vdi.example.com/ovd/client/start?login=student01vdi"


def test_order_detail_hides_access_fields_before_delivery(customer: User, active_product: Product):
    client = APIClient()
    client.force_authenticate(user=customer)

    start_time = timezone.now() + timedelta(hours=4)
    order = Order.objects.create(
        customer=customer,
        state=OrderState.PROVISIONING_SCHEDULED,
        total_amount_usd=Decimal("100.00"),
    )
    item = OrderItem.objects.create(
        order=order,
        product=active_product,
        start_time=start_time,
        end_time=start_time + timedelta(days=active_product.default_duration_days),
        duration_days=active_product.default_duration_days,
        provision_trigger_time=start_time - timedelta(minutes=30),
        unit_price_usd=active_product.per_day_cost_usd,
        state=OrderState.PROVISIONING_SCHEDULED,
        lab_access_url="https://console.example/lab",
        lab_credentials={"username": "student", "password": "secret"},
    )
    AWXJob.objects.create(
        order_item=item,
        awx_job_id=9901,
        job_type=AWXJobType.PROVISION,
        status=AWXJobStatus.SUCCESS,
        launch_payload={
            "EVENG_BASE_URL": "https://172.16.15.2",
            "username": "student01",
            "new_password": "strongpass123",
        },
        callback_payload={},
    )

    response = client.get(f"/api/v1/orders/{order.id}")
    assert response.status_code == 200
    payload = response.json()
    assert payload["state"] == OrderState.PROVISIONING_SCHEDULED
    assert payload["items"][0]["lab_access_url"] == ""
    assert payload["items"][0]["lab_credentials"] == {}
    assert payload["items"][0]["access_details"] == {}


def test_order_detail_does_not_expose_env_service_credentials_to_customer(customer: User, active_product: Product, monkeypatch):
    client = APIClient()
    client.force_authenticate(user=customer)

    monkeypatch.setenv("EVENG_BASE_URL", "https://env-service-console")
    monkeypatch.setenv("EVENG_API_USER", "monitoring")
    monkeypatch.setenv("EVENG_API_PASS", "monitoring-pass")

    start_time = timezone.now() + timedelta(hours=4)
    order = Order.objects.create(
        customer=customer,
        state=OrderState.ACTIVE,
        total_amount_usd=Decimal("100.00"),
    )
    OrderItem.objects.create(
        order=order,
        product=active_product,
        start_time=start_time,
        end_time=start_time + timedelta(days=active_product.default_duration_days),
        duration_days=active_product.default_duration_days,
        provision_trigger_time=start_time - timedelta(minutes=30),
        unit_price_usd=active_product.per_day_cost_usd,
        state=OrderState.ACTIVE,
        lab_access_url="",
        lab_credentials={},
    )

    response = client.get(f"/api/v1/orders/{order.id}")
    assert response.status_code == 200
    payload = response.json()
    assert payload["items"][0]["lab_access_url"] == ""
    assert payload["items"][0]["lab_credentials"] == {}
    assert payload["items"][0]["access_details"] == {}


def test_list_orders_supports_server_side_state_and_search_filters(customer: User, active_product: Product):
    client = APIClient()
    client.force_authenticate(user=customer)

    start_time = timezone.now() + timedelta(hours=4)
    active_order = Order.objects.create(customer=customer, state=OrderState.ACTIVE, total_amount_usd=Decimal("100.00"))
    failed_order = Order.objects.create(customer=customer, state=OrderState.FAILED, total_amount_usd=Decimal("250.00"))

    OrderItem.objects.create(
        order=active_order,
        product=active_product,
        start_time=start_time,
        end_time=start_time + timedelta(days=active_product.default_duration_days),
        duration_days=active_product.default_duration_days,
        provision_trigger_time=start_time - timedelta(minutes=30),
        unit_price_usd=active_product.per_day_cost_usd,
        state=OrderState.ACTIVE,
    )
    OrderStateHistory.objects.create(
        order=active_order,
        from_state=OrderState.PROVISIONING_SCHEDULED,
        to_state=OrderState.PROVISIONING,
        triggered_by=TriggeredBy.SYSTEM,
        notes="Provisioning started by scheduler",
    )
    OrderExtension.objects.create(
        order=active_order,
        extension_days=2,
        cost_usd=Decimal("200.00"),
        stripe_session_id="cs_test_extension",
        stripe_payment_intent_id="pi_test_extension",
        paid_at=timezone.now(),
    )

    custom_product = Product.objects.create(
        name="Security Expert",
        description="",
        product_type="security_lab",
        lab_name="security-expert",
        per_day_cost_usd=Decimal("250.00"),
        default_duration_days=2,
        max_duration_days=7,
        is_active=True,
        awx_provision_template_id=11,
        awx_destroy_template_id=12,
        resource_metadata={},
    )
    OrderItem.objects.create(
        order=failed_order,
        product=custom_product,
        start_time=start_time + timedelta(hours=1),
        end_time=start_time + timedelta(days=2),
        duration_days=2,
        provision_trigger_time=start_time,
        unit_price_usd=Decimal("250.00"),
        state=OrderState.FAILED,
    )

    response = client.get("/api/v1/orders", {"state": "active", "search": "active"})
    assert response.status_code == 200
    payload = response.json()
    assert payload["count"] == 1
    assert payload["results"][0]["id"] == str(active_order.id)
    assert payload["results"][0]["provisioning_started_at"] is not None
    assert payload["results"][0]["lab_start_time"] is not None
    assert payload["results"][0]["lab_end_time"] is not None
    assert payload["results"][0]["last_extended_at"] is not None
    assert payload["results"][0]["total_extended_days"] == 2

    response = client.get("/api/v1/orders", {"search": "security"})
    assert response.status_code == 200
    payload = response.json()
    assert payload["count"] == 1
    assert payload["results"][0]["id"] == str(failed_order.id)


def test_list_orders_supports_date_range_filters(customer: User, active_product: Product):
    client = APIClient()
    client.force_authenticate(user=customer)

    old_start = timezone.now() - timedelta(days=60)
    recent_start = timezone.now() + timedelta(hours=4)

    old_order = Order.objects.create(customer=customer, state=OrderState.PENDING_PAYMENT, total_amount_usd=Decimal("100.00"))
    recent_order = Order.objects.create(customer=customer, state=OrderState.PENDING_PAYMENT, total_amount_usd=Decimal("100.00"))
    Order.objects.filter(id=old_order.id).update(created_at=timezone.now() - timedelta(days=60))
    old_order.refresh_from_db()

    for order, start in [(old_order, old_start), (recent_order, recent_start)]:
        OrderItem.objects.create(
            order=order,
            product=active_product,
            start_time=start,
            end_time=start + timedelta(days=active_product.default_duration_days),
            duration_days=active_product.default_duration_days,
            provision_trigger_time=start - timedelta(minutes=30),
            unit_price_usd=active_product.per_day_cost_usd,
            state=OrderState.PENDING_PAYMENT,
        )

    response = client.get("/api/v1/orders", {"date_from": (timezone.now() - timedelta(days=30)).date().isoformat()})
    assert response.status_code == 200
    payload = response.json()
    ids = {entry["id"] for entry in payload["results"]}
    assert str(recent_order.id) in ids
    assert str(old_order.id) not in ids


def test_order_invoice_endpoint_returns_csv_attachment(customer: User, active_product: Product):
    client = APIClient()
    client.force_authenticate(user=customer)

    start_time = timezone.now() + timedelta(hours=4)
    order = Order.objects.create(customer=customer, state=OrderState.ACTIVE, total_amount_usd=Decimal("100.00"))
    OrderItem.objects.create(
        order=order,
        product=active_product,
        start_time=start_time,
        end_time=start_time + timedelta(days=active_product.default_duration_days),
        duration_days=active_product.default_duration_days,
        provision_trigger_time=start_time - timedelta(minutes=30),
        unit_price_usd=active_product.per_day_cost_usd,
        state=OrderState.ACTIVE,
    )

    response = client.get(f"/api/v1/orders/{order.id}/invoice")
    assert response.status_code == 200
    assert response["Content-Type"].startswith("text/csv")
    assert "attachment;" in response["Content-Disposition"]
    body = response.content.decode()
    assert str(order.id) in body
    assert active_product.name in body


def test_order_access_guide_regenerate_endpoint_returns_markdown_payload(customer: User, active_product: Product):
    client = APIClient()
    client.force_authenticate(user=customer)

    start_time = timezone.now() + timedelta(hours=4)
    order = Order.objects.create(customer=customer, state=OrderState.ACTIVE, total_amount_usd=Decimal("100.00"))
    OrderItem.objects.create(
        order=order,
        product=active_product,
        start_time=start_time,
        end_time=start_time + timedelta(days=active_product.default_duration_days),
        duration_days=active_product.default_duration_days,
        provision_trigger_time=start_time - timedelta(minutes=30),
        unit_price_usd=active_product.per_day_cost_usd,
        state=OrderState.ACTIVE,
        lab_access_url="https://console.example/lab",
        lab_credentials={"username": "student"},
    )

    response = client.post(f"/api/v1/orders/{order.id}/access-guide/regenerate", {}, format="json")
    assert response.status_code == 200
    payload = response.json()
    assert payload["filename"].endswith(".md")
    assert payload["mime_type"] == "text/markdown"
    assert "CloudMyLab Access Guide" in payload["content"]
    assert str(order.id) in payload["content"]


def test_order_access_guide_regenerate_endpoint_supports_docx_and_pdf(customer: User, active_product: Product):
    import base64

    client = APIClient()
    client.force_authenticate(user=customer)

    start_time = timezone.now() + timedelta(hours=4)
    order = Order.objects.create(customer=customer, state=OrderState.ACTIVE, total_amount_usd=Decimal("100.00"))
    item = OrderItem.objects.create(
        order=order,
        product=active_product,
        start_time=start_time,
        end_time=start_time + timedelta(days=active_product.default_duration_days),
        duration_days=active_product.default_duration_days,
        provision_trigger_time=start_time - timedelta(minutes=30),
        unit_price_usd=active_product.per_day_cost_usd,
        state=OrderState.ACTIVE,
        lab_access_url="",
        lab_credentials={},
    )
    AWXJob.objects.create(
        order_item=item,
        awx_job_id=9991,
        job_type=AWXJobType.PROVISION,
        status=AWXJobStatus.SUCCESS,
        launch_payload={
            "EVENG_BASE_URL": "https://console.example/lab",
            "username": "student",
            "new_password": "secretpass",
        },
        callback_payload={},
    )

    docx_response = client.post(
        f"/api/v1/orders/{order.id}/access-guide/regenerate",
        {"output_format": "docx"},
        format="json",
    )
    assert docx_response.status_code == 200
    docx_payload = docx_response.json()
    assert docx_payload["filename"].endswith(".docx")
    assert docx_payload["mime_type"] == "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    docx_bytes = base64.b64decode(docx_payload["content_base64"])
    assert docx_bytes[:2] == b"PK"

    pdf_response = client.post(
        f"/api/v1/orders/{order.id}/access-guide/regenerate",
        {"output_format": "pdf"},
        format="json",
    )
    assert pdf_response.status_code == 200
    pdf_payload = pdf_response.json()
    assert pdf_payload["filename"].endswith(".pdf")
    assert pdf_payload["mime_type"] == "application/pdf"
    pdf_bytes = base64.b64decode(pdf_payload["content_base64"])
    assert pdf_bytes.startswith(b"%PDF")


def test_order_access_guide_regenerate_rejects_before_delivery(customer: User, active_product: Product):
    client = APIClient()
    client.force_authenticate(user=customer)

    start_time = timezone.now() + timedelta(hours=4)
    order = Order.objects.create(
        customer=customer,
        state=OrderState.PROVISIONING_SCHEDULED,
        total_amount_usd=Decimal("100.00"),
    )
    OrderItem.objects.create(
        order=order,
        product=active_product,
        start_time=start_time,
        end_time=start_time + timedelta(days=active_product.default_duration_days),
        duration_days=active_product.default_duration_days,
        provision_trigger_time=start_time - timedelta(minutes=30),
        unit_price_usd=active_product.per_day_cost_usd,
        state=OrderState.PROVISIONING_SCHEDULED,
    )

    response = client.post(f"/api/v1/orders/{order.id}/access-guide/regenerate", {}, format="json")
    assert response.status_code == 400
    assert "available only after support QA approval and delivery" in response.json()["detail"]
