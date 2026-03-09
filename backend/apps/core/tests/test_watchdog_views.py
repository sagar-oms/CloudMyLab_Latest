from __future__ import annotations

from datetime import timedelta
from decimal import Decimal
from uuid import uuid4

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User, UserRole
from apps.awx.models import AWXWebhookLog
from apps.billing.models import StripeWebhookLog
from apps.orders.models import Order, OrderState

pytestmark = pytest.mark.django_db


@pytest.fixture
def staff_user() -> User:
    return User.objects.create_user(
        email="watchdog-staff@example.com",
        password="Staff123!",
        first_name="Watch",
        last_name="Dog",
        role=UserRole.L1_SUPPORT,
        email_verified=True,
    )


@pytest.fixture
def customer_user() -> User:
    return User.objects.create_user(
        email="watchdog-customer@example.com",
        password="Customer123!",
        first_name="Queue",
        last_name="Customer",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def staff_client(staff_user: User) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=staff_user)
    return client


@pytest.fixture
def customer_client(customer_user: User) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=customer_user)
    return client


def test_staff_watchdog_snapshot_contains_heartbeat_and_guardrails(
    settings,
    staff_client: APIClient,
    customer_user: User,
):
    settings.STRIPE_MOCK_MODE = False
    settings.AWX_MOCK_MODE = False
    settings.STRIPE_SECRET_KEY = "sk_test_guardrail"
    settings.STRIPE_WEBHOOK_SECRET = ""
    settings.AWX_BASE_URL = ""
    settings.AWX_TOKEN = ""
    settings.AWX_CALLBACK_URL = ""
    settings.AWX_CALLBACK_SECRET = ""

    Order.objects.create(customer=customer_user, state=OrderState.PENDING_PAYMENT, total_amount_usd=Decimal("100.00"))
    Order.objects.create(customer=customer_user, state=OrderState.PROVISIONING, total_amount_usd=Decimal("100.00"))

    stripe_log = StripeWebhookLog.objects.create(
        stripe_event_id="evt_watchdog_1",
        event_type="payment_intent.succeeded",
        payload={"id": "evt_watchdog_1"},
    )
    StripeWebhookLog.objects.filter(stripe_event_id=stripe_log.stripe_event_id).update(
        processed_at=timezone.now() - timedelta(minutes=90)
    )

    awx_log = AWXWebhookLog.objects.create(
        awx_job_id=9411,
        order_item_id=uuid4(),
        status="success",
    )
    AWXWebhookLog.objects.filter(awx_job_id=awx_log.awx_job_id).update(
        received_at=timezone.now() - timedelta(minutes=80)
    )

    response = staff_client.get("/api/v1/admin/ops/watchdog")

    assert response.status_code == 200
    payload = response.json()
    assert payload["stripe_listener"]["mode"] == "real"
    assert payload["awx_callback"]["mode"] == "awx"
    assert payload["stripe_listener"]["related_backlog"] == 1
    assert payload["awx_callback"]["related_backlog"] == 1
    assert any(item["id"] == "stripe_runtime_config" and item["status"] == "critical" for item in payload["guardrails"])
    assert any(item["id"] == "awx_runtime_config" and item["status"] == "critical" for item in payload["guardrails"])


def test_staff_can_run_one_click_health_checks(staff_client: APIClient):
    response = staff_client.post("/api/v1/admin/ops/health-checks/run", {}, format="json")

    assert response.status_code == 200
    payload = response.json()
    assert "executed_at" in payload
    assert payload["overall_status"] in {"ok", "warning", "critical"}
    assert payload["summary"]["pass_count"] + payload["summary"]["warn_count"] + payload["summary"]["fail_count"] == len(
        payload["checks"]
    )

    check_ids = {check["id"] for check in payload["checks"]}
    assert "database_connectivity" in check_ids
    assert "redis_connectivity" in check_ids
    assert "stripe_listener_heartbeat" in check_ids
    assert "awx_callback_heartbeat" in check_ids


def test_customer_cannot_access_ops_watchdog(customer_client: APIClient):
    response = customer_client.get("/api/v1/admin/ops/watchdog")
    assert response.status_code == 403
