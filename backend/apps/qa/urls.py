from django.urls import path

from apps.qa.views import (
    AdminDeliverOrderView,
    AdminOrderDetailView,
    AdminOrderQueueView,
    AdminQACompleteItemView,
    AdminQAFailItemView,
    AdminQAResolveItemView,
)

urlpatterns = [
    path("admin/orders/queue", AdminOrderQueueView.as_view(), name="admin-order-queue"),
    path("admin/orders/<uuid:order_id>", AdminOrderDetailView.as_view(), name="admin-order-detail"),
    path("admin/orders/<uuid:order_id>/qa/complete-item", AdminQACompleteItemView.as_view(), name="admin-qa-complete-item"),
    path("admin/orders/<uuid:order_id>/qa/fail-item", AdminQAFailItemView.as_view(), name="admin-qa-fail-item"),
    path("admin/orders/<uuid:order_id>/qa/resolve-item", AdminQAResolveItemView.as_view(), name="admin-qa-resolve-item"),
    path("admin/orders/<uuid:order_id>/deliver", AdminDeliverOrderView.as_view(), name="admin-order-deliver"),
]
