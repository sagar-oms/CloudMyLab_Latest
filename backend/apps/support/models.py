from __future__ import annotations

import uuid
from datetime import timedelta

from django.conf import settings
from django.db import models
from django.utils import timezone


class SupportTicketPriority(models.TextChoices):
    LOW = "LOW", "Low"
    MEDIUM = "MEDIUM", "Medium"
    HIGH = "HIGH", "High"
    URGENT = "URGENT", "Urgent"


class SupportTicketStatus(models.TextChoices):
    OPEN = "OPEN", "Open"
    IN_PROGRESS = "IN_PROGRESS", "In Progress"
    SUPPORT_PENDING = "SUPPORT_PENDING", "Support Pending"
    PENDING_CUSTOMER = "PENDING_CUSTOMER", "Pending Customer"
    RESOLVED = "RESOLVED", "Resolved"
    CLOSED = "CLOSED", "Closed"


class SupportShiftKey(models.TextChoices):
    MORNING = "MORNING", "Morning"
    AFTERNOON = "AFTERNOON", "Afternoon"
    NIGHT = "NIGHT", "Night"


class SupportShiftStatus(models.TextChoices):
    CONFIRMED = "CONFIRMED", "Confirmed"
    ACTIVE = "ACTIVE", "Active"
    PENDING = "PENDING", "Pending"
    GAP = "GAP", "Gap"


class SupportSwapRequestStatus(models.TextChoices):
    NEW = "NEW", "New"
    REVIEW = "REVIEW", "Review"
    APPROVED = "APPROVED", "Approved"
    DECLINED = "DECLINED", "Declined"
    CANCELLED = "CANCELLED", "Cancelled"


SLA_CONFIG = {
    SupportTicketPriority.URGENT: {"first_response": 1, "resolution": 4},
    SupportTicketPriority.HIGH: {"first_response": 4, "resolution": 24},
    SupportTicketPriority.MEDIUM: {"first_response": 8, "resolution": 48},
    SupportTicketPriority.LOW: {"first_response": 24, "resolution": 168},
}


class SupportShiftConfig(models.Model):
    shift_key = models.CharField(max_length=20, choices=SupportShiftKey.choices, unique=True)
    label = models.CharField(max_length=50)
    start_time = models.TimeField()
    end_time = models.TimeField()
    sort_order = models.PositiveSmallIntegerField(default=0)
    is_active = models.BooleanField(default=True)
    tone = models.CharField(max_length=20, default="blue")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["sort_order", "shift_key"]

    def __str__(self) -> str:
        return f"SupportShiftConfig({self.shift_key}, {self.start_time}-{self.end_time})"


class SupportEngineerProfile(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="support_engineer_profile",
    )
    title = models.CharField(max_length=120, default="Support Engineer")
    location = models.CharField(max_length=120, default="Remote")
    timezone = models.CharField(max_length=64, default="UTC")
    hours_per_week = models.PositiveSmallIntegerField(default=40)
    can_manage_roster = models.BooleanField(default=False)
    is_roster_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["user__email"]

    def __str__(self) -> str:
        return f"SupportEngineerProfile({self.user.email})"


class SupportTag(models.Model):
    name = models.CharField(max_length=50, unique=True)
    slug = models.SlugField(max_length=50, unique=True)
    color = models.CharField(max_length=7, default="#6B7280")
    description = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class SupportTicket(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    customer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="support_tickets")
    order = models.ForeignKey("orders.Order", null=True, blank=True, on_delete=models.SET_NULL, related_name="support_tickets")
    subject = models.CharField(max_length=255)
    category = models.CharField(max_length=100, blank=True)
    priority = models.CharField(max_length=20, choices=SupportTicketPriority.choices, default=SupportTicketPriority.MEDIUM)
    status = models.CharField(max_length=30, choices=SupportTicketStatus.choices, default=SupportTicketStatus.OPEN)
    assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="assigned_support_tickets",
    )
    problem_description = models.TextField(blank=True, default="")
    troubleshooting_done = models.TextField(blank=True, default="")
    resolution_summary = models.TextField(blank=True, default="")
    last_customer_message_at = models.DateTimeField(null=True, blank=True)
    last_staff_message_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    tags = models.ManyToManyField(SupportTag, blank=True, related_name="tickets")

    first_response_at = models.DateTimeField(null=True, blank=True)
    first_response_sla = models.PositiveSmallIntegerField(
        null=True,
        blank=True,
        help_text="SLA in hours for first response",
    )
    resolution_sla = models.PositiveSmallIntegerField(
        null=True,
        blank=True,
        help_text="SLA in hours for resolution",
    )
    sla_breached = models.BooleanField(default=False)
    sla_breach_notified = models.BooleanField(default=False)

    class Meta:
        ordering = ["-updated_at"]

    def __str__(self) -> str:
        return f"SupportTicket({self.id}, {self.status})"

    @property
    def is_sla_breached(self) -> bool:
        """Calculate if SLA is breached"""
        if self.status in [SupportTicketStatus.RESOLVED, SupportTicketStatus.CLOSED]:
            return self.sla_breached

        now = timezone.now()

        if not self.first_response_at:
            sla_hours = self.first_response_sla or SLA_CONFIG.get(self.priority, {}).get("first_response", 8)
            sla_deadline = self.created_at + timedelta(hours=sla_hours)
            if now > sla_deadline:
                return True

        sla_hours = self.resolution_sla or SLA_CONFIG.get(self.priority, {}).get("resolution", 48)
        sla_deadline = self.created_at + timedelta(hours=sla_hours)
        if now > sla_deadline:
            return True

        return False

    def save(self, *args, **kwargs):
        if not self.pk and self.priority:
            config = SLA_CONFIG.get(self.priority, {})
            if not self.first_response_sla:
                self.first_response_sla = config.get("first_response", 8)
            if not self.resolution_sla:
                self.resolution_sla = config.get("resolution", 48)
        super().save(*args, **kwargs)


