from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User, UserRole
from apps.orders.models import Order, OrderExtension, OrderItem, OrderState
from apps.products.models import Product

pytestmark = pytest.mark.django_db


@pytest.fixture
def customer() -> User:
    return User.objects.create_user(
        email="extension-webhook@example.com",
        password="Customer123!",
        first_name="Extension",
        last_name="Webhook",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def extension_context(customer: User):
    product = Product.objects.create(
        name="Extension Webhook Product",
        description="",
        product_type="network_lab",
        lab_name="extension-webhook-lab",
        per_day_cost_usd=Decimal("80.00"),
        default_duration_days=7,
        max_duration_days=7,
        is_active=True,
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )
    order = Order.objects.create(customer=customer, state=OrderState.ACTIVE, total_amount_usd=Decimal("80.00"))
    item = OrderItem.objects.create(
        order=order,
        product=product,
        start_time=timezone.now() - timedelta(hours=2),
        end_time=timezone.now() + timedelta(hours=4),
        duration_days=1,
        provision_trigger_time=timezone.now() - timedelta(days=1),
        unit_price_usd=Decimal("80.00"),
        state=OrderState.ACTIVE,
    )
    extension = OrderExtension.objects.create(
        order=order,
        extension_days=2,
        cost_usd=Decimal("160.00"),
        stripe_session_id="cs_test_extension",
    )
    return order, item, extension


def test_stripe_webhook_extension_payment_extends_order(extension_context):
    order, item, extension = extension_context
    original_end_time = item.end_time

    client = APIClient()
    payload = {
        "id": "evt_extension_1",
        "type": "payment_intent.succeeded",
        "data": {
            "object": {
                "id": "pi_extension_1",
                "metadata": {
                    "payment_scope": "extension",
                    "order_id": str(order.id),
                    "extension_id": str(extension.id),
                },
            }
        },
    }

    response = client.post("/api/v1/webhooks/stripe", payload, format="json")

    assert response.status_code == 200
    order.refresh_from_db()
    item.refresh_from_db()
    extension.refresh_from_db()

    assert extension.paid_at is not None
    assert extension.stripe_payment_intent_id == "pi_extension_1"
    assert order.state == OrderState.EXTENDED
    assert item.state == OrderState.EXTENDED
    assert item.end_time == original_end_time + timedelta(days=2)
