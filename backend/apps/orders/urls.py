from django.urls import path

from apps.orders.views import (
    OrderAccessGuideRegenerateView,
    OrderDetailView,
    OrderExtendView,
    OrderInvoiceView,
    OrderListCreateView,
)

urlpatterns = [
    path("orders", OrderListCreateView.as_view(), name="order-list-create"),
    path("orders/<uuid:order_id>", OrderDetailView.as_view(), name="order-detail"),
    path("orders/<uuid:order_id>/invoice", OrderInvoiceView.as_view(), name="order-invoice"),
    path("orders/<uuid:order_id>/access-guide/regenerate", OrderAccessGuideRegenerateView.as_view(), name="order-access-guide-regenerate"),
    path("orders/<uuid:order_id>/extend", OrderExtendView.as_view(), name="order-extend"),
]
