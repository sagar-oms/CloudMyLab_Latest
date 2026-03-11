from __future__ import annotations

from datetime import datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from django.utils import timezone
from freezegun import freeze_time
from rest_framework.test import APIClient

from apps.products.models import Product

pytestmark = pytest.mark.django_db


@pytest.fixture
def api_client() -> APIClient:
    return APIClient()


@pytest.fixture
def product() -> Product:
    return Product.objects.create(
        name="Core Network Lab",
        description="",
        product_type="network_lab",
        lab_name="core_network_lab",
        per_day_cost_usd=Decimal("99.00"),
        default_duration_days=1,
        max_duration_days=14,
        is_active=True,
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={"lab_type": "core"},
    )


def test_products_list_returns_only_active_products(api_client: APIClient):
    active = Product.objects.create(
        name="Active Lab",
        description="",
        product_type="network_lab",
        lab_name="active_lab",
        per_day_cost_usd=Decimal("50.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_featured=True,
        is_active=True,
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )
    Product.objects.create(
        name="Inactive Lab",
        description="",
        product_type="network_lab",
        lab_name="inactive_lab",
        per_day_cost_usd=Decimal("60.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_active=False,
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )

    response = api_client.get("/api/v1/products")

    assert response.status_code == 200
    body = response.json()
    assert body["count"] == 1
    assert body["results"][0]["id"] == str(active.id)
    assert body["results"][0]["is_featured"] is True


def test_product_detail_returns_active_product(api_client: APIClient, product: Product):
    response = api_client.get(f"/api/v1/products/{product.id}")

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == str(product.id)
    assert body["name"] == product.name


def test_product_detail_returns_404_for_inactive_product(api_client: APIClient):
    inactive = Product.objects.create(
        name="Inactive Detail Lab",
        description="",
        product_type="network_lab",
        lab_name="inactive_detail_lab",
        per_day_cost_usd=Decimal("70.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_active=False,
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )

    response = api_client.get(f"/api/v1/products/{inactive.id}")

    assert response.status_code == 404


@freeze_time("2026-03-02 10:15:00")
def test_schedule_slots_respects_lead_time_and_horizon(api_client: APIClient, product: Product, settings):
    settings.PROVISIONING_LEAD_TIME_MINUTES = 120
    settings.BOOKING_HORIZON_DAYS = 2

    response = api_client.get(
        f"/api/v1/products/{product.id}/schedule-slots",
        {"start_date": "2026-03-02", "duration_days": 1},
    )

    assert response.status_code == 200
    slots = response.json()["slots"]

    lead_time = timezone.now() + timedelta(minutes=settings.PROVISIONING_LEAD_TIME_MINUTES)
    horizon = timezone.now() + timedelta(days=settings.BOOKING_HORIZON_DAYS)

    assert slots
    assert all(lead_time <= datetime.fromisoformat(s.replace("Z", "+00:00")) <= horizon for s in slots)


@freeze_time("2026-03-02 10:15:00")
def test_schedule_slots_returns_empty_beyond_horizon(api_client: APIClient, product: Product, settings):
    settings.PROVISIONING_LEAD_TIME_MINUTES = 60
    settings.BOOKING_HORIZON_DAYS = 1

    response = api_client.get(
        f"/api/v1/products/{product.id}/schedule-slots",
        {"start_date": "2026-03-10", "duration_days": 1},
    )

    assert response.status_code == 200
    assert response.json()["slots"] == []


def test_schedule_slots_rejects_duration_above_product_max(api_client: APIClient, product: Product):
    response = api_client.get(
        f"/api/v1/products/{product.id}/schedule-slots",
        {"start_date": "2026-03-02", "duration_days": product.max_duration_days + 1},
    )

    assert response.status_code == 400
    assert "max_duration_days" in response.json()["detail"]


def test_schedule_slots_rejects_offline_product(api_client: APIClient):
    offline_product = Product.objects.create(
        name="Offline Lab",
        description="",
        product_type="network_lab",
        lab_name="offline_lab",
        per_day_cost_usd=Decimal("70.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_active=True,
        marketplace_status="OFFLINE",
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )

    response = api_client.get(
        f"/api/v1/products/{offline_product.id}/schedule-slots",
        {"start_date": "2026-03-03", "duration_days": 1},
    )

    assert response.status_code == 409
    assert response.json()["code"] == "product_offline"
    assert "offline" in response.json()["detail"].lower()


@freeze_time("2026-03-02 00:00:00")
def test_schedule_slots_use_two_hour_boundaries(api_client: APIClient, product: Product, settings):
    settings.PROVISIONING_LEAD_TIME_MINUTES = 0
    settings.BOOKING_HORIZON_DAYS = 2

    response = api_client.get(
        f"/api/v1/products/{product.id}/schedule-slots",
        {"start_date": "2026-03-03", "duration_days": 1},
    )

    assert response.status_code == 200
    slots = response.json()["slots"]
    assert slots

    parsed_slots = [datetime.fromisoformat(slot.replace("Z", "+00:00")) for slot in slots]
    assert all(slot.minute == 0 for slot in parsed_slots)
    assert all(slot.hour % 2 == 0 for slot in parsed_slots)


@freeze_time("2026-03-02 00:00:00")
def test_schedule_slots_respect_requested_timezone_boundaries(api_client: APIClient, product: Product, settings):
    settings.PROVISIONING_LEAD_TIME_MINUTES = 0
    settings.BOOKING_HORIZON_DAYS = 2

    response = api_client.get(
        f"/api/v1/products/{product.id}/schedule-slots",
        {"start_date": "2026-03-03", "duration_days": 1, "timezone": "Asia/Kolkata"},
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["timezone"] == "Asia/Kolkata"
    slots = payload["slots"]
    assert slots

    local_slots = [datetime.fromisoformat(slot.replace("Z", "+00:00")).astimezone(ZoneInfo("Asia/Kolkata")) for slot in slots]
    assert all(slot.minute == 0 for slot in local_slots)
    assert all(slot.hour % 2 == 0 for slot in local_slots)
