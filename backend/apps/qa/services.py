from __future__ import annotations

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.audit.helpers import write_audit
from apps.awx.models import AWXJobStatus, AWXJobType
from apps.awx.services import AWXLaunchError, AWXService
from apps.orders.models import OrderState, TriggeredBy
from apps.products.models import QAChecklistTemplate
from apps.qa.models import QAChecklistItem, QAItemStatus


def initialize_checklist_for_order(order) -> int:
    created_count = 0

    product_ids = order.items.values_list("product_id", flat=True).distinct()
    templates = QAChecklistTemplate.objects.filter(product_id__in=product_ids).order_by("order")

    for template in templates:
        _item, created = QAChecklistItem.objects.get_or_create(
            order=order,
            checklist_key=template.checklist_key,
            defaults={
                "label": template.label,
                "description": template.description,
                "is_required": template.is_required,
                "display_order": template.order,
            },
        )
        if created:
            created_count += 1

    return created_count


def get_qa_progress(order) -> dict:
    required_items = order.qa_items.filter(is_required=True)
    total_required = required_items.count()
    passed_required = required_items.filter(status=QAItemStatus.PASSED).count()
    failed_required = required_items.filter(status=QAItemStatus.FAILED).count()

    return {
        "total_required": total_required,
        "passed_required": passed_required,
        "failed_required": failed_required,
        "all_required_passed": total_required > 0 and passed_required == total_required,
    }


@transaction.atomic
def pass_item(*, order, checklist_key: str, actor, notes: str = "") -> tuple[QAChecklistItem, dict]:
    if order.state != OrderState.SUPPORT_QA:
        raise ValidationError("Order must be in SUPPORT_QA")

    qa_item = order.qa_items.filter(checklist_key=checklist_key).first()
    if qa_item is None:
        raise ValidationError("Checklist item not found")
    if qa_item.status not in {QAItemStatus.PENDING, QAItemStatus.RESOLVED}:
        raise ValidationError("Checklist item must be PENDING or RESOLVED")

    qa_item.status = QAItemStatus.PASSED
    qa_item.checked_by = actor
    qa_item.checked_at = timezone.now()
    qa_item.notes = notes or qa_item.notes
    qa_item.save(update_fields=["status", "checked_by", "checked_at", "notes", "updated_at"])

    write_audit(
        order=order,
        actor=actor,
        event_type="qa_item_passed",
        triggered_by=TriggeredBy.STAFF,
        before_state=order.state,
        after_state=order.state,
        metadata={"checklist_key": checklist_key, "notes": notes},
    )

    progress = get_qa_progress(order)
    if progress["all_required_passed"]:
        from apps.orders.services import OrderStateMachine

        sm = OrderStateMachine(order, actor=actor)
        sm.transition(
            OrderState.READY_FOR_DELIVERY,
            triggered_by=TriggeredBy.STAFF,
            notes="All required QA checklist items passed",
        )
        progress = get_qa_progress(order)

    return qa_item, progress


@transaction.atomic
def fail_item(*, order, checklist_key: str, actor, failure_reason: str) -> QAChecklistItem:
    if order.state != OrderState.SUPPORT_QA:
        raise ValidationError("Order must be in SUPPORT_QA")

    qa_item = order.qa_items.filter(checklist_key=checklist_key).first()
    if qa_item is None:
        raise ValidationError("Checklist item not found")
    if qa_item.status not in {QAItemStatus.PENDING, QAItemStatus.PASSED}:
        raise ValidationError("Checklist item must be PENDING or PASSED")

    qa_item.status = QAItemStatus.FAILED
    qa_item.failure_reason = failure_reason
    qa_item.checked_by = actor
    qa_item.checked_at = timezone.now()
    qa_item.save(update_fields=["status", "failure_reason", "checked_by", "checked_at", "updated_at"])

    write_audit(
        order=order,
        actor=actor,
        event_type="qa_item_failed",
        triggered_by=TriggeredBy.STAFF,
        before_state=order.state,
        after_state=order.state,
        metadata={"checklist_key": checklist_key, "failure_reason": failure_reason},
    )

    from apps.orders.services import OrderStateMachine

    sm = OrderStateMachine(order, actor=actor)
    sm.transition(
        OrderState.QA_FAILED,
        triggered_by=TriggeredBy.STAFF,
        notes=f"Checklist item failed: {checklist_key}",
    )
    return qa_item


@transaction.atomic
def resolve_item(*, order, checklist_key: str, actor, notes: str = "") -> QAChecklistItem:
    if order.state != OrderState.QA_FAILED:
        raise ValidationError("Order must be in QA_FAILED")

    qa_item = order.qa_items.filter(checklist_key=checklist_key).first()
    if qa_item is None:
        raise ValidationError("Checklist item not found")
    if qa_item.status != QAItemStatus.FAILED:
        raise ValidationError("Checklist item must be FAILED")

    qa_item.status = QAItemStatus.RESOLVED
    qa_item.checked_by = actor
    qa_item.checked_at = timezone.now()
    qa_item.notes = notes or qa_item.notes
    qa_item.save(update_fields=["status", "checked_by", "checked_at", "notes", "updated_at"])

    write_audit(
        order=order,
        actor=actor,
        event_type="qa_item_resolved",
        triggered_by=TriggeredBy.STAFF,
        before_state=order.state,
        after_state=order.state,
        metadata={"checklist_key": checklist_key, "notes": notes},
    )

    from apps.orders.services import OrderStateMachine

    sm = OrderStateMachine(order, actor=actor)
    sm.transition(
        OrderState.SUPPORT_QA,
        triggered_by=TriggeredBy.STAFF,
        notes=f"Checklist item resolved: {checklist_key}",
    )
    return qa_item


