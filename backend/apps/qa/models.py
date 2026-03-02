from __future__ import annotations

import uuid

from django.db import models


class QAItemStatus(models.TextChoices):
    PENDING = "PENDING", "Pending"
    PASSED = "PASSED", "Passed"
    FAILED = "FAILED", "Failed"
    RESOLVED = "RESOLVED", "Resolved"


class QAChecklistItem(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.ForeignKey("orders.Order", on_delete=models.CASCADE, related_name="qa_items")
    checklist_key = models.CharField(max_length=100)
    label = models.CharField(max_length=255)
    description = models.TextField(blank=True)
    is_required = models.BooleanField(default=True)
    display_order = models.PositiveIntegerField(default=0)
    status = models.CharField(max_length=20, choices=QAItemStatus.choices, default=QAItemStatus.PENDING)
    checked_by = models.ForeignKey(
        "accounts.User",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="qa_checks",
    )
    checked_at = models.DateTimeField(null=True, blank=True)
    notes = models.TextField(blank=True)
    failure_reason = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["display_order"]
        unique_together = [("order", "checklist_key")]

    def __str__(self) -> str:
        return f"{self.order_id}:{self.checklist_key}"
