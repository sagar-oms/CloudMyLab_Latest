from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User, UserRole
from apps.orders.models import Order, OrderItem, OrderState
from apps.products.models import Product

pytestmark = pytest.mark.django_db


@pytest.fixture
def customer() -> User:
    return User.objects.create_user(
        email="checkout-customer@example.com",
        password="Customer123!",
        first_name="Checkout",
        last_name="Customer",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def pending_order(customer: User) -> Order:
    product = Product.objects.create(
        name="Checkout Product",
        description="",
        product_type="network_lab",
        lab_name="checkout-lab",
        per_day_cost_usd=Decimal("100.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_active=True,
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )
    order = Order.objects.create(customer=customer, state=OrderState.PENDING_PAYMENT, total_amount_usd=Decimal("100.00"))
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


def test_checkout_session_returns_url_and_session_id(customer: User, pending_order: Order):
    client = APIClient()
    client.force_authenticate(user=customer)

    response = client.post(
        "/api/v1/checkout/session",
        {
            "order_id": str(pending_order.id),
            "success_url": "https://example.com/success",
            "cancel_url": "https://example.com/cancel",
        },
        format="json",
    )

    assert response.status_code == 201
    assert response.json()["checkout_url"].startswith("https://example.com/success")
    assert response.json()["stripe_session_id"].startswith("cs_test_")


def test_apply_coupon_returns_400_while_disabled(customer: User, pending_order: Order):
    client = APIClient()
    client.force_authenticate(user=customer)

    response = client.post(
        "/api/v1/checkout/apply-coupon",
        {
            "order_id": str(pending_order.id),
            "coupon_code": "CML10",
        },
        format="json",
    )

    assert response.status_code == 400
    assert "not enabled" in response.json()["detail"]


def test_checkout_session_rejects_order_when_product_is_offline(customer: User, pending_order: Order):
    order_item = pending_order.items.select_related("product").first()
    assert order_item is not None
    order_item.product.marketplace_status = "OFFLINE"
    order_item.product.save(update_fields=["marketplace_status", "updated_at"])
    client = APIClient()
    client.force_authenticate(user=customer)

    response = client.post(
        "/api/v1/checkout/session",
        {
            "order_id": str(pending_order.id),
            "success_url": "https://example.com/success",
            "cancel_url": "https://example.com/cancel",
        },
        format="json",
    )

    assert response.status_code == 409
    assert response.json()["code"] == "product_offline"
    assert "offline" in response.json()["detail"].lower()
