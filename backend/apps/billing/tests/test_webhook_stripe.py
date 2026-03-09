from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User, UserRole
from apps.billing.models import StripeWebhookLog
from apps.orders.models import Order, OrderItem, OrderState
from apps.products.models import Product

pytestmark = pytest.mark.django_db


@pytest.fixture
def customer() -> User:
    return User.objects.create_user(
        email="webhook-customer@example.com",
        password="Customer123!",
        first_name="Webhook",
        last_name="Customer",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def order(customer: User) -> Order:
    product = Product.objects.create(
        name="Webhook Product",
        description="",
        product_type="network_lab",
        lab_name="webhook-lab",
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
        state=OrderState.PENDING_PAYMENT,
        total_amount_usd=Decimal("100.00"),
    )
    OrderItem.objects.create(
        order=order,
        product=product,
        start_time=timezone.now() + timedelta(hours=4),
        end_time=timezone.now() + timedelta(days=1, hours=4),
        duration_days=1,
        provision_trigger_time=timezone.now() + timedelta(hours=2),
        unit_price_usd=Decimal("100.00"),
        state=OrderState.PENDING_PAYMENT,
    )
    return order


def test_stripe_webhook_succeeded_transitions_order_and_logs_idempotency(order: Order):
    client = APIClient()

    payload = {
        "id": "evt_test_1",
        "type": "payment_intent.succeeded",
        "data": {
            "object": {
                "id": "pi_test_1",
                "metadata": {
                    "payment_scope": "order",
                    "order_id": str(order.id),
                },
            }
        },
    }

    response = client.post("/api/v1/webhooks/stripe", payload, format="json")

    assert response.status_code == 200
    order.refresh_from_db()
    assert order.state == OrderState.PROVISIONING_SCHEDULED
    assert order.payment_confirmed_at is not None
    assert StripeWebhookLog.objects.filter(stripe_event_id="evt_test_1").exists()


def test_stripe_webhook_duplicate_event_is_idempotent(order: Order):
    client = APIClient()

    payload = {
        "id": "evt_test_2",
        "type": "payment_intent.succeeded",
        "data": {
            "object": {
                "id": "pi_test_2",
                "metadata": {
                    "payment_scope": "order",
                    "order_id": str(order.id),
                },
            }
        },
    }

    first = client.post("/api/v1/webhooks/stripe", payload, format="json")
    second = client.post("/api/v1/webhooks/stripe", payload, format="json")

    assert first.status_code == 200
    assert second.status_code == 200
    assert StripeWebhookLog.objects.filter(stripe_event_id="evt_test_2").count() == 1


def test_stripe_checkout_session_completed_transitions_order(order: Order):
    client = APIClient()

    payload = {
        "id": "evt_test_3",
        "type": "checkout.session.completed",
        "data": {
            "object": {
                "id": "cs_test_3",
                "payment_intent": "pi_test_3",
                "metadata": {
                    "payment_scope": "order",
                    "order_id": str(order.id),
                },
            }
        },
    }

    response = client.post("/api/v1/webhooks/stripe", payload, format="json")

    assert response.status_code == 200
    order.refresh_from_db()
    assert order.state == OrderState.PROVISIONING_SCHEDULED
    assert order.stripe_payment_intent_id == "pi_test_3"
    assert StripeWebhookLog.objects.filter(stripe_event_id="evt_test_3").exists()
