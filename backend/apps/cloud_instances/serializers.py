from __future__ import annotations

import math
from datetime import timedelta

from django.utils import timezone
from rest_framework import serializers

from apps.cloud_instances.constants import CloudInstanceStatus
from apps.cloud_instances.models import (
    CloudInstancePlan,
    CloudInstanceResource,
    CloudProductFamily,
    CustomerCloudSubscription,
)


class CloudProductFamilySerializer(serializers.ModelSerializer):
    class Meta:
        model = CloudProductFamily
        fields = ["id", "code", "display_name", "description", "is_active"]


class CloudInstancePlanSerializer(serializers.ModelSerializer):
    family_id = serializers.UUIDField(source="family.id", read_only=True)
    family_code = serializers.CharField(source="family.code", read_only=True)
    family_display_name = serializers.CharField(source="family.display_name", read_only=True)

    class Meta:
        model = CloudInstancePlan
        fields = [
            "id",
            "family_id",
            "family_code",
            "family_display_name",
            "size",
            "billing_interval",
            "display_name",
            "description",
            "price_usd",
            "currency",
            "vcpu",
            "memory_gb",
            "storage_gb",
            "is_active",
        ]


class CustomerCloudSubscriptionSerializer(serializers.ModelSerializer):
    customer_id = serializers.UUIDField(source="customer.id", read_only=True)
    plan = CloudInstancePlanSerializer(read_only=True)
    is_expiring_soon = serializers.SerializerMethodField()
    is_expired = serializers.SerializerMethodField()
    display_status = serializers.SerializerMethodField()
    days_until_expiry = serializers.SerializerMethodField()

    class Meta:
        model = CustomerCloudSubscription
        fields = [
            "id",
            "customer_id",
            "plan",
            "status",
            "billing_period_start",
            "billing_period_end",
            "expires_at",
            "cancel_at_period_end",
            "decommission_scheduled_at",
            "created_at",
            "updated_at",
            "is_expiring_soon",
            "is_expired",
            "display_status",
            "days_until_expiry",
        ]

    @staticmethod
    def _status_value(value: object) -> str:
        return str(value or "").strip()

    def get_is_expired(self, obj: CustomerCloudSubscription) -> bool:
        status = self._status_value(obj.status)
        if status in {CloudInstanceStatus.EXPIRED, CloudInstanceStatus.DECOMMISSIONED}:
            return True
        return bool(obj.expires_at and obj.expires_at <= timezone.now())

    def get_is_expiring_soon(self, obj: CustomerCloudSubscription) -> bool:
        if self.get_is_expired(obj):
            return False
        if obj.expires_at is None:
            return False
        return obj.expires_at <= timezone.now() + timedelta(days=7)

    def get_display_status(self, obj: CustomerCloudSubscription) -> str:
        status = self._status_value(obj.status)
        if self.get_is_expired(obj):
            if status == CloudInstanceStatus.DECOMMISSIONED:
                return CloudInstanceStatus.DECOMMISSIONED.value
            return CloudInstanceStatus.EXPIRED.value
        if self.get_is_expiring_soon(obj):
            return CloudInstanceStatus.EXPIRING_SOON.value
        return status

    def get_days_until_expiry(self, obj: CustomerCloudSubscription) -> int | None:
        if obj.expires_at is None:
            return None
        seconds = (obj.expires_at - timezone.now()).total_seconds()
        if seconds <= 0:
            return 0
        return int(math.ceil(seconds / 86400))


class CloudInstanceResourceSerializer(serializers.ModelSerializer):
    subscription_id = serializers.UUIDField(source="subscription.id", read_only=True)
    subscription_status = serializers.CharField(source="subscription.status", read_only=True)

    class Meta:
        model = CloudInstanceResource
        fields = [
            "id",
            "subscription_id",
            "subscription_status",
            "instance_name",
            "openstack_instance_id",
            "private_ip",
            "vcpu",
            "memory_gb",
            "storage_gb",
            "access_mode",
            "jump_host_details",
            "inuvika_username",
            "power_state",
            "provisioned_at",
            "created_at",
            "updated_at",
        ]


class CloudProductFamilyAdminSerializer(serializers.ModelSerializer):
    class Meta:
        model = CloudProductFamily
        fields = ["id", "code", "display_name", "description", "is_active", "metadata", "created_at", "updated_at"]
        read_only_fields = ["id", "created_at", "updated_at"]


