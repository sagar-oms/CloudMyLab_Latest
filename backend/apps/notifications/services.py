from __future__ import annotations

from django.contrib.auth import get_user_model
from django.core.mail import send_mail

from apps.accounts.models import UserRole


def send_staff_qa_ready_email(order) -> int:
    User = get_user_model()
    recipients = list(
        User.objects.filter(role__in=[UserRole.L1_SUPPORT, UserRole.L2_SUPPORT, UserRole.ADMIN], is_active=True)
        .values_list("email", flat=True)
    )
    if not recipients:
        return 0

    send_mail(
        subject=f"[CloudMyLab] Order {order.id} ready for QA",
        message=f"Order {order.id} entered SUPPORT_QA and is ready for verification.",
        from_email=None,
        recipient_list=recipients,
        fail_silently=True,
    )
    return len(recipients)


def send_lab_ready_email_to_customer(order) -> int:
    recipient = order.customer.email
    if not recipient:
        return 0

    first_item = order.items.order_by("created_at").first()
    lab_access_url = first_item.lab_access_url if first_item else ""
    send_mail(
        subject=f"[CloudMyLab] Your lab is ready - Order {order.id}",
        message=(
            f"Your lab is now active.\n\n"
            f"Order ID: {order.id}\n"
            f"Lab URL: {lab_access_url}\n"
        ),
        from_email=None,
        recipient_list=[recipient],
        fail_silently=True,
    )
    return 1
