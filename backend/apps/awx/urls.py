from django.urls import path

from apps.awx.views import AWXWebhookView

urlpatterns = [
    path("webhooks/awx", AWXWebhookView.as_view(), name="webhook-awx"),
]
