from django.urls import path

from apps.cloud_instances.views import (
    CloudInstancePlanListView,
    CloudProductFamilyListView,
    CustomerCloudInstanceDetailView,
    CustomerCloudInstanceListView,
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
]

