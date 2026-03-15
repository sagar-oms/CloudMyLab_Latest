from django.urls import path

from apps.products.views import (
    AdminProductCreateView,
    AdminProductDetailView,
    AdminProductImageAutoGenerateView,
    AdminProductImageUploadView,
    AdminProductListView,
    AdminProductPublishView,
    AdminProductQATemplateDetailView,
    AdminProductQATemplateListCreateView,
    AdminProductRevisionListView,
    AdminProductRollbackView,
    AdminProductUnlUploadView,
    ProductDetailView,
    ProductListView,
    ProductScheduleSlotsView,
)

urlpatterns = [
    path("products", ProductListView.as_view(), name="product-list"),
    path("products/<uuid:product_id>", ProductDetailView.as_view(), name="product-detail"),
    path(
        "products/<uuid:product_id>/schedule-slots",
        ProductScheduleSlotsView.as_view(),
        name="product-schedule-slots",
    ),
    path("admin/products", AdminProductListView.as_view(), name="admin-product-list"),
    path("admin/products/create", AdminProductCreateView.as_view(), name="admin-product-create"),
    path(
        "admin/products/<uuid:product_id>",
        AdminProductDetailView.as_view(),
        name="admin-product-detail",
    ),
    path(
        "admin/products/<uuid:product_id>/publish",
        AdminProductPublishView.as_view(),
        name="admin-product-publish",
    ),
    path(
        "admin/products/<uuid:product_id>/revisions",
        AdminProductRevisionListView.as_view(),
        name="admin-product-revision-list",
    ),
    path(
        "admin/products/<uuid:product_id>/rollback",
        AdminProductRollbackView.as_view(),
        name="admin-product-rollback",
    ),
    path(
        "admin/products/<uuid:product_id>/image-upload",
        AdminProductImageUploadView.as_view(),
        name="admin-product-image-upload",
    ),
    path(
        "admin/products/<uuid:product_id>/image-autogenerate",
        AdminProductImageAutoGenerateView.as_view(),
        name="admin-product-image-autogenerate",
    ),
    path(
        "admin/products/<uuid:product_id>/unl-upload",
        AdminProductUnlUploadView.as_view(),
        name="admin-product-unl-upload",
    ),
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
