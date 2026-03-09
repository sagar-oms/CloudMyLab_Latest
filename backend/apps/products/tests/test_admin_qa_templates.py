from __future__ import annotations

from decimal import Decimal

import pytest
from rest_framework.test import APIClient

from apps.accounts.models import User, UserRole
from apps.products.models import Product, QAChecklistTemplate

pytestmark = pytest.mark.django_db


@pytest.fixture
def admin_user() -> User:
    return User.objects.create_user(
        email="qa-admin@example.com",
        password="Admin123!",
        first_name="Qa",
        last_name="Admin",
        role=UserRole.ADMIN,
        email_verified=True,
    )


@pytest.fixture
def support_user() -> User:
    return User.objects.create_user(
        email="qa-support@example.com",
        password="Support123!",
        first_name="Qa",
        last_name="Support",
        role=UserRole.L1_SUPPORT,
        email_verified=True,
    )


@pytest.fixture
def api_client_admin(admin_user: User) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=admin_user)
    return client


@pytest.fixture
def api_client_support(support_user: User) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=support_user)
    return client


@pytest.fixture
def product() -> Product:
    return Product.objects.create(
        name="QA Config Product",
        description="",
        product_type="network_lab",
        lab_name="qa-config-lab",
        per_day_cost_usd=Decimal("90.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_active=True,
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )


def test_admin_can_list_products(api_client_admin: APIClient, product: Product):
    response = api_client_admin.get("/api/v1/admin/products")

    assert response.status_code == 200
    payload = response.json()
    assert payload["count"] >= 1
    assert any(row["id"] == str(product.id) for row in payload["results"])


def test_support_cannot_access_admin_product_list(api_client_support: APIClient):
    response = api_client_support.get("/api/v1/admin/products")

    assert response.status_code == 403


def test_admin_can_create_and_list_qa_template(api_client_admin: APIClient, product: Product):
    create_response = api_client_admin.post(
        f"/api/v1/admin/products/{product.id}/qa-templates",
        {
            "checklist_key": "license_validation",
            "label": "License Validation",
            "description": "Verify license state",
            "is_required": True,
            "order": 10,
        },
        format="json",
    )

    assert create_response.status_code == 201
    created = create_response.json()
    assert created["checklist_key"] == "license_validation"
    assert created["product"] == str(product.id)

    list_response = api_client_admin.get(f"/api/v1/admin/products/{product.id}/qa-templates")
    assert list_response.status_code == 200
    results = list_response.json()["results"]
    assert len(results) == 1
    assert results[0]["checklist_key"] == "license_validation"


def test_admin_create_qa_template_rejects_duplicate_key(api_client_admin: APIClient, product: Product):
    QAChecklistTemplate.objects.create(
        product=product,
        checklist_key="console_access",
        label="Console Access",
        description="",
        is_required=True,
        order=1,
    )

    response = api_client_admin.post(
        f"/api/v1/admin/products/{product.id}/qa-templates",
        {
            "checklist_key": "console_access",
            "label": "Console Access Duplicate",
            "description": "",
            "is_required": True,
            "order": 2,
        },
        format="json",
    )

    assert response.status_code == 400
    assert "unique" in response.json()["detail"]


def test_admin_can_patch_and_delete_qa_template(api_client_admin: APIClient, product: Product):
    template = QAChecklistTemplate.objects.create(
        product=product,
        checklist_key="inventory_sync",
        label="Inventory Sync",
        description="",
        is_required=True,
        order=3,
    )

    patch_response = api_client_admin.patch(
        f"/api/v1/admin/products/{product.id}/qa-templates/{template.id}",
        {
            "label": "Inventory Verification",
            "description": "Verify inventory against order",
            "is_required": False,
            "order": 7,
        },
        format="json",
    )

    assert patch_response.status_code == 200
    payload = patch_response.json()
    assert payload["label"] == "Inventory Verification"
    assert payload["description"] == "Verify inventory against order"
    assert payload["is_required"] is False
    assert payload["order"] == 7

    delete_response = api_client_admin.delete(f"/api/v1/admin/products/{product.id}/qa-templates/{template.id}")
    assert delete_response.status_code == 204
    assert QAChecklistTemplate.objects.filter(id=template.id).exists() is False
