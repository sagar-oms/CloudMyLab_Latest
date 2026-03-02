from django.contrib import admin

from apps.qa.models import QAChecklistItem


@admin.register(QAChecklistItem)
class QAChecklistItemAdmin(admin.ModelAdmin):
    list_display = ("order", "checklist_key", "status", "is_required", "checked_by", "checked_at")
    list_filter = ("status", "is_required")
    search_fields = ("order__id", "checklist_key", "label")
