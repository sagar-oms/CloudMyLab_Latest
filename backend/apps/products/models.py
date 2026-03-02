from __future__ import annotations

import uuid

from django.db import models


class Product(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    product_type = models.CharField(max_length=100)
    lab_name = models.CharField(max_length=200)
    per_day_cost_usd = models.DecimalField(max_digits=10, decimal_places=2)
    default_duration_days = models.PositiveIntegerField(default=1)
    max_duration_days = models.PositiveIntegerField(default=14)
    is_active = models.BooleanField(default=True)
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
