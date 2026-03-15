from __future__ import annotations

from celery import shared_task

from apps.notifications.services import (
    send_expiry_warning_emails,
    send_lab_ready_email_to_customer,
    send_staff_qa_ready_email,
)
from apps.orders.models import Order


@shared_task(name="notifications.notify_staff_qa_ready")
def notify_staff_qa_ready(order_id: str) -> int:
    order = Order.objects.filter(id=order_id).first()
    if order is None:
        return 0
    return send_staff_qa_ready_email(order)


@shared_task(name="notifications.send_expiry_warnings")
def send_expiry_warnings() -> int:
    sent_3d = send_expiry_warning_emails(within_hours=72)  # 3 days
    sent_2d = send_expiry_warning_emails(within_hours=48)  # 2 days
    sent_1d = send_expiry_warning_emails(within_hours=24)  # 1 day
    sent_2h = send_expiry_warning_emails(within_hours=2)  # 2 hours
    return sent_3d + sent_2d + sent_1d + sent_2h


@shared_task(name="notifications.send_lab_ready_email")
def send_lab_ready_email(order_id: str) -> int:
    order = Order.objects.filter(id=order_id).select_related("customer").first()
    if order is None:
        return 0
    return send_lab_ready_email_to_customer(order)
