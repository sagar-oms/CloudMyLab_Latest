from django.contrib import admin

from apps.support.models import SupportEngineerProfile, SupportRosterPresenceStatus, SupportShiftConfig, SupportTicket, SupportTicketMessage


@admin.register(SupportTicket)
class SupportTicketAdmin(admin.ModelAdmin):
    list_display = ("id", "customer", "status", "priority", "assigned_to", "created_at", "updated_at")
    list_filter = ("status", "priority", "category")
    search_fields = ("id", "subject", "customer__email")


@admin.register(SupportTicketMessage)
class SupportTicketMessageAdmin(admin.ModelAdmin):
    list_display = ("id", "ticket", "sender", "sender_role", "created_at")
    list_filter = ("sender_role",)
    search_fields = ("ticket__id", "sender__email", "body")


@admin.register(SupportEngineerProfile)
class SupportEngineerProfileAdmin(admin.ModelAdmin):
    list_display = ("user", "title", "hours_per_week", "can_manage_roster", "is_roster_active", "updated_at")
    list_filter = ("can_manage_roster", "is_roster_active")
    search_fields = ("user__email", "user__first_name", "user__last_name")


@admin.register(SupportShiftConfig)
class SupportShiftConfigAdmin(admin.ModelAdmin):
    list_display = ("shift_key", "label", "start_time", "end_time", "sort_order", "is_active", "tone")
    list_filter = ("is_active",)


@admin.register(SupportRosterPresenceStatus)
class SupportRosterPresenceStatusAdmin(admin.ModelAdmin):
    list_display = ("assignment", "engineer", "is_online", "last_check_in_at", "last_check_out_at", "updated_at")
    list_filter = ("is_online",)
    search_fields = ("assignment__id", "engineer__email", "note")
