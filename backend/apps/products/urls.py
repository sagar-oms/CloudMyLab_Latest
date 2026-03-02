from django.urls import path

from apps.products.views import ProductListView, ProductScheduleSlotsView

urlpatterns = [
    path("products", ProductListView.as_view(), name="product-list"),
    path("products/<uuid:product_id>/schedule-slots", ProductScheduleSlotsView.as_view(), name="product-schedule-slots"),
]