class SupportTicketMessage(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    ticket = models.ForeignKey(SupportTicket, on_delete=models.CASCADE, related_name="messages")
    sender = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="support_messages")
    sender_role = models.CharField(max_length=20)
    body = models.TextField()
    is_internal = models.BooleanField(
        default=False,
        help_text="If true, this message is only visible to staff"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at"]

    def __str__(self) -> str:
        return f"SupportTicketMessage({self.ticket_id}, {self.sender_id})"

    def is_visible_to(self, user):
        if self.is_internal:
            return user.is_staff or user.is_superuser
        return True


class SupportRosterAssignment(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    week_start = models.DateField(db_index=True)
    day_index = models.PositiveSmallIntegerField()
    shift_key = models.CharField(max_length=20, choices=SupportShiftKey.choices)
    engineer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="support_roster_assignments",
    )
    status = models.CharField(max_length=20, choices=SupportShiftStatus.choices, default=SupportShiftStatus.CONFIRMED)
    notes = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["week_start", "day_index", "shift_key"]
        constraints = [
            models.UniqueConstraint(
                fields=["week_start", "day_index", "shift_key"],
                name="uniq_support_roster_assignment_slot",
            )
        ]

    def __str__(self) -> str:
        return f"SupportRosterAssignment({self.week_start}, {self.day_index}, {self.shift_key})"


class SupportRosterPresenceStatus(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    assignment = models.OneToOneField(
        SupportRosterAssignment,
        on_delete=models.CASCADE,
        related_name="presence_status",
    )
    engineer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="support_roster_presence_statuses",
    )
    is_online = models.BooleanField(default=False)
    last_check_in_at = models.DateTimeField(null=True, blank=True)
    last_check_out_at = models.DateTimeField(null=True, blank=True)
    note = models.TextField(blank=True, default="")
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="updated_support_roster_presence_statuses",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]

    def __str__(self) -> str:
        return f"SupportRosterPresenceStatus({self.assignment_id}, online={self.is_online})"


class SupportSwapRequest(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    assignment = models.ForeignKey(SupportRosterAssignment, on_delete=models.CASCADE, related_name="swap_requests")
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="requested_support_swaps",
    )
    target_engineer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="targeted_support_swaps",
    )
    target_day_index = models.PositiveSmallIntegerField(null=True, blank=True)
    target_shift_key = models.CharField(max_length=20, choices=SupportShiftKey.choices, blank=True, default="")
    reason = models.TextField()
    status = models.CharField(max_length=20, choices=SupportSwapRequestStatus.choices, default=SupportSwapRequestStatus.NEW)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="reviewed_support_swaps",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    review_notes = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"SupportSwapRequest({self.id}, {self.status})"


class SupportTicketSurvey(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    ticket = models.OneToOneField(
        SupportTicket,
        on_delete=models.CASCADE,
        related_name="survey"
    )
    rating = models.PositiveSmallIntegerField(
        choices=[(i, str(i)) for i in range(1, 6)],
        null=True, blank=True
    )
    comment = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    responded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]


class SupportCannedResponse(models.Model):
    title = models.CharField(max_length=100)
    slug = models.SlugField(max_length=100, unique=True)
    category = models.CharField(max_length=100, blank=True)
    body = models.TextField()
    available_variables = models.JSONField(default=list)
    is_active = models.BooleanField(default=True)
    usage_count = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["category", "title"]

    def __str__(self):
        return self.title