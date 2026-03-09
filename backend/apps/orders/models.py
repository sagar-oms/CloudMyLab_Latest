from __future__ import annotations

import uuid
from decimal import Decimal

from django.conf import settings
from django.db import models


class OrderState(models.TextChoices):
    PENDING_PAYMENT = "PENDING_PAYMENT", "Pending Payment"
    PAYMENT_CONFIRMED = "PAYMENT_CONFIRMED", "Payment Confirmed"
    PROVISIONING_SCHEDULED = "PROVISIONING_SCHEDULED", "Provisioning Scheduled"
    PROVISIONING = "PROVISIONING", "Provisioning"
    PROVISIONING_COMPLETE = "PROVISIONING_COMPLETE", "Provisioning Complete"
    SUPPORT_QA = "SUPPORT_QA", "Support QA"
    QA_FAILED = "QA_FAILED", "QA Failed"
    READY_FOR_DELIVERY = "READY_FOR_DELIVERY", "Ready For Delivery"
    ACTIVE = "ACTIVE", "Active"
    EXTENDED = "EXTENDED", "Extended"
    DESTROY_FAILED = "DESTROY_FAILED", "Destroy Failed"
    DESTROYED = "DESTROYED", "Destroyed"
    FAILED = "FAILED", "Failed"
    CANCELLED = "CANCELLED", "Cancelled"


class TriggeredBy(models.TextChoices):
    CUSTOMER = "customer", "Customer"
    STAFF = "staff", "Staff"
    SYSTEM = "system", "System"
    STRIPE = "stripe", "Stripe"
    AWX = "awx", "AWX"


class Order(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    customer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="orders")
    state = models.CharField(max_length=30, choices=OrderState.choices, default=OrderState.PENDING_PAYMENT)

    stripe_session_id = models.CharField(max_length=200, null=True, blank=True)
    stripe_payment_intent_id = models.CharField(max_length=200, null=True, blank=True, db_index=True)
    total_amount_usd = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal("0"))
    payment_confirmed_at = models.DateTimeField(null=True, blank=True)

    delivered_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="delivered_orders",
    )
    delivered_at = models.DateTimeField(null=True, blank=True)

    cancellation_reason = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"Order({self.id})"


class OrderItem(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="items")
    product = models.ForeignKey("products.Product", on_delete=models.PROTECT)
    start_time = models.DateTimeField()
    end_time = models.DateTimeField()
    duration_days = models.PositiveIntegerField()
    provision_trigger_time = models.DateTimeField()
    unit_price_usd = models.DecimalField(max_digits=10, decimal_places=2)
    state = models.CharField(max_length=30, choices=OrderState.choices, default=OrderState.PENDING_PAYMENT)

    current_awx_job_id = models.UUIDField(null=True, blank=True)
    provisioning_error = models.TextField(blank=True)
    failure_step = models.CharField(max_length=50, blank=True)

    lab_access_url = models.CharField(max_length=500, blank=True)
    lab_credentials = models.JSONField(null=True, blank=True)

    vm_id = models.CharField(max_length=100, blank=True)
    network_id = models.CharField(max_length=100, blank=True)
    router_id = models.CharField(max_length=100, blank=True)
    vm_ip = models.CharField(max_length=50, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)


class OrderStateHistory(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="state_history")
    from_state = models.CharField(max_length=30, blank=True)
    to_state = models.CharField(max_length=30)
    triggered_by = models.CharField(max_length=20, choices=TriggeredBy.choices)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at"]


class OrderExtension(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="extensions")
    extension_days = models.PositiveIntegerField()
    cost_usd = models.DecimalField(max_digits=10, decimal_places=2)
    stripe_session_id = models.CharField(max_length=200)
    stripe_payment_intent_id = models.CharField(max_length=200, null=True, blank=True, db_index=True)
    paid_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
