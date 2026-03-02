from __future__ import annotations

from celery import shared_task

from apps.notifications.services import send_staff_qa_ready_email
from apps.orders.models import Order


@shared_task(name="notifications.notify_staff_qa_ready")
def notify_staff_qa_ready(order_id: str) -> int:
    order = Order.objects.filter(id=order_id).first()
    if order is None:
        return 0
    return send_staff_qa_ready_email(order)


@shared_task(name="notifications.send_expiry_warnings")
def send_expiry_warnings() -> int:
    return 0
