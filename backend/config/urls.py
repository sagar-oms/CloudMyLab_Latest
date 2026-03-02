from django.contrib import admin
from django.urls import path

from apps.core.views import HealthCheckView, IntegrationsStatusView

urlpatterns = [
    path("django-admin/", admin.site.urls),
    path("api/v1/health", HealthCheckView.as_view(), name="health"),
    path("api/v1/integrations/status", IntegrationsStatusView.as_view(), name="integrations-status"),
]
