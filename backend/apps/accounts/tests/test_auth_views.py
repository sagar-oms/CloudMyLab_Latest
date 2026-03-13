from __future__ import annotations

from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import EmailVerificationToken, User, UserRole
from apps.orders.models import Order, OrderExtension, OrderItem, OrderState
from apps.products.models import Product

pytestmark = pytest.mark.django_db


def create_user(*, email: str, password: str, role: str, verified: bool) -> User:
    return User.objects.create_user(
        email=email,
        password=password,
        first_name="Test",
        last_name="User",
        role=role,
        email_verified=verified,
    )


@patch("apps.accounts.services.AuthService._send_verification_email")
def test_register_creates_customer_and_verification_token(_send_email_mock):
    client = APIClient()

    response = client.post(
        "/api/v1/auth/register",
        {
            "email": "customer@example.com",
            "password": "StrongPass123",
            "first_name": "Customer",
            "last_name": "One",
            "phone": "",
        },
        format="json",
    )

    assert response.status_code == 201
    assert response.json()["message"] == "Verification email sent"

    user = User.objects.get(email="customer@example.com")
    assert user.role == UserRole.CUSTOMER
    assert user.email_verified is False
    assert EmailVerificationToken.objects.filter(user=user).exists()


@patch("apps.accounts.services.AuthService._send_verification_email")
def test_register_rejects_duplicate_email(_send_email_mock):
    client = APIClient()
    create_user(
        email="existing@example.com",
        password="StrongPass123",
        role=UserRole.CUSTOMER,
        verified=False,
    )

    response = client.post(
        "/api/v1/auth/register",
        {
            "email": "existing@example.com",
            "password": "StrongPass123",
            "first_name": "Existing",
            "last_name": "User",
            "phone": "",
        },
        format="json",
    )

    assert response.status_code == 400
    assert "email" in response.json()
    assert response.json()["email"][0] == "An account with this email already exists."


def test_verify_email_marks_user_verified_and_token_used():
    client = APIClient()
    user = create_user(
        email="verify@example.com",
        password="StrongPass123",
        role=UserRole.CUSTOMER,
        verified=False,
    )
    token = EmailVerificationToken.objects.create(
        user=user,
        token="verify-token",
        expires_at=timezone.now() + timedelta(hours=1),
    )

    response = client.post(
        "/api/v1/auth/verify-email",
        {"email": user.email, "token": token.token},
        format="json",
    )

    assert response.status_code == 200
    user.refresh_from_db()
    token.refresh_from_db()
    assert user.email_verified is True
    assert token.used_at is not None


def test_customer_login_returns_access_token_and_refresh_cookie():
    client = APIClient()
    user = create_user(
        email="customer-login@example.com",
        password="StrongPass123",
        role=UserRole.CUSTOMER,
        verified=True,
    )

    response = client.post(
        "/api/v1/auth/login",
        {"email": user.email, "password": "StrongPass123"},
        format="json",
    )

    assert response.status_code == 200
    assert "access_token" in response.json()
    assert response.json()["user"]["role"] == UserRole.CUSTOMER
    assert "refresh_token" in response.cookies


def test_staff_login_returns_access_token_for_staff_user():
    client = APIClient()
    user = create_user(
        email="staff-login@example.com",
        password="StrongPass123",
        role=UserRole.L1_SUPPORT,
        verified=True,
    )

    response = client.post(
        "/api/v1/auth/staff-login",
        {"email": user.email, "password": "StrongPass123"},
        format="json",
    )

    assert response.status_code == 200
    assert response.json()["user"]["role"] == UserRole.L1_SUPPORT


def test_customer_login_rejects_staff_account_with_403():
    client = APIClient()
    user = create_user(
        email="staff-on-customer-login@example.com",
        password="StrongPass123",
        role=UserRole.ADMIN,
        verified=True,
    )

    response = client.post(
        "/api/v1/auth/login",
        {"email": user.email, "password": "StrongPass123"},
        format="json",
    )

    assert response.status_code == 403


def test_staff_login_rejects_customer_account_with_403():
    client = APIClient()
    user = create_user(
        email="customer-on-staff-login@example.com",
        password="StrongPass123",
        role=UserRole.CUSTOMER,
        verified=True,
    )

    response = client.post(
        "/api/v1/auth/staff-login",
        {"email": user.email, "password": "StrongPass123"},
        format="json",
    )

    assert response.status_code == 403


def test_refresh_returns_new_access_token_from_cookie():
    client = APIClient()
    user = create_user(
        email="refresh@example.com",
        password="StrongPass123",
        role=UserRole.CUSTOMER,
        verified=True,
    )

    login_response = client.post(
        "/api/v1/auth/login",
        {"email": user.email, "password": "StrongPass123"},
        format="json",
    )
    assert login_response.status_code == 200

    refresh_response = client.post("/api/v1/auth/refresh", {}, format="json")
    assert refresh_response.status_code == 200
    assert "access_token" in refresh_response.json()


def test_logout_clears_refresh_cookie():
    client = APIClient()
    user = create_user(
        email="logout@example.com",
        password="StrongPass123",
        role=UserRole.CUSTOMER,
        verified=True,
    )

    login_response = client.post(
        "/api/v1/auth/login",
        {"email": user.email, "password": "StrongPass123"},
        format="json",
    )
    assert login_response.status_code == 200

    logout_response = client.post("/api/v1/auth/logout", {}, format="json")
    assert logout_response.status_code == 200
    assert "refresh_token" in logout_response.cookies


