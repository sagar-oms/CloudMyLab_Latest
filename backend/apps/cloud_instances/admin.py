from django.contrib import admin

from apps.cloud_instances.models import (
    CloudDeploymentRecord,
    CloudInstancePlan,
    CloudInstanceResource,
    CloudProductFamily,
    CloudStripeWebhookLog,
    CloudSubscriptionPlanChange,
    CustomerCloudSubscription,
)


@admin.register(CloudProductFamily)
class CloudProductFamilyAdmin(admin.ModelAdmin):
    list_display = ("display_name", "code", "is_active", "created_at")
    list_filter = ("is_active", "code")
    search_fields = ("display_name", "code")


@admin.register(CloudInstancePlan)
class CloudInstancePlanAdmin(admin.ModelAdmin):
    list_display = (
        "display_name",
        "family",
        "size",
        "billing_interval",
        "price_usd",
        "is_active",
    )
    list_filter = ("family", "size", "billing_interval", "is_active")
    search_fields = ("display_name", "family__display_name")


@admin.register(CustomerCloudSubscription)
class CustomerCloudSubscriptionAdmin(admin.ModelAdmin):
    list_display = ("id", "customer", "plan", "status", "cancel_at_period_end", "expires_at", "created_at")
    list_filter = ("status", "cancel_at_period_end", "plan__family")
    search_fields = (
        "id",
        "customer__email",
        "stripe_customer_id",
        "stripe_subscription_id",
    )


@admin.register(CloudInstanceResource)
class CloudInstanceResourceAdmin(admin.ModelAdmin):
    list_display = ("instance_name", "subscription", "openstack_instance_id", "private_ip", "access_mode")
    list_filter = ("access_mode",)
    search_fields = ("instance_name", "openstack_instance_id", "private_ip")


@admin.register(CloudDeploymentRecord)
class CloudDeploymentRecordAdmin(admin.ModelAdmin):
    list_display = ("id", "subscription", "status", "provider", "awx_job_id", "created_at")
    list_filter = ("status", "provider")
    search_fields = ("id", "idempotency_key", "external_request_id")


@admin.register(CloudSubscriptionPlanChange)
class CloudSubscriptionPlanChangeAdmin(admin.ModelAdmin):
    list_display = ("id", "subscription", "previous_plan", "new_plan", "proration_charge_usd", "effective_at")
    list_filter = ("change_type", "currency")
    search_fields = ("id", "subscription__id", "subscription__customer__email")


@admin.register(CloudStripeWebhookLog)
class CloudStripeWebhookLogAdmin(admin.ModelAdmin):
    list_display = ("stripe_event_id", "event_type", "processed_at")
    search_fields = ("stripe_event_id", "event_type")
