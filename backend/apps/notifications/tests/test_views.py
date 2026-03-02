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
        email="expiry-customer@example.com",
        password="Customer123!",
        first_name="Expiry",
        last_name="Customer",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


def _create_order(customer: User, *, state: str, end_delta_hours: int):
    product = Product.objects.create(
        name=f"Expiry Product {end_delta_hours}",
        description="",
        product_type="network_lab",
        lab_name=f"expiry-lab-{end_delta_hours}",
        per_day_cost_usd=Decimal("50.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_active=True,
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )
    order = Order.objects.create(customer=customer, state=state, total_amount_usd=Decimal("50.00"))
    OrderItem.objects.create(
        order=order,
        product=product,
        start_time=timezone.now() - timedelta(hours=3),
        end_time=timezone.now() + timedelta(hours=end_delta_hours),
        duration_days=1,
        provision_trigger_time=timezone.now() - timedelta(days=1),
        unit_price_usd=Decimal("50.00"),
        state=state,
    )
    return order


def test_notifications_expiry_returns_only_expiring_active_orders(customer: User):
    soon = _create_order(customer, state=OrderState.ACTIVE, end_delta_hours=3)
    _later = _create_order(customer, state=OrderState.EXTENDED, end_delta_hours=30)

    client = APIClient()
    client.force_authenticate(user=customer)

    response = client.get("/api/v1/notifications/expiry?within_hours=6")

    assert response.status_code == 200
    results = response.json()["results"]
    assert len(results) == 1
    assert results[0]["order_id"] == str(soon.id)
