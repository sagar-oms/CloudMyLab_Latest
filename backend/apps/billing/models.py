from __future__ import annotations

import uuid
from datetime import date

from django.db import models, transaction

from apps.core.storage import InvoiceStorage


class InvoiceSequence(models.Model):
    """Stores the last used invoice number for sequential generation."""
    year = models.IntegerField(unique=True, help_text="Year (e.g., 2026)")
    last_number = models.IntegerField(default=0, help_text="Last used invoice number for this year")

    class Meta:
        verbose_name = "Invoice Sequence"
        verbose_name_plural = "Invoice Sequences"

    def __str__(self) -> str:
        return f"Invoice Sequence {self.year}: {self.last_number}"


def generate_invoice_number() -> str:
    """Generate a sequential invoice number in format: CML-YYYY-NNNN"""
    current_year = date.today().year
    
    with transaction.atomic():
        seq, created = InvoiceSequence.objects.select_for_update().get_or_create(
            year=current_year,
            defaults={"last_number": 0}
        )
        seq.last_number += 1
        seq.save()
    
    return f"CML-{current_year}-{seq.last_number:04d}"


class Invoice(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.OneToOneField("orders.Order", on_delete=models.PROTECT, related_name="invoice")
    invoice_number = models.CharField(max_length=20, unique=True, blank=True, help_text="Sequential invoice number (e.g., CML-2026-0001)")
    pdf_file = models.FileField(
        storage=InvoiceStorage(),
        upload_to="invoices/%Y/%m/",
        null=True,
        blank=True,
    )
    issued_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self) -> str:
        return str(self.invoice_number) if self.invoice_number else f"INV-{str(self.order_id).replace('-', '').upper()[:8]}"

    def save(self, *args, **kwargs):
        if not self.invoice_number:
            self.invoice_number = generate_invoice_number()
        super().save(*args, **kwargs)


class StripeWebhookLog(models.Model):
    stripe_event_id = models.CharField(max_length=200, unique=True, primary_key=True)
    event_type = models.CharField(max_length=100)
    processed_at = models.DateTimeField(auto_now_add=True)
    payload = models.JSONField(default=dict)

    def __str__(self) -> str:
        return self.stripe_event_id
