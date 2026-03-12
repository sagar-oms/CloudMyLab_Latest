from django.urls import path

from apps.cloud_instances.views import (
    AdminCloudInstancePlanDetailView,
    AdminCloudInstancePlanListCreateView,
    AdminCloudProductFamilyDetailView,
    AdminCloudProductFamilyListCreateView,
    CloudInstancePlanListView,
    CloudInstancePowerStartView,
    CloudInstancePowerStopView,
    CloudProductFamilyListView,
    CloudStripeWebhookView,
    CloudSubscriptionCheckoutSessionView,
    CustomerCloudInstanceAccessDetailView,
    CustomerCloudInstanceDetailView,
    CustomerCloudInstanceListView,
    CustomerCloudInstanceMetricsView,
    CustomerCloudSubscriptionListView,
)

urlpatterns = [
    path("cloud-instances/families", CloudProductFamilyListView.as_view(), name="cloud-instance-family-list"),
    path("cloud-instances/plans", CloudInstancePlanListView.as_view(), name="cloud-instance-plan-list"),
    path(
        "cloud-instances/subscriptions",
        CustomerCloudSubscriptionListView.as_view(),
        name="cloud-instance-subscription-list",
    ),
    path("cloud-instances/resources", CustomerCloudInstanceListView.as_view(), name="cloud-instance-resource-list"),
    path(
        "cloud-instances/resources/<uuid:resource_id>",
        CustomerCloudInstanceDetailView.as_view(),
        name="cloud-instance-resource-detail",
    ),
    path(
        "cloud-instances/resources/<uuid:resource_id>/access",
        CustomerCloudInstanceAccessDetailView.as_view(),
        name="cloud-instance-resource-access-detail",
    ),
    path(
        "cloud-instances/resources/<uuid:resource_id>/metrics",
        CustomerCloudInstanceMetricsView.as_view(),
        name="cloud-instance-resource-metrics",
    ),
    path(
        "cloud-instances/resources/<uuid:resource_id>/power/start",
        CloudInstancePowerStartView.as_view(),
        name="cloud-instance-resource-power-start",
    ),
    path(
        "cloud-instances/resources/<uuid:resource_id>/power/stop",
        CloudInstancePowerStopView.as_view(),
        name="cloud-instance-resource-power-stop",
    ),
    path(
        "cloud-instances/checkout/session",
        CloudSubscriptionCheckoutSessionView.as_view(),
        name="cloud-instance-checkout-session",
    ),
    path(
        "cloud-instances/webhooks/stripe",
        CloudStripeWebhookView.as_view(),
        name="cloud-instance-webhook-stripe",
    ),
    path(
        "admin/cloud-instances/families",
        AdminCloudProductFamilyListCreateView.as_view(),
        name="admin-cloud-instance-family-list-create",
    ),
    path(
        "admin/cloud-instances/families/<uuid:family_id>",
        AdminCloudProductFamilyDetailView.as_view(),
        name="admin-cloud-instance-family-detail",
    ),
    path(
        "admin/cloud-instances/plans",
        AdminCloudInstancePlanListCreateView.as_view(),
        name="admin-cloud-instance-plan-list-create",
    ),
    path(
        "admin/cloud-instances/plans/<uuid:plan_id>",
        AdminCloudInstancePlanDetailView.as_view(),
        name="admin-cloud-instance-plan-detail",
    ),
]
