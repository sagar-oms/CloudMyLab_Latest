from django.urls import path

from apps.support.views import (
    AdminCannedResponseDetailView,
    AdminCannedResponseListCreateView,
    AdminCannedResponseListView,
    AdminSupportSummaryView,
    AdminSupportTagDetailView,
    AdminSupportTagListCreateView,
    AdminSupportTicketDetailView,
    AdminSupportTicketListView,
    AdminSupportTicketMessageCreateView,
    AdminSupportTicketUpdateView,
    CustomerCustomLabRequestCreateView,
    CustomerSupportSummaryView,
    CustomerSupportSurveyView,
    CustomerSupportTicketDetailView,
    CustomerSupportTicketListCreateView,
    CustomerSupportTicketMessageCreateView,
)

urlpatterns = [
    path("support/tickets", CustomerSupportTicketListCreateView.as_view(), name="support-ticket-list-create"),
    path("support/custom-lab-requests", CustomerCustomLabRequestCreateView.as_view(), name="support-custom-lab-request-create"),
    path("support/summary", CustomerSupportSummaryView.as_view(), name="support-summary"),
    path("support/tickets/<uuid:ticket_id>", CustomerSupportTicketDetailView.as_view(), name="support-ticket-detail"),
    path("support/tickets/<uuid:ticket_id>/messages", CustomerSupportTicketMessageCreateView.as_view(), name="support-ticket-message-create"),
    path("support/tickets/<uuid:ticket_id>/survey", CustomerSupportSurveyView.as_view(), name="customer-survey"),
    path("admin/support/tickets", AdminSupportTicketListView.as_view(), name="admin-support-ticket-list"),
    path("admin/support/summary", AdminSupportSummaryView.as_view(), name="admin-support-summary"),
    path("admin/support/tickets/<uuid:ticket_id>", AdminSupportTicketDetailView.as_view(), name="admin-support-ticket-detail"),
    path("admin/support/tickets/<uuid:ticket_id>/messages", AdminSupportTicketMessageCreateView.as_view(), name="admin-support-ticket-message-create"),
    path("admin/support/tickets/<uuid:ticket_id>/update", AdminSupportTicketUpdateView.as_view(), name="admin-support-ticket-update"),
    path("admin/support/tags", AdminSupportTagListCreateView.as_view(), name="admin-support-tag-list-create"),
    path("admin/support/tags/<uuid:tag_id>", AdminSupportTagDetailView.as_view(), name="admin-support-tag-detail"),
    path("admin/support/canned-responses", AdminCannedResponseListCreateView.as_view(), name="admin-canned-response-list-create"),
    path("admin/support/canned-responses/<int:template_id>", AdminCannedResponseDetailView.as_view(), name="admin-canned-response-detail"),
]
