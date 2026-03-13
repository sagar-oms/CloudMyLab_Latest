from __future__ import annotations

import uuid

from django.db import models


class AWXJobType(models.TextChoices):
    PROVISION = "provision", "Provision"
    DESTROY = "destroy", "Destroy"


class AWXJobStatus(models.TextChoices):
    PENDING = "PENDING", "Pending"
    RUNNING = "RUNNING", "Running"
    SUCCESS = "SUCCESS", "Success"
    FAILURE = "FAILURE", "Failure"
    CANCELLED = "CANCELLED", "Cancelled"


class AWXJob(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order_item = models.ForeignKey("orders.OrderItem", on_delete=models.CASCADE, related_name="awx_jobs")
    awx_job_id = models.PositiveIntegerField(db_index=True)
    job_type = models.CharField(max_length=20, choices=AWXJobType.choices)
    status = models.CharField(max_length=20, choices=AWXJobStatus.choices, default=AWXJobStatus.PENDING)
    launched_at = models.DateTimeField(auto_now_add=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    launch_payload = models.JSONField(default=dict)
    callback_payload = models.JSONField(default=dict)
    failure_step = models.CharField(max_length=50, blank=True)
    error_message = models.TextField(blank=True)
    log_file = models.FileField(
        storage="apps.core.storage.AnsibleLogStorage",
        upload_to="ansible-logs/%Y/%m/",
        null=True,
        blank=True,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-launched_at"]

    def __str__(self) -> str:
        return f"{self.job_type}:{self.awx_job_id}"


class AWXWebhookLog(models.Model):
    awx_job_id = models.PositiveIntegerField(unique=True)
    order_item_id = models.UUIDField()
    received_at = models.DateTimeField(auto_now_add=True)
    status = models.CharField(max_length=20)

    class Meta:
        ordering = ["-received_at"]

    def __str__(self) -> str:
        return f"{self.awx_job_id}:{self.status}"
