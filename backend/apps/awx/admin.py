from django.contrib import admin

from apps.awx.models import AWXJob, AWXWebhookLog


@admin.register(AWXJob)
class AWXJobAdmin(admin.ModelAdmin):
    list_display = ("awx_job_id", "job_type", "status", "order_item", "launched_at", "completed_at")
    list_filter = ("job_type", "status")
    search_fields = ("awx_job_id", "order_item__id")


@admin.register(AWXWebhookLog)
class AWXWebhookLogAdmin(admin.ModelAdmin):
    list_display = ("awx_job_id", "status", "received_at")
    search_fields = ("awx_job_id", "order_item_id")
