from __future__ import annotations

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.mail import EmailMultiAlternatives, send_mail
from django.db.models import Max
from django.utils import timezone

from apps.accounts.email_templates import (
    get_payment_confirmation_email_html,
    get_payment_confirmation_email_text,
)
from apps.accounts.models import UserRole
from apps.orders.models import Order, OrderState


def generate_and_store_invoice_pdf(order) -> str | None:
    """Generate PDF from the invoice HTML template, store in MinIO, return presigned URL."""
    from django.conf import settings
    if not settings.USE_MINIO:
        return None
    from django.core.files.base import ContentFile
    from weasyprint import HTML
    from apps.billing.models import Invoice

    # First create/save invoice to generate invoice_number
    invoice, _ = Invoice.objects.get_or_create(order=order)
    invoice.save()  # This will generate invoice_number if not set

    items = list(order.items.select_related("product").order_by("created_at"))
    html_body = get_payment_confirmation_email_html(order, invoice, items)
    pdf_bytes = HTML(string=html_body, base_url=settings.FRONTEND_URL).write_pdf()

    filename = f"{invoice.invoice_number}.pdf"
    invoice.pdf_file.save(filename, ContentFile(pdf_bytes), save=True)

    from apps.core.storage import tag_minio_object
    tag_minio_object(
        bucket_name=settings.MINIO_INVOICES_BUCKET,
        object_key=invoice.pdf_file.name,
        tags={
            "order-id": str(order.id),
            "customer-email": order.customer.email,
            "customer-id": str(order.customer.id),
        },
    )
    return invoice.pdf_file.url


def send_payment_confirmation_email(order) -> int:
    recipient = order.customer.email
    if not recipient:
        return 0

    from apps.billing.models import Invoice
    invoice, _ = Invoice.objects.get_or_create(order=order)
    invoice.save()  # Generate invoice_number if not set

    items = list(order.items.select_related("product").order_by("created_at"))
    text_body = get_payment_confirmation_email_text(order, items)
    html_body = get_payment_confirmation_email_html(order, invoice, items)

    msg = EmailMultiAlternatives(
        subject=f"[CloudMyLab] Payment Confirmed - Order {invoice.invoice_number}",
        body=text_body,
        from_email=None,
        to=[recipient],
    )
    msg.attach_alternative(html_body, "text/html")
    msg.send(fail_silently=True)
    return 1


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


def get_expiring_orders(*, customer, within_hours: int):
    window_end = timezone.now() + timedelta(hours=within_hours)
    return (
        Order.objects.filter(customer=customer, state__in=[OrderState.ACTIVE, OrderState.EXTENDED])
        .annotate(expiry_time=Max("items__end_time"))
        .filter(expiry_time__isnull=False, expiry_time__lte=window_end, expiry_time__gte=timezone.now())
        .order_by("expiry_time")
    )


def send_expiry_warning_emails(*, within_hours: int) -> int:
    window_end = timezone.now() + timedelta(hours=within_hours)
    expiring_orders = (
        Order.objects.filter(state__in=[OrderState.ACTIVE, OrderState.EXTENDED])
        .annotate(expiry_time=Max("items__end_time"))
        .filter(expiry_time__isnull=False, expiry_time__lte=window_end, expiry_time__gte=timezone.now())
        .select_related("customer")
        .order_by("expiry_time")
    )

    sent = 0
    for order in expiring_orders:
        send_mail(
            subject=f"[CloudMyLab] Lab expiry warning - Order {order.id}",
            message=f"Your lab will expire at {order.expiry_time.isoformat()} UTC.",
            from_email=None,
            recipient_list=[order.customer.email],
            fail_silently=True,
        )
        sent += 1
    return sent
