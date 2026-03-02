from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User, UserRole
from apps.orders.models import Order, OrderState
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
    assert order.total_amount_usd == Decimal("200.00")
    assert order.items.count() == 1
