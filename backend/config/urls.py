from django.contrib import admin
from django.urls import include, path

from apps.core.views import HealthCheckView, IntegrationsStatusView

urlpatterns = [
    path("django-admin/", admin.site.urls),
    path("api/v1/", include("apps.accounts.urls")),
    path("api/v1/", include("apps.awx.urls")),
    path("api/v1/", include("apps.billing.urls")),
    path("api/v1/", include("apps.notifications.urls")),
    path("api/v1/", include("apps.orders.urls")),
    path("api/v1/", include("apps.products.urls")),
    path("api/v1/", include("apps.qa.urls")),
    path("api/v1/health", HealthCheckView.as_view(), name="health"),
    path("api/v1/integrations/status", IntegrationsStatusView.as_view(), name="integrations-status"),
]
