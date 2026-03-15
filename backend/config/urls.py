from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularRedocView, SpectacularSwaggerView

from apps.core.views import (
    HealthCheckView,
    IntegrationsStatusView,
    OpsRunHealthChecksView,
    OpsWatchdogView,
)

urlpatterns = [
    path("django-admin/", admin.site.urls),
    path("api/schema/", SpectacularAPIView.as_view(), name="api-schema"),
    path("api/docs/swagger/", SpectacularSwaggerView.as_view(url_name="api-schema"), name="api-docs-swagger"),
    path("api/docs/redoc/", SpectacularRedocView.as_view(url_name="api-schema"), name="api-docs-redoc"),
    path("api/v1/", include("apps.accounts.urls")),
    path("api/v1/", include("apps.awx.urls")),
    path("api/v1/", include("apps.billing.urls")),
    path("api/v1/", include("apps.cloud_instances.urls")),
    path("api/v1/", include("apps.notifications.urls")),
    path("api/v1/", include("apps.orders.urls")),
    path("api/v1/", include("apps.products.urls")),
    path("api/v1/", include("apps.qa.urls")),
    path("api/v1/", include("apps.support.urls")),
    path("api/v1/", include("apps.feedback.urls")),
    path("api/v1/health", HealthCheckView.as_view(), name="health"),
    path("api/v1/integrations/status", IntegrationsStatusView.as_view(), name="integrations-status"),
    path("api/v1/admin/ops/watchdog", OpsWatchdogView.as_view(), name="admin-ops-watchdog"),
    path("api/v1/admin/ops/health-checks/run", OpsRunHealthChecksView.as_view(), name="admin-ops-health-checks-run"),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