def test_profile_returns_authenticated_user():
    client = APIClient()
    user = create_user(
        email="profile@example.com",
        password="StrongPass123",
        role=UserRole.CUSTOMER,
        verified=True,
    )
    client.force_authenticate(user=user)

    response = client.get("/api/v1/profile")

    assert response.status_code == 200
    assert response.json()["email"] == user.email


def test_profile_patch_updates_user_settings():
    client = APIClient()
    user = create_user(
        email="profile-update@example.com",
        password="StrongPass123",
        role=UserRole.CUSTOMER,
        verified=True,
    )
    client.force_authenticate(user=user)

    response = client.patch(
        "/api/v1/profile",
        {
            "first_name": "Updated",
            "last_name": "Profile",
            "phone": "+1 555-1234",
            "timezone": "Asia/Kolkata",
            "notification_order_updates": True,
            "notification_product_updates": False,
            "notification_security_alerts": True,
        },
        format="json",
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["first_name"] == "Updated"
    assert payload["last_name"] == "Profile"
    assert payload["timezone"] == "Asia/Kolkata"
    assert payload["notification_product_updates"] is False

    user.refresh_from_db()
    assert user.first_name == "Updated"
    assert user.timezone == "Asia/Kolkata"
    assert user.notification_product_updates is False


def test_profile_patch_rejects_invalid_timezone():
    client = APIClient()
    user = create_user(
        email="profile-timezone-invalid@example.com",
        password="StrongPass123",
        role=UserRole.CUSTOMER,
        verified=True,
    )
    client.force_authenticate(user=user)

    response = client.patch("/api/v1/profile", {"timezone": "Invalid/Zone"}, format="json")

    assert response.status_code == 400
    assert "timezone" in response.json()


def test_change_password_requires_correct_current_password():
    client = APIClient()
    user = create_user(
        email="change-password@example.com",
        password="StrongPass123",
        role=UserRole.CUSTOMER,
        verified=True,
    )
    client.force_authenticate(user=user)

    response = client.post(
        "/api/v1/profile/change-password",
        {
            "current_password": "WrongPass123",
            "new_password": "NextStrongPass123",
            "confirm_new_password": "NextStrongPass123",
        },
        format="json",
    )

    assert response.status_code == 400
    assert response.json()["detail"] == "Current password is incorrect."


def test_change_password_updates_password_hash():
    client = APIClient()
    user = create_user(
        email="change-password-success@example.com",
        password="StrongPass123",
        role=UserRole.CUSTOMER,
        verified=True,
    )
    client.force_authenticate(user=user)

    response = client.post(
        "/api/v1/profile/change-password",
        {
            "current_password": "StrongPass123",
            "new_password": "NextStrongPass123",
            "confirm_new_password": "NextStrongPass123",
        },
        format="json",
    )

    assert response.status_code == 200
    user.refresh_from_db()
    assert user.check_password("NextStrongPass123") is True


def test_profile_billing_returns_order_and_extension_transactions():
    client = APIClient()
    customer = create_user(
        email="billing@example.com",
        password="StrongPass123",
        role=UserRole.CUSTOMER,
        verified=True,
    )
    product = Product.objects.create(
        name="Billing Product",
        description="",
        product_type="network_lab",
        lab_name="billing-lab",
        per_day_cost_usd=Decimal("99.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_active=True,
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )
    order = Order.objects.create(
        customer=customer,
        state=OrderState.ACTIVE,
        total_amount_usd=Decimal("198.00"),
        payment_confirmed_at=timezone.now() - timedelta(days=2),
    )
    OrderItem.objects.create(
        order=order,
        product=product,
        start_time=timezone.now() - timedelta(days=2),
        end_time=timezone.now() - timedelta(days=1),
        duration_days=1,
        provision_trigger_time=timezone.now() - timedelta(days=3),
        unit_price_usd=Decimal("198.00"),
        state=OrderState.ACTIVE,
    )
    OrderExtension.objects.create(
        order=order,
        extension_days=1,
        cost_usd=Decimal("99.00"),
        stripe_session_id="cs_ext_test",
        stripe_payment_intent_id="pi_ext_test",
        paid_at=timezone.now() - timedelta(days=1),
    )

    client.force_authenticate(user=customer)
    response = client.get("/api/v1/profile/billing")

    assert response.status_code == 200
    payload = response.json()
    assert payload["summary"]["base_orders_paid_usd"] == "198.00"
    assert payload["summary"]["extensions_paid_usd"] == "99.00"
    assert payload["summary"]["total_paid_usd"] == "297.00"
    assert payload["summary"]["transaction_count"] == 2
    assert len(payload["transactions"]) == 2
    assert {entry["type"] for entry in payload["transactions"]} == {"ORDER", "EXTENSION"}


@patch("apps.accounts.services.EmailMultiAlternatives.send")
def test_register_sends_html_email_with_verification_token(_send_mock):
    client = APIClient()

    response = client.post(
        "/api/v1/auth/register",
        {
            "email": "verify-html@example.com",
            "password": "StrongPass123",
            "first_name": "Email",
            "last_name": "Tester",
            "phone": "",
        },
        format="json",
    )

    assert response.status_code == 201
    assert _send_mock.called

    # Verify email was sent with both text and HTML
    call_args = _send_mock.call_args
    assert call_args is not None
    email_msg = call_args[0][0] if call_args[0] else None
    assert email_msg is not None

    user = User.objects.get(email="verify-html@example.com")
    token = EmailVerificationToken.objects.get(user=user)

    # Verify token is in the email alternatives (HTML version)
    assert token.token in str(email_msg.alternatives)
