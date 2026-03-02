from __future__ import annotations

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.audit.helpers import write_audit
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
