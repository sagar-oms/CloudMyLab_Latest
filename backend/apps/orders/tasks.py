from __future__ import annotations

from celery import shared_task
from django.db import transaction
from django.utils import timezone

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
    return 0
