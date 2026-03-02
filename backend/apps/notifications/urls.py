from django.urls import path

from apps.notifications.views import ExpiryNotificationsView

urlpatterns = [
    path("notifications/expiry", ExpiryNotificationsView.as_view(), name="notifications-expiry"),
]
