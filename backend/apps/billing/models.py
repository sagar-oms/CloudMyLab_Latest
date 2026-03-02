from __future__ import annotations

from django.db import models


class StripeWebhookLog(models.Model):
    stripe_event_id = models.CharField(max_length=200, unique=True, primary_key=True)
    event_type = models.CharField(max_length=100)
    processed_at = models.DateTimeField(auto_now_add=True)
    payload = models.JSONField(default=dict)

    def __str__(self) -> str:
        return self.stripe_event_id
