from __future__ import annotations

import uuid
from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User, UserRole
from apps.billing.models import StripeWebhookLog
from apps.orders.models import Order, OrderExtension, OrderItem, OrderState
from apps.products.models import Product

pytestmark = pytest.mark.django_db


@pytest.fixture
def admin_user() -> User:
    return User.objects.create_user(
        email="stripe-admin@example.com",
        password="Admin123!",
        first_name="Stripe",
        last_name="Admin",
        role=UserRole.ADMIN,
        email_verified=True,
    )


@pytest.fixture
def customer() -> User:
    return User.objects.create_user(
        email="stripe-customer@example.com",
        password="Customer123!",
        first_name="Stripe",
        last_name="Customer",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def product() -> Product:
    return Product.objects.create(
        name="Stripe Reconciliation Lab",
        description="",
        product_type="network_lab",
        lab_name="stripe-recon-lab",
        per_day_cost_usd=Decimal("99.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_active=True,
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )


@pytest.fixture
def paid_order(customer: User, product: Product) -> Order:
    now = timezone.now()
    order = Order.objects.create(
        customer=customer,
        state=OrderState.PROVISIONING_SCHEDULED,
        total_amount_usd=Decimal("99.00"),
        stripe_payment_intent_id="pi_match_order",
        payment_confirmed_at=now - timedelta(hours=2),
    )
    OrderItem.objects.create(
        order=order,
        product=product,
        start_time=now + timedelta(hours=2),
        end_time=now + timedelta(days=1, hours=2),
        duration_days=1,
        provision_trigger_time=now + timedelta(minutes=30),
        unit_price_usd=Decimal("99.00"),
        state=OrderState.PROVISIONING_SCHEDULED,
    )
    return order


@pytest.fixture
def paid_extension(paid_order: Order) -> OrderExtension:
    return OrderExtension.objects.create(
        order=paid_order,
        extension_days=1,
        cost_usd=Decimal("30.00"),
        stripe_session_id="cs_ext_1",
        stripe_payment_intent_id="pi_match_extension",
        paid_at=timezone.now() - timedelta(hours=1),
    )


def test_admin_stripe_reconciliation_requires_admin(customer: User):
    client = APIClient()
    client.force_authenticate(user=customer)

    response = client.get("/api/v1/admin/stripe/reconciliation")
    assert response.status_code == 403


def test_admin_stripe_reconciliation_returns_summary_and_rows(
    admin_user: User,
    paid_order: Order,
    paid_extension: OrderExtension,
):
    StripeWebhookLog.objects.create(
        stripe_event_id="evt_matched_order",
        event_type="payment_intent.succeeded",
        payload={
            "id": "evt_matched_order",
            "type": "payment_intent.succeeded",
            "data": {
                "object": {
                    "id": "pi_match_order",
                    "amount": 9900,
                    "currency": "usd",
                    "status": "succeeded",
                    "metadata": {
                        "payment_scope": "order",
                        "order_id": str(paid_order.id),
                    },
                }
            },
        },
    )
    StripeWebhookLog.objects.create(
        stripe_event_id="evt_matched_extension",
        event_type="payment_intent.succeeded",
        payload={
            "id": "evt_matched_extension",
            "type": "payment_intent.succeeded",
            "data": {
                "object": {
                    "id": "pi_match_extension",
                    "amount": 3000,
                    "currency": "usd",
                    "status": "succeeded",
                    "metadata": {
                        "payment_scope": "extension",
                        "order_id": str(paid_order.id),
                        "extension_id": str(paid_extension.id),
                    },
                }
            },
        },
    )
    StripeWebhookLog.objects.create(
        stripe_event_id="evt_missing",
        event_type="payment_intent.succeeded",
        payload={
            "id": "evt_missing",
            "type": "payment_intent.succeeded",
            "data": {
                "object": {
                    "id": "pi_missing",
                    "amount": 4500,
                    "currency": "usd",
                    "status": "succeeded",
                    "metadata": {
                        "payment_scope": "order",
                        "order_id": str(uuid.uuid4()),
                    },
                }
            },
        },
    )

    client = APIClient()
    client.force_authenticate(user=admin_user)

    response = client.get("/api/v1/admin/stripe/reconciliation")
    assert response.status_code == 200
    payload = response.json()

    assert payload["summary"]["total_events"] == 3
    assert payload["summary"]["matched_events"] == 2
    assert payload["summary"]["missing_events"] == 1
    assert payload["summary"]["daily_revenue_7d_usd"] == "129.00"

    rows = payload["rows"]
    assert len(rows) == 3
    assert rows[0]["raw_payload"]

    by_event = {row["stripe_event_id"]: row for row in rows}
    assert by_event["evt_matched_order"]["reconciliation_status"] == "MATCHED"
    assert by_event["evt_matched_order"]["order_id"] == str(paid_order.id)
    assert by_event["evt_matched_order"]["lab_name"] == "Stripe Reconciliation Lab"
    assert by_event["evt_matched_extension"]["reconciliation_status"] == "MATCHED"
    assert by_event["evt_matched_extension"]["extension_id"] == str(paid_extension.id)
    assert by_event["evt_matched_extension"]["lab_name"] == "Stripe Reconciliation Lab"
    assert by_event["evt_missing"]["reconciliation_status"] == "MISSING"
    assert by_event["evt_missing"]["lab_name"] == ""


def test_admin_stripe_reconciliation_sync_endpoint(admin_user: User):
    client = APIClient()
    client.force_authenticate(user=admin_user)

    response = client.post("/api/v1/admin/stripe/reconciliation/sync", {}, format="json")
    assert response.status_code == 200
    payload = response.json()
    assert payload["synced"] is True
