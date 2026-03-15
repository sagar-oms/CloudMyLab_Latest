from __future__ import annotations

import logging
import secrets
from dataclasses import dataclass
from datetime import timedelta

logger = logging.getLogger(__name__)

from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.utils import timezone
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.email_templates import (
    get_admin_password_reset_email_body,
    get_admin_password_reset_email_html,
    get_password_reset_email_body,
    get_password_reset_email_html,
    get_verification_email_body,
    get_verification_email_html,
)
from apps.accounts.models import EmailVerificationToken, PasswordResetToken, User, UserRole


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


class PasswordResetError(AuthServiceError):
    pass


class AccountDeactivatedError(AuthServiceError):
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

        if not user.is_active:
            raise AccountDeactivatedError("Your account has been deactivated. Please contact support@cloudmylab.com")
        if not user.check_password(password):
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

    def request_password_reset(self, *, email: str) -> None:
        try:
            user = User.objects.get(email=email.lower())
        except User.DoesNotExist:
            return  # silently ignore unknown emails
        reset_token = self._create_or_rotate_password_reset_token(user)
        try:
            self._send_password_reset_email(user, reset_token.token)
        except Exception:
            logger.exception("Failed to send password reset email to %s", user.email)

    def confirm_password_reset(self, *, email: str, token: str, new_password: str) -> None:
        try:
            user = User.objects.get(email=email.lower())
        except User.DoesNotExist as exc:
            raise PasswordResetError("Invalid reset credentials") from exc

        try:
            reset = user.password_reset_token
        except PasswordResetToken.DoesNotExist as exc:
            raise PasswordResetError("Reset token does not exist") from exc

        if reset.used_at is not None:
            raise PasswordResetError("Reset token has already been used")
        if reset.expires_at <= timezone.now():
            raise PasswordResetError("Reset token has expired")
        if not secrets.compare_digest(reset.token, token):
            raise PasswordResetError("Invalid reset credentials")

        reset.used_at = timezone.now()
        reset.save(update_fields=["used_at", "updated_at"])
        user.set_password(new_password)
        user.save(update_fields=["password", "updated_at"])

    def _create_or_rotate_password_reset_token(self, user: User) -> PasswordResetToken:
        token = secrets.token_urlsafe(32)
        expires_at = timezone.now() + timedelta(hours=1)
        reset, _ = PasswordResetToken.objects.update_or_create(
            user=user,
            defaults={"token": token, "expires_at": expires_at, "used_at": None},
        )
        return reset

    @staticmethod
    def _send_password_reset_email(user: User, token: str) -> None:
        from_email = getattr(settings, "DEFAULT_FROM_EMAIL", "noreply@cloudmylab.local")
        subject = "CloudMyLab - Password Reset Request"
        text_content = get_password_reset_email_body(token, user.email)
        html_content = get_password_reset_email_html(token, user.email)

        msg = EmailMultiAlternatives(
            subject=subject,
            body=text_content,
            from_email=from_email,
            to=[user.email],
        )
        msg.attach_alternative(html_content, "text/html")
        msg.send(fail_silently=False)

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

    def admin_set_password(self, *, user: User, new_password: str) -> None:
        """Set an explicit password for a user (admin action).
        Changing the password hash causes SimpleJWT to reject old tokens on
        next use (the user_id claim no longer matches a valid active+same-password user).
        Existing access tokens expire naturally within ACCESS_TOKEN_LIFETIME (default 15 min).
        """
        user.set_password(new_password)
        user.save(update_fields=["password", "updated_at"])
        self._send_admin_password_reset_email(user, new_password)

    def admin_set_random_password(self, *, user: User) -> str:
        """Generate a random password, set it, and email the user. Returns the new password."""
        new_password = secrets.token_urlsafe(12)
        self.admin_set_password(user=user, new_password=new_password)
        return new_password

    @staticmethod
    def _send_admin_password_reset_email(user: User, new_password: str) -> None:
        from_email = getattr(settings, "DEFAULT_FROM_EMAIL", "noreply@cloudmylab.local")
        full_name = f"{user.first_name} {user.last_name}".strip()
        subject = "CloudMyLab - Your Password Has Been Reset"
        text_content = get_admin_password_reset_email_body(user.email, full_name, new_password)
        html_content = get_admin_password_reset_email_html(user.email, full_name, new_password)

        msg = EmailMultiAlternatives(
            subject=subject,
            body=text_content,
            from_email=from_email,
            to=[user.email],
        )
        msg.attach_alternative(html_content, "text/html")
        msg.send(fail_silently=False)
