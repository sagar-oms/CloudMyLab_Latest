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
