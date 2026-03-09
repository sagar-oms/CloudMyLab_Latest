from django.urls import path

from apps.support.views import (
    AdminSupportRosterSummaryView,
    AdminSupportSummaryView,
    AdminSupportTicketDetailView,
    AdminSupportTicketListView,
    AdminSupportTicketMessageCreateView,
    AdminSupportTicketUpdateView,
    CustomerSupportSummaryView,
    CustomerSupportTicketDetailView,
    CustomerSupportTicketListCreateView,
    CustomerSupportTicketMessageCreateView,
)

urlpatterns = [
    path("support/tickets", CustomerSupportTicketListCreateView.as_view(), name="support-ticket-list-create"),
    path("support/summary", CustomerSupportSummaryView.as_view(), name="support-summary"),
    path("support/tickets/<uuid:ticket_id>", CustomerSupportTicketDetailView.as_view(), name="support-ticket-detail"),
    path("support/tickets/<uuid:ticket_id>/messages", CustomerSupportTicketMessageCreateView.as_view(), name="support-ticket-message-create"),
    path("admin/support/tickets", AdminSupportTicketListView.as_view(), name="admin-support-ticket-list"),
    path("admin/support/summary", AdminSupportSummaryView.as_view(), name="admin-support-summary"),
    path("admin/support/roster", AdminSupportRosterSummaryView.as_view(), name="admin-support-roster-summary"),
    path("admin/support/tickets/<uuid:ticket_id>", AdminSupportTicketDetailView.as_view(), name="admin-support-ticket-detail"),
    path("admin/support/tickets/<uuid:ticket_id>/messages", AdminSupportTicketMessageCreateView.as_view(), name="admin-support-ticket-message-create"),
    path("admin/support/tickets/<uuid:ticket_id>/update", AdminSupportTicketUpdateView.as_view(), name="admin-support-ticket-update"),
]
