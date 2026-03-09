from django.urls import path

from apps.products.views import (
    AdminProductListView,
    AdminProductQATemplateDetailView,
    AdminProductQATemplateListCreateView,
    ProductDetailView,
    ProductListView,
    ProductScheduleSlotsView,
)

urlpatterns = [
    path("products", ProductListView.as_view(), name="product-list"),
    path("products/<uuid:product_id>", ProductDetailView.as_view(), name="product-detail"),
    path("products/<uuid:product_id>/schedule-slots", ProductScheduleSlotsView.as_view(), name="product-schedule-slots"),
    path("admin/products", AdminProductListView.as_view(), name="admin-product-list"),
    path(
        "admin/products/<uuid:product_id>/qa-templates",
        AdminProductQATemplateListCreateView.as_view(),
        name="admin-product-qa-template-list-create",
    ),
    path(
        "admin/products/<uuid:product_id>/qa-templates/<uuid:template_id>",
        AdminProductQATemplateDetailView.as_view(),
        name="admin-product-qa-template-detail",
    ),
]
