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
        email="extension-customer@example.com",
        password="Customer123!",
        first_name="Extension",
        last_name="Customer",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def active_order(customer: User) -> Order:
    product = Product.objects.create(
        name="Extension Product",
        description="",
        product_type="network_lab",
        lab_name="extension-lab",
        per_day_cost_usd=Decimal("75.00"),
        default_duration_days=7,
        max_duration_days=7,
        is_active=True,
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )
    order = Order.objects.create(customer=customer, state=OrderState.ACTIVE, total_amount_usd=Decimal("75.00"))
    OrderItem.objects.create(
        order=order,
        product=product,
        start_time=timezone.now() - timedelta(hours=2),
        end_time=timezone.now() + timedelta(hours=5),
        duration_days=1,
        provision_trigger_time=timezone.now() - timedelta(days=1),
        unit_price_usd=Decimal("75.00"),
        state=OrderState.ACTIVE,
    )
    return order


def test_order_extend_creates_extension_checkout(customer: User, active_order: Order):
    client = APIClient()
    client.force_authenticate(user=customer)

    response = client.post(
        f"/api/v1/orders/{active_order.id}/extend",
        {
            "extension_days": 2,
            "success_url": "https://example.com/extended",
            "cancel_url": "https://example.com/cancel",
        },
        format="json",
    )

    assert response.status_code == 201
    payload = response.json()
    assert payload["checkout_url"].startswith("https://example.com/extended")
    assert Decimal(payload["cost_usd"]) == Decimal("150.00")

    extension = OrderExtension.objects.get(id=payload["extension_id"])
    assert extension.order_id == active_order.id
    assert extension.extension_days == 2
    assert extension.cost_usd == Decimal("150.00")
    assert extension.stripe_session_id.startswith("cs_test_")


def test_order_extend_rejects_when_requested_days_exceed_default_duration_cap(customer: User, active_order: Order):
    client = APIClient()
    client.force_authenticate(user=customer)

    response = client.post(
        f"/api/v1/orders/{active_order.id}/extend",
        {
            "extension_days": 8,
            "success_url": "https://example.com/extended",
            "cancel_url": "https://example.com/cancel",
        },
        format="json",
    )

    assert response.status_code == 400
    payload = response.json()
    assert payload["code"] == "extension_days_exceeded"
    assert payload["requested_extension_days"] == 8
    assert payload["remaining_extension_days"] == 7
    assert payload["max_extension_days"] == 7
    assert "up to 7 day" in payload["detail"].lower()


def test_order_detail_includes_extension_allowance_fields(customer: User, active_order: Order):
    client = APIClient()
    client.force_authenticate(user=customer)

    response = client.get(f"/api/v1/orders/{active_order.id}")

    assert response.status_code == 200
    payload = response.json()
    assert payload["max_extension_days"] == 7
    assert payload["remaining_extension_days"] == 7
