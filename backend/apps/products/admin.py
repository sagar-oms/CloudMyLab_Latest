from django.contrib import admin

from apps.products.models import Product, QAChecklistTemplate


@admin.register(Product)
class ProductAdmin(admin.ModelAdmin):
    list_display = (
        "name",
        "product_type",
        "lab_name",
        "per_day_cost_usd",
        "is_active",
        "awx_provision_template_id",
        "awx_destroy_template_id",
    )
    list_filter = ("product_type", "is_active")
    search_fields = ("name", "lab_name", "product_type")


@admin.register(QAChecklistTemplate)
class QAChecklistTemplateAdmin(admin.ModelAdmin):
    list_display = ("product", "checklist_key", "is_required", "order")
    list_filter = ("is_required", "product")
    search_fields = ("checklist_key", "label", "product__name")
