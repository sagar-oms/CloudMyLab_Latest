from __future__ import annotations

import uuid

from django.db import models

from apps.core.storage import InvoiceStorage


class Invoice(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.OneToOneField("orders.Order", on_delete=models.PROTECT, related_name="invoice")
    pdf_file = models.FileField(
        storage=InvoiceStorage(),
        upload_to="invoices/%Y/%m/",
        null=True,
        blank=True,
    )
    issued_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self) -> str:
        return f"INV-{str(self.order_id).replace('-', '').upper()[:8]}"


class StripeWebhookLog(models.Model):
    stripe_event_id = models.CharField(max_length=200, unique=True, primary_key=True)
    event_type = models.CharField(max_length=100)
    processed_at = models.DateTimeField(auto_now_add=True)
    payload = models.JSONField(default=dict)

    def __str__(self) -> str:
        return self.stripe_event_id
