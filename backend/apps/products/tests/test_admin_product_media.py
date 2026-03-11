from __future__ import annotations

from decimal import Decimal
from io import BytesIO

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image
from rest_framework.test import APIClient

from apps.accounts.models import User, UserRole
from apps.products.models import Product

pytestmark = pytest.mark.django_db


@pytest.fixture
def admin_user() -> User:
    return User.objects.create_user(
        email="media-admin@example.com",
        password="Admin123!",
        first_name="Media",
        last_name="Admin",
        role=UserRole.ADMIN,
        email_verified=True,
    )


@pytest.fixture
def api_client_admin(admin_user: User) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=admin_user)
    return client


@pytest.fixture
def product() -> Product:
    return Product.objects.create(
        name="Media Product",
        description="",
        product_type="network_lab",
        lab_name="media-lab",
        per_day_cost_usd=Decimal("90.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_active=True,
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )


def _png_upload(name: str = "thumb.png") -> SimpleUploadedFile:
    image = Image.new("RGB", (1200, 800), color=(35, 80, 150))
    buffer = BytesIO()
    image.save(buffer, format="PNG")
    return SimpleUploadedFile(name, buffer.getvalue(), content_type="image/png")


def test_admin_can_upload_product_image(api_client_admin: APIClient, product: Product):
    response = api_client_admin.post(
        f"/api/v1/admin/products/{product.id}/image-upload",
        {"image": _png_upload(), "focus_x": "45", "focus_y": "60"},
        format="multipart",
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["thumbnail_url"]
    assert payload["thumbnail_image"]


def test_admin_can_autogenerate_product_image(api_client_admin: APIClient, product: Product, monkeypatch):
    def _fake_generate(*_args, **_kwargs):
        image = Image.new("RGB", (1600, 900), color=(25, 35, 45))
        buffer = BytesIO()
        image.save(buffer, format="PNG")
        return buffer.getvalue(), "image/png"

    monkeypatch.setattr("apps.products.views.generate_product_image_from_provider", _fake_generate, raising=False)

    response = api_client_admin.post(
        f"/api/v1/admin/products/{product.id}/image-autogenerate",
        {"style_hint": "enterprise data center"},
        format="json",
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["thumbnail_url"]
    assert payload["thumbnail_image"]
