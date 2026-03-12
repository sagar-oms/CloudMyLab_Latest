from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q

from apps.cloud_instances.constants import (
    CloudInstanceBillingInterval,
    CloudInstanceFamily,
    CloudInstanceSize,
    CloudInstanceStatus,
)


def _enum_choices(enum_cls: type) -> list[tuple[str, str]]:
    return [(member.value, member.value.replace("_", " ").title()) for member in enum_cls]


class CloudProductFamily(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(max_length=64, unique=True, db_index=True, choices=_enum_choices(CloudInstanceFamily))
    display_name = models.CharField(max_length=120)
    description = models.TextField(blank=True)
    is_active = models.BooleanField(default=True)
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["display_name"]
        db_table = "cml_cloud_product_families"

    def __str__(self) -> str:
        return self.display_name


class CloudInstancePlan(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    family = models.ForeignKey(CloudProductFamily, on_delete=models.PROTECT, related_name="plans")
    size = models.CharField(max_length=32, choices=_enum_choices(CloudInstanceSize))
    billing_interval = models.CharField(max_length=32, choices=_enum_choices(CloudInstanceBillingInterval))
    display_name = models.CharField(max_length=160)
    description = models.TextField(blank=True)
    price_usd = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=8, default="USD")
    stripe_price_id = models.CharField(max_length=128, blank=True, null=True, db_index=True)
    vcpu = models.PositiveSmallIntegerField()
    memory_gb = models.PositiveIntegerField()
    storage_gb = models.PositiveIntegerField()
    is_active = models.BooleanField(default=True)
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["family_id", "size", "billing_interval"]
        db_table = "cml_cloud_instance_plans"
        constraints = [
            models.UniqueConstraint(
                fields=["family", "size", "billing_interval"],
                name="uniq_cloud_plan_family_size_interval",
            )
        ]
        indexes = [
            models.Index(fields=["is_active"]),
            models.Index(fields=["family", "is_active"]),
        ]

    def __str__(self) -> str:
        return self.display_name


class CustomerCloudSubscription(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    customer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="cloud_instance_subscriptions",
    )
    plan = models.ForeignKey(CloudInstancePlan, on_delete=models.PROTECT, related_name="subscriptions")
    status = models.CharField(
        max_length=32,
        choices=_enum_choices(CloudInstanceStatus),
        default=CloudInstanceStatus.PAYMENT_PENDING,
        db_index=True,
    )
    stripe_customer_id = models.CharField(max_length=128, blank=True, db_index=True)
    stripe_subscription_id = models.CharField(max_length=128, blank=True, db_index=True)
    stripe_checkout_session_id = models.CharField(max_length=128, blank=True)
    billing_period_start = models.DateTimeField(null=True, blank=True)
    billing_period_end = models.DateTimeField(null=True, blank=True)
    expires_at = models.DateTimeField(null=True, blank=True, db_index=True)
    cancel_at_period_end = models.BooleanField(default=False)
    canceled_at = models.DateTimeField(null=True, blank=True)
    decommission_scheduled_at = models.DateTimeField(null=True, blank=True)
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        db_table = "cml_cloud_subscriptions"
        constraints = [
            models.UniqueConstraint(
                fields=["stripe_subscription_id"],
                condition=~Q(stripe_subscription_id=""),
                name="uniq_cloud_subscription_stripe_subscription_id",
            )
        ]
        indexes = [
            models.Index(fields=["customer", "status"]),
            models.Index(fields=["plan", "status"]),
        ]

    def __str__(self) -> str:
        return f"{self.customer_id}:{self.plan_id}"


class CloudInstanceAccessMode(models.TextChoices):
    WEB_RDP = "web_rdp", "WebRDP"
    JUMP_HOST = "jump_host", "Jump Host"


class CloudInstanceResource(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    subscription = models.OneToOneField(
        CustomerCloudSubscription,
        on_delete=models.CASCADE,
        related_name="resource",
    )
    instance_name = models.CharField(max_length=160)
    openstack_instance_id = models.CharField(max_length=128, blank=True, db_index=True)
    private_ip = models.GenericIPAddressField(protocol="IPv4", null=True, blank=True)
    vcpu = models.PositiveSmallIntegerField(null=True, blank=True)
    memory_gb = models.PositiveIntegerField(null=True, blank=True)
    storage_gb = models.PositiveIntegerField(null=True, blank=True)
    access_mode = models.CharField(
        max_length=24,
        choices=CloudInstanceAccessMode.choices,
        default=CloudInstanceAccessMode.WEB_RDP,
    )
    jump_host_details = models.JSONField(default=dict, blank=True)
    inuvika_username = models.CharField(max_length=120, blank=True)
    credential_reference = models.CharField(max_length=255, blank=True)
    power_state = models.CharField(max_length=32, blank=True)
    provisioned_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        db_table = "cml_cloud_instance_resources"

    def __str__(self) -> str:
        return self.instance_name


class CloudDeploymentStatus(models.TextChoices):
    PENDING = "PENDING", "Pending"
    RUNNING = "RUNNING", "Running"
    SUCCESS = "SUCCESS", "Success"
    FAILURE = "FAILURE", "Failure"
    CANCELLED = "CANCELLED", "Cancelled"


class CloudDeploymentRecord(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    subscription = models.ForeignKey(
        CustomerCloudSubscription,
        on_delete=models.CASCADE,
        related_name="deployments",
    )
    resource = models.ForeignKey(
        CloudInstanceResource,
        on_delete=models.SET_NULL,
        related_name="deployment_records",
        null=True,
        blank=True,
    )
    status = models.CharField(max_length=24, choices=CloudDeploymentStatus.choices, default=CloudDeploymentStatus.PENDING)
    provider = models.CharField(max_length=32, default="openstack")
    triggered_by = models.CharField(max_length=32, default="system")
    idempotency_key = models.CharField(max_length=120, blank=True, db_index=True)
    awx_job_id = models.PositiveIntegerField(null=True, blank=True, db_index=True)
    external_request_id = models.CharField(max_length=120, blank=True, db_index=True)
    request_payload = models.JSONField(default=dict, blank=True)
    response_payload = models.JSONField(default=dict, blank=True)
    error_message = models.TextField(blank=True)
    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        db_table = "cml_cloud_deployment_records"
        constraints = [
            models.UniqueConstraint(
                fields=["subscription", "idempotency_key"],
                condition=~Q(idempotency_key=""),
                name="uniq_cloud_deployment_idempotency_per_subscription",
            )
        ]
        indexes = [
            models.Index(fields=["subscription", "status"]),
            models.Index(fields=["provider", "status"]),
        ]

    def __str__(self) -> str:
        return f"{self.subscription_id}:{self.status}"


class CloudSubscriptionPlanChange(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    subscription = models.ForeignKey(
        CustomerCloudSubscription,
        on_delete=models.CASCADE,
        related_name="plan_changes",
    )
    previous_plan = models.ForeignKey(
        CloudInstancePlan,
        on_delete=models.PROTECT,
        related_name="upgrade_changes_from",
    )
    new_plan = models.ForeignKey(
        CloudInstancePlan,
        on_delete=models.PROTECT,
        related_name="upgrade_changes_to",
    )
    change_type = models.CharField(max_length=20, default="upgrade")
    proration_charge_usd = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    currency = models.CharField(max_length=8, default="USD")
    effective_at = models.DateTimeField()
    stripe_proration_mode = models.CharField(max_length=40, default="pending", blank=True)
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        db_table = "cml_cloud_subscription_plan_changes"
        indexes = [
            models.Index(fields=["subscription", "created_at"]),
            models.Index(fields=["change_type"]),
        ]

    def __str__(self) -> str:
        return f"{self.subscription_id}:{self.previous_plan_id}->{self.new_plan_id}"


class CloudStripeWebhookLog(models.Model):
    stripe_event_id = models.CharField(max_length=200, unique=True, primary_key=True)
    event_type = models.CharField(max_length=100)
    processed_at = models.DateTimeField(auto_now_add=True)
    payload = models.JSONField(default=dict)

    class Meta:
        ordering = ["-processed_at"]
        db_table = "cml_cloud_stripe_webhook_logs"

    def __str__(self) -> str:
        return self.stripe_event_id
