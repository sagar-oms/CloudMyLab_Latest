from django.urls import path

from apps.feedback.views import (
    AdminFeedbackAnalyticsView,
    AdminProductFeedbackDetailView,
    AdminProductFeedbackListView,
    AdminSupportExperienceFeedbackDetailView,
    AdminSupportExperienceFeedbackListView,
    AdminSupportFeedbackNoteDetailView,
    AdminSupportFeedbackNoteView,
    CustomerProductFeedbackDetailView,
    CustomerProductFeedbackListCreateView,
    CustomerSupportExperienceFeedbackView,
)

urlpatterns = [
    path(
        "feedback/product",
        CustomerProductFeedbackListCreateView.as_view(),
        name="customer-feedback-list-create",
    ),
    path(
        "feedback/product/<uuid:feedback_id>",
        CustomerProductFeedbackDetailView.as_view(),
        name="customer-feedback-detail",
    ),
    path(
        "feedback/support-experience",
        CustomerSupportExperienceFeedbackView.as_view(),
        name="customer-support-feedback",
    ),
    path(
        "admin/feedback/product", AdminProductFeedbackListView.as_view(), name="admin-feedback-list"
    ),
    path(
        "admin/feedback/product/<uuid:feedback_id>",
        AdminProductFeedbackDetailView.as_view(),
        name="admin-feedback-detail",
    ),
    path(
        "admin/feedback/support-experience",
        AdminSupportExperienceFeedbackListView.as_view(),
        name="admin-support-feedback-list",
    ),
    path(
        "admin/feedback/support-experience/<uuid:feedback_id>",
        AdminSupportExperienceFeedbackDetailView.as_view(),
        name="admin-support-feedback-detail",
    ),
    path(
        "admin/feedback/support-experience/<uuid:feedback_id>/notes",
        AdminSupportFeedbackNoteView.as_view(),
        name="admin-support-feedback-notes",
    ),
    path(
        "admin/feedback/notes/<uuid:note_id>",
        AdminSupportFeedbackNoteDetailView.as_view(),
        name="admin-support-feedback-note-detail",
    ),
    path(
        "admin/feedback/analytics",
        AdminFeedbackAnalyticsView.as_view(),
        name="admin-feedback-analytics",
    ),
]
