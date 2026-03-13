from __future__ import annotations

import secrets
from dataclasses import dataclass
from datetime import timedelta

from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.utils import timezone
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.email_templates import get_verification_email_body, get_verification_email_html
from apps.accounts.models import EmailVerificationToken, User, UserRole


class AuthServiceError(Exception):
    pass


class AuthenticationFailedError(AuthServiceError):
    pass


class EmailVerificationError(AuthServiceError):
    pass


class RoleNotAllowedError(AuthServiceError):
    pass


class EmailNotVerifiedError(AuthServiceError):
    pass


@dataclass(frozen=True)
class TokenPair:
    access_token: str
    refresh_token: str


class AuthService:
    REFRESH_COOKIE_NAME = "refresh_token"

    def register_customer(
        self,
        *,
        email: str,
        password: str,
        first_name: str,
        last_name: str,
        phone: str = "",
    ) -> User:
        user = User.objects.create_user(
            email=email,
            password=password,
            first_name=first_name,
            last_name=last_name,
            phone=phone,
            role=UserRole.CUSTOMER,
            email_verified=False,
        )
        verification = self._create_or_rotate_verification_token(user)
        self._send_verification_email(user, verification.token)
        return user

    def verify_email(self, *, email: str, token: str) -> User:
        try:
            user = User.objects.get(email=email.lower())
        except User.DoesNotExist as exc:
            raise EmailVerificationError("Invalid verification credentials") from exc

        try:
            verification = user.email_verification_token
        except EmailVerificationToken.DoesNotExist as exc:
            raise EmailVerificationError("Verification token does not exist") from exc

        if verification.used_at is not None:
            raise EmailVerificationError("Verification token has already been used")
        if verification.expires_at <= timezone.now():
            raise EmailVerificationError("Verification token has expired")
        if not secrets.compare_digest(verification.token, token):
            raise EmailVerificationError("Invalid verification credentials")

        verification.used_at = timezone.now()
        verification.save(update_fields=["used_at", "updated_at"])
        user.email_verified = True
        user.save(update_fields=["email_verified", "updated_at"])
        return user

    def authenticate_user(self, *, email: str, password: str, allowed_roles: set[str]) -> tuple[User, TokenPair]:
        try:
            user = User.objects.get(email=email.lower())
        except User.DoesNotExist as exc:
            raise AuthenticationFailedError("Invalid credentials") from exc

        if not user.is_active or not user.check_password(password):
            raise AuthenticationFailedError("Invalid credentials")
        if not user.email_verified:
            raise EmailNotVerifiedError("Email is not verified")
        if user.role not in allowed_roles:
            raise RoleNotAllowedError("This account cannot use this login endpoint")

        return user, self.issue_token_pair(user)

    @staticmethod
    def issue_token_pair(user: User) -> TokenPair:
        refresh = RefreshToken.for_user(user)
        return TokenPair(access_token=str(refresh.access_token), refresh_token=str(refresh))

    def access_token_from_refresh_token(self, refresh_token: str) -> str:
        try:
            refresh = RefreshToken(refresh_token)
            user_id = refresh.get("user_id")
            user = User.objects.get(id=user_id, is_active=True)
        except (TokenError, User.DoesNotExist) as exc:
            raise AuthenticationFailedError("Invalid refresh token") from exc

        new_refresh = RefreshToken.for_user(user)
        return str(new_refresh.access_token)

    def set_refresh_cookie(self, response, refresh_token: str) -> None:
        response.set_cookie(
            key=self.REFRESH_COOKIE_NAME,
            value=refresh_token,
            max_age=int(settings.SIMPLE_JWT["REFRESH_TOKEN_LIFETIME"].total_seconds()),
            httponly=True,
            secure=not settings.DEBUG,
            samesite="Lax",
            path="/",
        )

    def clear_refresh_cookie(self, response) -> None:
        response.delete_cookie(
            key=self.REFRESH_COOKIE_NAME,
            path="/",
            samesite="Lax",
        )

    def _create_or_rotate_verification_token(self, user: User) -> EmailVerificationToken:
        token = secrets.token_urlsafe(32)
        expires_at = timezone.now() + timedelta(hours=24)
        verification, _ = EmailVerificationToken.objects.update_or_create(
            user=user,
            defaults={"token": token, "expires_at": expires_at, "used_at": None},
        )
        return verification

    @staticmethod
    def _send_verification_email(user: User, token: str) -> None:
        from_email = getattr(settings, "DEFAULT_FROM_EMAIL", "noreply@cloudmylab.local")
        subject = "CloudMyLab - Verify Your Email Address"
        text_content = get_verification_email_body(token, user.email)
        html_content = get_verification_email_html(token, user.email)

        msg = EmailMultiAlternatives(
            subject=subject,
            body=text_content,
            from_email=from_email,
            to=[user.email],
        )
        msg.attach_alternative(html_content, "text/html")
        msg.send(fail_silently=False)
