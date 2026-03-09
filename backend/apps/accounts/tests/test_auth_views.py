from __future__ import annotations

from datetime import timedelta
from unittest.mock import patch

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import EmailVerificationToken, User, UserRole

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
