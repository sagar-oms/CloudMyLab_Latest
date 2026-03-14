from __future__ import annotations

import uuid

from django.contrib.auth.models import AbstractBaseUser, BaseUserManager, PermissionsMixin
from django.db import models


class UserRole(models.TextChoices):
    CUSTOMER = "CUSTOMER", "Customer"
    L1_SUPPORT = "L1_SUPPORT", "L1 Support"
    L2_SUPPORT = "L2_SUPPORT", "L2 Support"
    ADMIN = "ADMIN", "Admin"


class UserManager(BaseUserManager):
    use_in_migrations = True

    def _create_user(self, email: str, password: str | None, **extra_fields) -> User:
        if not email:
            raise ValueError("Email is required")

        email = self.normalize_email(email).lower()
        user = self.model(email=email, **extra_fields)
        if password is None:
            raise ValueError("Password is required")
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_user(self, email: str, password: str | None = None, **extra_fields) -> User:
        extra_fields.setdefault("is_staff", False)
        extra_fields.setdefault("is_superuser", False)
        extra_fields.setdefault("role", UserRole.CUSTOMER)
        return self._create_user(email, password, **extra_fields)

    def create_superuser(self, email: str, password: str | None = None, **extra_fields) -> User:
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        extra_fields.setdefault("role", UserRole.ADMIN)
        extra_fields.setdefault("email_verified", True)

        if extra_fields.get("is_staff") is not True:
            raise ValueError("Superuser must have is_staff=True")
        if extra_fields.get("is_superuser") is not True:
            raise ValueError("Superuser must have is_superuser=True")

        return self._create_user(email, password, **extra_fields)


class User(AbstractBaseUser, PermissionsMixin):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    email = models.EmailField(unique=True)
    first_name = models.CharField(max_length=100)
    last_name = models.CharField(max_length=100)
    phone = models.CharField(max_length=30, blank=True)
    timezone = models.CharField(max_length=64, default="UTC")
    notification_order_updates = models.BooleanField(default=True)
    notification_product_updates = models.BooleanField(default=True)
    notification_security_alerts = models.BooleanField(default=True)
    role = models.CharField(max_length=20, choices=UserRole.choices, default=UserRole.CUSTOMER)
    email_verified = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    objects = UserManager()

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS: list[str] = []

    def __str__(self) -> str:
        return self.email


class EmailVerificationToken(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="email_verification_token")
    token = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self) -> str:
        return f"EmailVerificationToken(user={self.user.email})"


class PasswordResetToken(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="password_reset_token")
    token = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self) -> str:
        return f"PasswordResetToken(user={self.user.email})"


class CustomerCredential(models.Model):
    """Centralized storage for customer lab credentials across all orders."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    customer = models.OneToOneField(User, on_delete=models.CASCADE, related_name="lab_credentials")
    
    # EVE-NG credentials
    eveng_username = models.CharField(max_length=100)
    eveng_password = models.CharField(max_length=255)  # encrypted in production
    eveng_lab_url = models.URLField(blank=True, default="")
    
    # Inuvika VDI credentials
    inuvika_username = models.CharField(max_length=100, blank=True, default="")
    inuvika_password = models.CharField(max_length=255, blank=True)  # encrypted in production
    vdi_session_url = models.URLField(blank=True, default="")
    
    # Jumphost
    jumphost_ip = models.GenericIPAddressField(blank=True, null=True)
    
    updated_at = models.DateTimeField(auto_now=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "Customer Credential"
        verbose_name_plural = "Customer Credentials"

    def __str__(self) -> str:
        return f"Credentials for {self.customer.email}"

    @classmethod
    def update_from_order(cls, order, lab_credentials: dict):
        """Update or create credentials from order provisioning callback."""
        customer = order.customer
        
        eveng_username = lab_credentials.get("eveng_username", "")
        eveng_password = lab_credentials.get("eveng_password", "")
        eveng_lab_url = lab_credentials.get("eveng_lab_url", "")
        inuvika_username = lab_credentials.get("inuvika_username", "")
        inuvika_password = lab_credentials.get("inuvika_password", "")
        vdi_session_url = lab_credentials.get("vdi_session_url", "")
        jumphost_ip = lab_credentials.get("jumphost_ip", "")
        
        credential, created = cls.objects.update_or_create(
            customer=customer,
            defaults={
                "eveng_username": eveng_username,
                "eveng_password": eveng_password,
                "eveng_lab_url": eveng_lab_url,
                "inuvika_username": inuvika_username,
                "inuvika_password": inuvika_password,
                "vdi_session_url": vdi_session_url,
                "jumphost_ip": jumphost_ip if jumphost_ip else None,
            }
        )
        return credential
