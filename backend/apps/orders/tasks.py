from __future__ import annotations

from datetime import timedelta

from celery import shared_task
from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.awx.models import AWXJobStatus, AWXJobType
from apps.awx.services import AWXLaunchError, AWXService
from apps.orders.models import OrderItem, OrderState, TriggeredBy
from apps.orders.services import InvalidStateTransitionError, OrderStateMachine


@shared_task(name="orders.trigger_due_provisioning_jobs")
def trigger_due_provisioning_jobs() -> int:
    now = timezone.now()
    due_items = (
        OrderItem.objects.select_related("order", "product")
        .filter(
            order__state=OrderState.PROVISIONING_SCHEDULED,
            state=OrderState.PROVISIONING_SCHEDULED,
            provision_trigger_time__lte=now,
        )
        .order_by("provision_trigger_time")
    )

    launched = 0
    awx = AWXService()

    for item in due_items:
        try:
            with transaction.atomic():
                awx.launch_provision_job(item)
                sm = OrderStateMachine(item.order)
                if item.order.state == OrderState.PROVISIONING_SCHEDULED:
                    sm.transition(
                        OrderState.PROVISIONING,
                        triggered_by=TriggeredBy.SYSTEM,
                        notes=f"Provisioning launched for item {item.id}",
                    )
            launched += 1
        except AWXLaunchError as exc:
            item.provisioning_error = str(exc)
            item.failure_step = "awx_launch"
            item.state = OrderState.FAILED
            item.save(update_fields=["provisioning_error", "failure_step", "state", "updated_at"])

            sm = OrderStateMachine(item.order)
            try:
                sm.transition(
                    OrderState.FAILED,
                    triggered_by=TriggeredBy.SYSTEM,
                    notes=f"AWX launch failed for item {item.id}",
                )
            except InvalidStateTransitionError:
                continue

    return launched


@shared_task(name="orders.trigger_due_destroy_jobs")
def trigger_due_destroy_jobs() -> int:
    now = timezone.now()
    max_attempts = max(1, int(getattr(settings, "DESTROY_MAX_ATTEMPTS", 3)))
    retry_interval_minutes = max(1, int(getattr(settings, "DESTROY_RETRY_INTERVAL_MINUTES", 10)))
    retry_window_start = now - timedelta(minutes=retry_interval_minutes)
    due_items = (
        OrderItem.objects.select_related("order", "product")
        .filter(
            order__state__in=[OrderState.ACTIVE, OrderState.EXTENDED, OrderState.CANCELLED],
            end_time__lte=now,
        )
        .exclude(state=OrderState.DESTROYED)
        .order_by("end_time")
    )

    launched = 0
    awx = AWXService()

    for item in due_items:
        running_destroy_exists = item.awx_jobs.filter(
            job_type=AWXJobType.DESTROY,
            status__in=[AWXJobStatus.PENDING, AWXJobStatus.RUNNING],
        ).exists()
        if running_destroy_exists:
            continue

        failed_destroy_jobs = item.awx_jobs.filter(
            job_type=AWXJobType.DESTROY,
            status=AWXJobStatus.FAILURE,
        ).order_by("-completed_at", "-launched_at")
        failed_attempts = failed_destroy_jobs.count()
        latest_failed_job = failed_destroy_jobs.first()

        if failed_attempts >= max_attempts:
            sm = OrderStateMachine(item.order)
            notes = (
                f"Destroy failed after {failed_attempts} attempts "
                f"(max {max_attempts}). Manual intervention required."
            )
            try:
                sm.transition(
                    OrderState.DESTROY_FAILED,
                    triggered_by=TriggeredBy.SYSTEM,
                    notes=notes,
                )
            except InvalidStateTransitionError:
                item.state = OrderState.DESTROY_FAILED
                item.save(update_fields=["state", "updated_at"])

            if latest_failed_job is not None:
                if latest_failed_job.failure_step:
                    item.failure_step = latest_failed_job.failure_step
                if latest_failed_job.error_message:
                    item.provisioning_error = latest_failed_job.error_message
                item.save(update_fields=["failure_step", "provisioning_error", "updated_at"])
            continue

        if latest_failed_job is not None:
            last_attempt_at = latest_failed_job.completed_at or latest_failed_job.launched_at
            if last_attempt_at and last_attempt_at > retry_window_start:
                continue

        try:
            awx.launch_destroy_job(item)
            launched += 1
        except AWXLaunchError as exc:
            item.provisioning_error = str(exc)
            item.failure_step = "awx_destroy_launch"
            item.save(update_fields=["provisioning_error", "failure_step", "updated_at"])

    return launched
