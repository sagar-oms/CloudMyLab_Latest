from __future__ import annotations

from dataclasses import dataclass

from django.db import transaction
from django.utils import timezone

from apps.audit.helpers import write_audit
from apps.orders.models import Order, OrderState, OrderStateHistory
from apps.qa.models import QAItemStatus
from apps.qa.services import initialize_checklist_for_order


class InvalidStateTransitionError(Exception):
    pass


@dataclass(frozen=True)
class TransitionContext:
    triggered_by: str
    notes: str


class OrderStateMachine:
    ALLOWED_TRANSITIONS = {
        OrderState.PENDING_PAYMENT: {OrderState.PAYMENT_CONFIRMED, OrderState.CANCELLED},
        OrderState.PAYMENT_CONFIRMED: {OrderState.PROVISIONING_SCHEDULED, OrderState.CANCELLED},
        OrderState.PROVISIONING_SCHEDULED: {OrderState.PROVISIONING, OrderState.CANCELLED},
        OrderState.PROVISIONING: {OrderState.PROVISIONING_COMPLETE, OrderState.FAILED, OrderState.CANCELLED},
        OrderState.PROVISIONING_COMPLETE: {OrderState.SUPPORT_QA, OrderState.CANCELLED},
        OrderState.SUPPORT_QA: {OrderState.QA_FAILED, OrderState.READY_FOR_DELIVERY, OrderState.CANCELLED},
        OrderState.QA_FAILED: {OrderState.SUPPORT_QA, OrderState.CANCELLED},
        OrderState.READY_FOR_DELIVERY: {OrderState.ACTIVE, OrderState.CANCELLED},
        OrderState.ACTIVE: {
            OrderState.EXTENDED,
            OrderState.DESTROYED,
            OrderState.DESTROY_FAILED,
            OrderState.CANCELLED,
        },
        OrderState.EXTENDED: {
            OrderState.EXTENDED,
            OrderState.DESTROYED,
            OrderState.DESTROY_FAILED,
            OrderState.CANCELLED,
        },
        OrderState.FAILED: {OrderState.PROVISIONING_SCHEDULED, OrderState.CANCELLED},
        OrderState.CANCELLED: {OrderState.DESTROYED, OrderState.DESTROY_FAILED},
        OrderState.DESTROY_FAILED: {OrderState.DESTROYED},
    }

    def __init__(self, order: Order, actor=None):
        self.order = order
        self.actor = actor

    @transaction.atomic
    def transition(self, new_state: str, *, triggered_by: str, notes: str = "") -> Order:
        context = TransitionContext(triggered_by=triggered_by, notes=notes)
        self._validate_guard(new_state)
        old_state = self.order.state

        self.order.state = new_state
        self._apply_side_effects(old_state, new_state)

        update_fields = ["state", "updated_at"]
        if new_state == OrderState.PAYMENT_CONFIRMED:
            update_fields.append("payment_confirmed_at")
        self.order.save(update_fields=update_fields)

        self._write_history(old_state, new_state, context)
        self._write_audit(old_state, new_state, context)
        return self.order

    def _validate_guard(self, new_state: str) -> None:
        if self.order.state == OrderState.DESTROYED:
            raise InvalidStateTransitionError("Cannot transition from terminal state")

        allowed = self.ALLOWED_TRANSITIONS.get(self.order.state, set())
        if new_state not in allowed:
            raise InvalidStateTransitionError(f"Invalid transition: {self.order.state} -> {new_state}")

        if new_state == OrderState.READY_FOR_DELIVERY:
            required_items = self.order.qa_items.filter(is_required=True)
            if required_items.exclude(status=QAItemStatus.PASSED).exists():
                raise InvalidStateTransitionError(
                    "Cannot transition to READY_FOR_DELIVERY until all required QA items are PASSED"
                )

    def _apply_side_effects(self, _old_state: str, new_state: str) -> None:
        if new_state == OrderState.PAYMENT_CONFIRMED:
            self.order.payment_confirmed_at = timezone.now()
        if new_state == OrderState.ACTIVE:
            self.order.items.exclude(state=OrderState.DESTROYED).update(
                state=OrderState.ACTIVE,
                updated_at=timezone.now(),
            )
        if new_state == OrderState.EXTENDED:
            self.order.items.exclude(state=OrderState.DESTROYED).update(
                state=OrderState.EXTENDED,
                updated_at=timezone.now(),
            )
        if new_state == OrderState.CANCELLED:
            self.order.items.exclude(state=OrderState.DESTROYED).update(
                state=OrderState.CANCELLED,
                updated_at=timezone.now(),
            )
        if new_state == OrderState.DESTROY_FAILED:
            self.order.items.exclude(state=OrderState.DESTROYED).update(
                state=OrderState.DESTROY_FAILED,
                updated_at=timezone.now(),
            )
        if new_state == OrderState.DESTROYED:
            self.order.items.update(state=OrderState.DESTROYED, updated_at=timezone.now())
        if new_state == OrderState.SUPPORT_QA:
            initialize_checklist_for_order(self.order)
            from apps.notifications.tasks import notify_staff_qa_ready

            transaction.on_commit(lambda: notify_staff_qa_ready.delay(str(self.order.id)))

    def _write_history(self, old_state: str, new_state: str, context: TransitionContext) -> None:
        OrderStateHistory.objects.create(
            order=self.order,
            from_state=old_state,
            to_state=new_state,
            triggered_by=context.triggered_by,
            actor=self.actor,
            notes=context.notes,
        )

    def _write_audit(self, old_state: str, new_state: str, context: TransitionContext) -> None:
        write_audit(
            order=self.order,
            actor=self.actor,
            event_type="state_transitioned",
            triggered_by=context.triggered_by,
            before_state=old_state,
            after_state=new_state,
            metadata={"notes": context.notes},
        )
