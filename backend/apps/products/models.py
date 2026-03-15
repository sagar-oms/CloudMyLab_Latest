from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models

from apps.core.storage import MediaStorage


class Product(models.Model):
    class MarketplaceStatus(models.TextChoices):
        LIVE = "LIVE", "Live"
        OFFLINE = "OFFLINE", "Offline"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    product_type = models.CharField(max_length=100)
    lab_name = models.CharField(max_length=200)
    per_day_cost_usd = models.DecimalField(max_digits=10, decimal_places=2)
    default_duration_days = models.PositiveIntegerField(default=1)
    max_duration_days = models.PositiveIntegerField(default=14)
    is_active = models.BooleanField(default=True)
    marketplace_status = models.CharField(
        max_length=10,
        choices=MarketplaceStatus.choices,
        default=MarketplaceStatus.LIVE,
    )
    is_featured = models.BooleanField(default=False)
    display_category = models.CharField(max_length=100, blank=True)
    display_label = models.CharField(max_length=100, blank=True)
    skill_level = models.CharField(max_length=40, blank=True)
    about = models.TextField(blank=True)
    technical_specs = models.JSONField(default=list, blank=True)
    learning_outcomes = models.JSONField(default=list, blank=True)
    thumbnail_url = models.URLField(blank=True)
    thumbnail_image = models.ImageField(
        storage=MediaStorage(),
        upload_to="product-thumbnails/",
        blank=True,
        null=True,
    )
    thumbnail_focus_x = models.PositiveSmallIntegerField(default=50)
    thumbnail_focus_y = models.PositiveSmallIntegerField(default=50)
    unl_file = models.FileField(
        storage="apps.core.storage.EVENGStorage",
        upload_to="unl-files/",
        null=True,
        blank=True,
        help_text="EVE-NG .unl topology file for this lab product",
    )
    draft_data = models.JSONField(default=dict, blank=True)
    has_unpublished_changes = models.BooleanField(default=False)
    draft_updated_at = models.DateTimeField(blank=True, null=True)
    awx_provision_template_id = models.PositiveIntegerField()
    awx_destroy_template_id = models.PositiveIntegerField()
    resource_metadata = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name


class QAChecklistTemplate(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="qa_templates")
    checklist_key = models.CharField(max_length=100)
    label = models.CharField(max_length=255)
    description = models.TextField(blank=True)
    is_required = models.BooleanField(default=True)
    order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["order"]
        unique_together = [("product", "checklist_key")]

    def __str__(self) -> str:
        return f"{self.product.name}: {self.checklist_key}"


class ProductRevision(models.Model):
    class Action(models.TextChoices):
        PUBLISH = "PUBLISH", "Publish"
        ROLLBACK = "ROLLBACK", "Rollback"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="revisions")
    action = models.CharField(max_length=16, choices=Action.choices)
    snapshot = models.JSONField(default=dict)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="product_revisions",
    )
    note = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"{self.product.name} {self.action} {self.created_at.isoformat()}"
