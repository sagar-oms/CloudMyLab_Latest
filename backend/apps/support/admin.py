from django.contrib import admin

from apps.support.models import SupportTicket, SupportTicketMessage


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