@transaction.atomic
def deliver_order(*, order, actor):
    if order.state != OrderState.READY_FOR_DELIVERY:
        raise ValidationError("Order must be in READY_FOR_DELIVERY")

    order.delivered_by = actor
    order.delivered_at = timezone.now()
    order.save(update_fields=["delivered_by", "delivered_at", "updated_at"])

    from apps.orders.services import OrderStateMachine

    sm = OrderStateMachine(order, actor=actor)
    sm.transition(
        OrderState.ACTIVE,
        triggered_by=TriggeredBy.STAFF,
        notes="Delivered by support staff",
    )

    write_audit(
        order=order,
        actor=actor,
        event_type="order_delivered",
        triggered_by=TriggeredBy.STAFF,
        before_state=OrderState.READY_FOR_DELIVERY,
        after_state=OrderState.ACTIVE,
        metadata={"delivered_by": str(actor.id)},
    )

    from apps.notifications.tasks import send_lab_ready_email

    transaction.on_commit(lambda: send_lab_ready_email.delay(str(order.id)))
    return order


@transaction.atomic
def cancel_order(*, order, actor, reason: str) -> tuple[object, int]:
    if order.state in {OrderState.CANCELLED, OrderState.DESTROYED}:
        raise ValidationError("Order is already terminal")

    before_state = order.state
    destroy_jobs_launched = 0
    awx = AWXService()

    for item in order.items.select_related("product").all():
        if item.current_awx_job_id:
            current_awx_job = item.awx_jobs.filter(id=item.current_awx_job_id).first()
            if current_awx_job is not None:
                awx.cancel_job(current_awx_job)

        has_infra = bool(item.vm_id or item.network_id or item.router_id or item.lab_access_url)
        if has_infra and item.state != OrderState.DESTROYED:
            running_destroy_exists = item.awx_jobs.filter(
                job_type=AWXJobType.DESTROY,
                status__in=[AWXJobStatus.PENDING, AWXJobStatus.RUNNING],
            ).exists()
            if not running_destroy_exists:
                try:
                    awx.launch_destroy_job(item)
                    destroy_jobs_launched += 1
                except AWXLaunchError:
                    # Keep cancellation path resilient; failed destroy launch is observable in admin views.
                    pass

    from apps.orders.services import OrderStateMachine

    sm = OrderStateMachine(order, actor=actor)
    sm.transition(
        OrderState.CANCELLED,
        triggered_by=TriggeredBy.STAFF,
        notes=reason,
    )
    order.cancellation_reason = reason
    order.save(update_fields=["cancellation_reason", "updated_at"])

    write_audit(
        order=order,
        actor=actor,
        event_type="order_cancelled",
        triggered_by=TriggeredBy.STAFF,
        before_state=before_state,
        after_state=OrderState.CANCELLED,
        metadata={"reason": reason, "destroy_jobs_launched": destroy_jobs_launched},
    )
    return order, destroy_jobs_launched


@transaction.atomic
def retry_provisioning(*, order, actor, notes: str = "", strategy: str = "FULL_RETRY") -> tuple[object, list[int], dict]:
    if order.state != OrderState.FAILED:
        raise ValidationError("Order must be in FAILED")
    if strategy not in {"FULL_RETRY", "FAILED_STEP"}:
        raise ValidationError("Invalid retry strategy")

    failed_steps = [step for step in order.items.values_list("failure_step", flat=True) if step]
    failed_step_context = ""
    if failed_steps:
        failed_step_context = sorted(set(failed_steps), key=failed_steps.index)[0]

    scope_behavior = (
        "logical_failed_step_context"
        if strategy == "FAILED_STEP"
        else "full_workflow"
    )
    retry_notes = notes or "Admin retry requested"
    if strategy == "FAILED_STEP" and failed_step_context:
        retry_notes = f"{retry_notes} (target_failed_step={failed_step_context})"

    from apps.orders.services import OrderStateMachine

    sm = OrderStateMachine(order, actor=actor)
    sm.transition(
        OrderState.PROVISIONING_SCHEDULED,
        triggered_by=TriggeredBy.STAFF,
        notes=retry_notes,
    )
    order.items.update(state=OrderState.PROVISIONING_SCHEDULED, updated_at=timezone.now())

    awx = AWXService()
    launched_job_ids: list[int] = []
    for item in order.items.select_related("product").all():
        awx_job = awx.launch_provision_job(item)
        launched_job_ids.append(awx_job.awx_job_id)

    sm.transition(
        OrderState.PROVISIONING,
        triggered_by=TriggeredBy.SYSTEM,
        notes="Retry launched provisioning jobs",
    )

    write_audit(
        order=order,
        actor=actor,
        event_type="provisioning_retry_triggered",
        triggered_by=TriggeredBy.STAFF,
        before_state=OrderState.FAILED,
        after_state=OrderState.PROVISIONING,
        metadata={
            "awx_job_ids": launched_job_ids,
            "notes": notes,
            "retry_strategy": strategy,
            "failed_step_context": failed_step_context,
            "scope_behavior": scope_behavior,
        },
    )
    return order, launched_job_ids, {
        "retry_strategy": strategy,
        "failed_step_context": failed_step_context,
        "scope_behavior": scope_behavior,
    }
