from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models


class ProductFeedbackCategory(models.TextChoices):
    FEATURE_REQUEST = "FEATURE_REQUEST", "Feature Request"
    IMPROVEMENT = "IMPROVEMENT", "Improvement"
    UI_UX_SUGGESTION = "UI_UX_SUGGESTION", "UI/UX Suggestion"
    GENERAL = "GENERAL", "General Feedback"


class ProductFeedbackStatus(models.TextChoices):
    NEW = "NEW", "New"
    UNDER_REVIEW = "UNDER_REVIEW", "Under Review"
    PLANNED = "PLANNED", "Planned"
    IN_PROGRESS = "IN_PROGRESS", "In Progress"
    IMPLEMENTED = "IMPLEMENTED", "Implemented"
    DECLINED = "DECLINED", "Declined"


class SupportFeedbackStatus(models.TextChoices):
    NEW = "NEW", "New"
    ACKNOWLEDGED = "ACKNOWLEDGED", "Acknowledged"
    IN_PROGRESS = "IN_PROGRESS", "In Progress"
    RESOLVED = "RESOLVED", "Resolved"


SUPPORT_FEEDBACK_STATUS_TRANSITIONS = {
    SupportFeedbackStatus.NEW: [SupportFeedbackStatus.ACKNOWLEDGED],
    SupportFeedbackStatus.ACKNOWLEDGED: [SupportFeedbackStatus.IN_PROGRESS],
    SupportFeedbackStatus.IN_PROGRESS: [SupportFeedbackStatus.RESOLVED, SupportFeedbackStatus.ACKNOWLEDGED],
    SupportFeedbackStatus.RESOLVED: [SupportFeedbackStatus.IN_PROGRESS],
}


class ProductFeedback(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="product_feedbacks",
    )
    category = models.CharField(max_length=30, choices=ProductFeedbackCategory.choices)
    title = models.CharField(max_length=255)
    description = models.TextField()
    product_area = models.CharField(max_length=100, blank=True, default="")
    status = models.CharField(
        max_length=20,
        choices=ProductFeedbackStatus.choices,
        default=ProductFeedbackStatus.NEW,
    )
    admin_response = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"Product Feedback"


class ProductFeedbackAttachment(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    feedback = models.ForeignKey(
        ProductFeedback,
        on_delete=models.CASCADE,
        related_name="attachments",
    )
    file = models.FileField(
        storage="apps.core.storage.FeedbackAttachmentStorage",
        upload_to="feedback/attachments/",
    )
    filename = models.CharField(max_length=255)
    content_type = models.CharField(max_length=100)
    size = models.PositiveIntegerField()
    uploaded_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return str(self.filename)


class SupportExperienceFeedback(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="support_feedbacks",
    )
    order = models.ForeignKey(
        "orders.Order",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="support_feedbacks",
    )
    related_ticket_id = models.UUIDField(null=True, blank=True)
    rating = models.PositiveSmallIntegerField()
    went_well = models.TextField(blank=True, default="")
    could_improve = models.TextField(blank=True, default="")
    additional_comments = models.TextField(blank=True, default="")
    status = models.CharField(
        max_length=20,
        choices=SupportFeedbackStatus.choices,
        default=SupportFeedbackStatus.NEW,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"Support Feedback - {self.rating} stars"


class SupportFeedbackNote(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    feedback = models.ForeignKey(
        SupportExperienceFeedback,
        on_delete=models.CASCADE,
        related_name="notes",
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="feedback_notes",
    )
    content = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at"]

    def __str__(self):
        return f"Note on feedback"