class CloudInstancePlanAdminSerializer(serializers.ModelSerializer):
    class Meta:
        model = CloudInstancePlan
        fields = [
            "id",
            "family",
            "size",
            "billing_interval",
            "display_name",
            "description",
            "price_usd",
            "currency",
            "stripe_price_id",
            "vcpu",
            "memory_gb",
            "storage_gb",
            "is_active",
            "metadata",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at"]


class CloudSubscriptionCheckoutSessionSerializer(serializers.Serializer):
    plan_id = serializers.UUIDField()
    success_url = serializers.URLField()
    cancel_url = serializers.URLField()


class CloudInstanceAccessDetailsSerializer(serializers.Serializer):
    resource_id = serializers.UUIDField()
    subscription_id = serializers.UUIDField()
    instance_name = serializers.CharField()
    access_mode = serializers.CharField()
    jump_host_details = serializers.JSONField()
    inuvika_username = serializers.CharField(allow_blank=True)
    private_ip = serializers.IPAddressField(allow_null=True)
    power_state = serializers.CharField(allow_blank=True)
    provisioned_at = serializers.DateTimeField(allow_null=True)
    has_credentials = serializers.BooleanField()


class CloudInstanceMetricsPlaceholderSerializer(serializers.Serializer):
    resource_id = serializers.UUIDField()
    source = serializers.CharField()
    collected_at = serializers.DateTimeField(allow_null=True)
    cpu_usage_percent = serializers.FloatField(allow_null=True)
    memory_usage_percent = serializers.FloatField(allow_null=True)
    storage_usage_percent = serializers.FloatField(allow_null=True)
    network_rx_kbps = serializers.FloatField(allow_null=True)
    network_tx_kbps = serializers.FloatField(allow_null=True)


class CloudInstancePowerActionSerializer(serializers.Serializer):
    resource_id = serializers.UUIDField()
    subscription_id = serializers.UUIDField()
    action = serializers.CharField()
    power_state = serializers.CharField()


class CloudSubscriptionUpgradeRequestSerializer(serializers.Serializer):
    target_plan_id = serializers.UUIDField()


class CloudSubscriptionUpgradePreviewSerializer(serializers.Serializer):
    subscription_id = serializers.UUIDField()
    current_plan_id = serializers.UUIDField()
    target_plan_id = serializers.UUIDField()
    currency = serializers.CharField()
    proration_charge_usd = serializers.DecimalField(max_digits=10, decimal_places=2)
    effective_at = serializers.DateTimeField()
    upgrade_allowed = serializers.BooleanField()


class CloudSubscriptionUpgradeApplySerializer(serializers.Serializer):
    change_id = serializers.UUIDField()
    subscription_id = serializers.UUIDField()
    previous_plan_id = serializers.UUIDField()
    new_plan_id = serializers.UUIDField()
    currency = serializers.CharField()
    proration_charge_usd = serializers.DecimalField(max_digits=10, decimal_places=2)
    effective_at = serializers.DateTimeField()


class AdminCloudInstanceSummarySerializer(serializers.Serializer):
    resource_id = serializers.UUIDField()
    subscription_id = serializers.UUIDField()
    customer_id = serializers.UUIDField()
    customer_email = serializers.EmailField()
    subscription_status = serializers.CharField()
    family_code = serializers.CharField()
    plan_size = serializers.CharField()
    instance_name = serializers.CharField()
    openstack_instance_id = serializers.CharField(allow_blank=True)
    private_ip = serializers.IPAddressField(allow_null=True)
    power_state = serializers.CharField(allow_blank=True)
    created_at = serializers.DateTimeField()
    updated_at = serializers.DateTimeField()


class AdminCloudReasonSerializer(serializers.Serializer):
    reason = serializers.CharField(required=False, allow_blank=True, default="")


class AdminCloudConfirmReasonSerializer(serializers.Serializer):
    confirm = serializers.BooleanField(default=False)
    reason = serializers.CharField(required=False, allow_blank=True, default="")


class AdminCloudExtendSubscriptionSerializer(serializers.Serializer):
    extend_days = serializers.IntegerField(min_value=1, max_value=365, default=30)
    reason = serializers.CharField(required=False, allow_blank=True, default="")


class AdminCloudChangeSizeSerializer(serializers.Serializer):
    target_plan_id = serializers.UUIDField()
    reason = serializers.CharField(required=False, allow_blank=True, default="")


class AdminCloudForceStopResponseSerializer(serializers.Serializer):
    resource_id = serializers.UUIDField()
    subscription_id = serializers.UUIDField()
    power_state = serializers.CharField()


class AdminCloudExtendResponseSerializer(serializers.Serializer):
    subscription_id = serializers.UUIDField()
    old_expires_at = serializers.DateTimeField(allow_null=True)
    new_expires_at = serializers.DateTimeField(allow_null=True)
    extended_by_days = serializers.IntegerField()


class AdminCloudChangeSizeResponseSerializer(serializers.Serializer):
    change_id = serializers.UUIDField()
    subscription_id = serializers.UUIDField()
    previous_plan_id = serializers.UUIDField()
    new_plan_id = serializers.UUIDField()
    proration_charge_usd = serializers.DecimalField(max_digits=10, decimal_places=2)
    effective_at = serializers.DateTimeField()


class AdminCloudReinstallResponseSerializer(serializers.Serializer):
    accepted = serializers.BooleanField()
    deployment_id = serializers.UUIDField()
    subscription_id = serializers.UUIDField()
    resource_id = serializers.UUIDField()


class AdminCloudDeleteResponseSerializer(serializers.Serializer):
    accepted = serializers.BooleanField()
    resource_id = serializers.UUIDField()
    subscription_id = serializers.UUIDField()
    status = serializers.CharField()
    power_state = serializers.CharField()


class AdminCloudDeploymentLogSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    status = serializers.CharField()
    provider = serializers.CharField()
    triggered_by = serializers.CharField()
    awx_job_id = serializers.IntegerField(allow_null=True)
    external_request_id = serializers.CharField(allow_blank=True)
    request_payload = serializers.JSONField()
    response_payload = serializers.JSONField()
    error_message = serializers.CharField(allow_blank=True)
    started_at = serializers.DateTimeField(allow_null=True)
    completed_at = serializers.DateTimeField(allow_null=True)
    created_at = serializers.DateTimeField()


class AdminCloudAuditLogSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    event_type = serializers.CharField()
    triggered_by = serializers.CharField()
    before_state = serializers.CharField(allow_blank=True)
    after_state = serializers.CharField(allow_blank=True)
    metadata = serializers.JSONField()
    created_at = serializers.DateTimeField()
    actor_id = serializers.UUIDField(allow_null=True)


class AdminCloudInstanceLogsPlaceholderSerializer(serializers.Serializer):
    resource_id = serializers.UUIDField()
    subscription_id = serializers.UUIDField()
    source = serializers.CharField()
    entries = serializers.JSONField()
