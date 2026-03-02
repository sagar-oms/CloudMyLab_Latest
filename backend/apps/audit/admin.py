from django.contrib import admin

from apps.audit.models import AuditLog


@admin.register(AuditLog)
class AuditLogAdmin(admin.ModelAdmin):
    list_display = ("event_type", "triggered_by", "created_at")
    list_filter = ("event_type", "triggered_by")
    search_fields = ("event_type", "order__id")
