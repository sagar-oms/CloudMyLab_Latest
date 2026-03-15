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
        User.objects.filter(
            role__in=[UserRole.L1_SUPPORT, UserRole.L2_SUPPORT, UserRole.ADMIN], is_active=True
        ).values_list("email", flat=True)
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


def format_order_ref(order_id, length=8):
    """Format order ID as human-readable reference (e.g., CML-75B849D6)."""
    normalized = order_id.replace("-", "").upper()
    return f"CML-{normalized[:length]}"


def get_lab_access_info(order):
    """Get lab access information from centralized credentials or order items."""
    try:
        from apps.accounts.models import CustomerCredential

        cred = CustomerCredential.objects.filter(customer=order.customer).first()
        if cred:
            return {
                "lab_url": cred.eveng_lab_url or "",
                "username": cred.eveng_username or "",
                "password": cred.eveng_password or "",
                "vdi_url": cred.vdi_session_url or "",
                "vdi_username": cred.inuvika_username or "",
                "vdi_password": cred.inuvika_password or "",
            }
    except Exception:
        pass

    # Fallback to order item credentials
    first_item = order.items.select_related("product").order_by("created_at").first()
    if not first_item:
        return {}

    creds = first_item.lab_credentials or {}
    return {
        "lab_url": first_item.lab_access_url or "",
        "username": creds.get("eveng_username", ""),
        "password": creds.get("eveng_password", ""),
        "vdi_url": creds.get("vdi_session_url", ""),
        "vdi_username": creds.get("inuvika_username", ""),
        "vdi_password": creds.get("inuvika_password", ""),
    }


def send_lab_ready_email_to_customer(order) -> int:
    from django.conf import settings
    from django.core.mail import EmailMultiAlternatives

    recipient = order.customer.email
    if not recipient:
        return 0

    frontend_url = getattr(settings, "FRONTEND_URL", "http://localhost:3000")
    order_details_url = f"{frontend_url}/orders/{order.id}"
    order_ref = format_order_ref(str(order.id))
    lab_info = get_lab_access_info(order)

    first_item = order.items.select_related("product").order_by("created_at").first()
    product_name = first_item.product.name if first_item and first_item.product else "your lab"
    start_time = (
        first_item.start_time.strftime("%d %b %Y, %H:%M UTC")
        if first_item and first_item.start_time
        else "—"
    )
    end_time = (
        first_item.end_time.strftime("%d %b %Y, %H:%M UTC")
        if first_item and first_item.end_time
        else "—"
    )

    customer = order.customer
    full_name = f"{customer.first_name} {customer.last_name}".strip() or customer.email

    html_content = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Your Lab is Ready - CloudMyLab</title>
</head>
<body style="margin:0;padding:0;background-color:#f0f4fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f0f4fb;padding:32px 0;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;">
          <!-- Header -->
          <tr>
            <td style="background:linear-gradient(135deg,#1a3a8f 0%,#0e2260 100%);padding:32px 36px;border-radius:12px 12px 0 0;text-align:center;">
              <h1 style="margin:0;color:#ffffff;font-size:26px;font-weight:700;letter-spacing:-0.5px;">CloudMyLab</h1>
              <p style="margin:6px 0 0;color:#93b8ff;font-size:14px;">Your Lab is Ready!</p>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="background:#ffffff;padding:32px 36px;">
              <p style="margin:0 0 8px;color:#1e2d50;font-size:22px;font-weight:700;">Hi {full_name}!</p>
              <p style="margin:0 0 24px;color:#566380;font-size:15px;">Great news! Your lab environment is now ready and active. You can start using it right away.</p>

              <!-- Order Meta -->
              <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:28px;">
                <tr>
                  <td style="width:50%;vertical-align:top;">
                    <p style="margin:0;font-size:11px;font-weight:700;color:#8a9ab8;text-transform:uppercase;letter-spacing:0.08em;">Order Reference</p>
                    <p style="margin:4px 0 0;font-size:18px;font-weight:600;color:#1e2d50;">{order_ref}</p>
                  </td>
                  <td style="width:50%;vertical-align:top;text-align:right;">
                    <p style="margin:0;font-size:11px;font-weight:700;color:#8a9ab8;text-transform:uppercase;letter-spacing:0.08em;">Lab Name</p>
                    <p style="margin:4px 0 0;font-size:15px;font-weight:600;color:#1e2d50;">{product_name}</p>
                  </td>
                </tr>
                <tr>
                  <td style="padding-top:16px;vertical-align:top;">
                    <p style="margin:0;font-size:11px;font-weight:700;color:#8a9ab8;text-transform:uppercase;letter-spacing:0.08em;">Lab Start</p>
                    <p style="margin:4px 0 0;font-size:15px;font-weight:600;color:#1e2d50;">{start_time}</p>
                  </td>
                  <td style="padding-top:16px;vertical-align:top;text-align:right;">
                    <p style="margin:0;font-size:11px;font-weight:700;color:#8a9ab8;text-transform:uppercase;letter-spacing:0.08em;">Lab End</p>
                    <p style="margin:4px 0 0;font-size:15px;font-weight:600;color:#1e2d50;">{end_time}</p>
                  </td>
                </tr>
              </table>

              <!-- Access Credentials -->
              <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e8ecf4;border-radius:8px;overflow:hidden;margin-bottom:24px;">
                <thead>
                  <tr style="background:#f5f8ff;">
                    <th style="padding:12px 16px;text-align:left;font-size:12px;font-weight:700;color:#1e2d50;border-bottom:1px solid #e8ecf4;">Access Information</th>
                    <th style="padding:12px 16px;text-align:right;font-size:12px;font-weight:700;color:#1e2d50;border-bottom:1px solid #e8ecf4;">Details</th>
                  </tr>
                </thead>
                <tbody style="color:#1e2d50;font-size:14px;">
                  <tr>
                    <td style="padding:12px 16px;border-bottom:1px solid #e8ecf4;font-weight:600;">Lab URL</td>
                    <td style="padding:12px 16px;text-align:right;border-bottom:1px solid #e8ecf4;"><a href="{lab_info['lab_url']}" style="color:#2563eb;text-decoration:none;">{lab_info['lab_url']}</a></td>
                  </tr>
                  <tr>
                    <td style="padding:12px 16px;border-bottom:1px solid #e8ecf4;font-weight:600;">Username</td>
                    <td style="padding:12px 16px;text-align:right;border-bottom:1px solid #e8ecf4;font-family:monospace;">{lab_info['username']}</td>
                  </tr>
                  <tr>
                    <td style="padding:12px 16px;font-weight:600;">Password</td>
                    <td style="padding:12px 16px;text-align:right;font-family:monospace;">{lab_info['password']}</td>
                  </tr>
                </tbody>
              </table>

              <!-- VDI Access (if available) -->
              {f'''
              <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e8ecf4;border-radius:8px;overflow:hidden;margin-bottom:24px;">
                <thead>
                  <tr style="background:#f5f8ff;">
                    <th style="padding:12px 16px;text-align:left;font-size:12px;font-weight:700;color:#1e2d50;border-bottom:1px solid #e8ecf4;">VDI Access (Inuvika)</th>
                    <th style="padding:12px 16px;text-align:right;font-size:12px;font-weight:700;color:#1e2d50;border-bottom:1px solid #e8ecf4;">Details</th>
                  </tr>
                </thead>
                <tbody style="color:#1e2d50;font-size:14px;">
                  <tr>
                    <td style="padding:12px 16px;border-bottom:1px solid #e8ecf4;font-weight:600;">VDI URL</td>
                    <td style="padding:12px 16px;text-align:right;border-bottom:1px solid #e8ecf4;"><a href="{lab_info['vdi_url']}" style="color:#2563eb;text-decoration:none;">Access VDI</a></td>
                  </tr>
                  <tr>
                    <td style="padding:12px 16px;border-bottom:1px solid #e8ecf4;font-weight:600;">Username</td>
                    <td style="padding:12px 16px;text-align:right;border-bottom:1px solid #e8ecf4;font-family:monospace;">{lab_info['vdi_username']}</td>
                  </tr>
                  <tr>
                    <td style="padding:12px 16px;font-weight:600;">Password</td>
                    <td style="padding:12px 16px;text-align:right;font-family:monospace;">{lab_info['vdi_password']}</td>
                  </tr>
                </tbody>
              </table>
              ''' if lab_info.get('vdi_url') else ''}

              <!-- CTA Button - points to order details page -->
              <div style="text-align:center;margin:24px 0;">
                <a href="{order_details_url}" style="display:inline-block;background:linear-gradient(135deg,#2563eb 0%,#1d4ed8 100%);color:#ffffff;text-decoration:none;padding:14px 32px;border-radius:8px;font-weight:600;font-size:15px;">View Order Details</a>
              </div>

              <p style="margin:24px 0 0;color:#566380;font-size:13px;line-height:1.6;">
                Need help? Contact our support team anytime. Enjoy your lab environment!
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background:#0f172a;padding:24px 36px;border-radius:0 0 12px 12px;text-align:center;">
              <p style="margin:0;color:#94a3b8;font-size:12px;">&copy; {timezone.now().year} CloudMyLab. All rights reserved.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""

    text_content = f"""Your Lab is Ready - CloudMyLab

Hi {full_name}!

Great news! Your lab environment is now ready and active.

ORDER REFERENCE: {order_ref}
Lab Name: {product_name}
Lab Start: {start_time}
Lab End: {end_time}

ACCESS INFORMATION:
- Lab URL: {lab_info['lab_url']}
- Username: {lab_info['username']}
- Password: {lab_info['password']}
{f"- VDI URL: {lab_info['vdi_url']}\n- VDI Username: {lab_info['vdi_username']}\n- VDI Password: {lab_info['vdi_password']}" if lab_info.get('vdi_url') else ""}

Access your lab: {lab_info['lab_url']}

Need help? Contact our support team anytime.

© {timezone.now().year} CloudMyLab. All rights reserved.
"""

    msg = EmailMultiAlternatives(
        subject=f"[CloudMyLab] Your Lab is Ready - {order_ref}",
        body=text_content,
        from_email=None,
        to=[recipient],
    )
    msg.attach_alternative(html_content, "text/html")
    msg.send(fail_silently=True)
    return 1


def get_expiring_orders(*, customer, within_hours: int):
    window_end = timezone.now() + timedelta(hours=within_hours)
    return (
        Order.objects.filter(customer=customer, state__in=[OrderState.ACTIVE, OrderState.EXTENDED])
        .annotate(expiry_time=Max("items__end_time"))
        .filter(
            expiry_time__isnull=False, expiry_time__lte=window_end, expiry_time__gte=timezone.now()
        )
        .order_by("expiry_time")
    )


def send_expiry_warning_emails(*, within_hours: int) -> int:
    """Send expiry warning emails for orders expiring within the given hours window."""
    from django.conf import settings
    from django.core.mail import EmailMultiAlternatives

    from apps.accounts.email_templates import get_lab_expiry_email_html

    window_end = timezone.now() + timedelta(hours=within_hours)
    window_start = window_end - timedelta(hours=1)

    expiring_orders = (
        Order.objects.filter(state__in=[OrderState.ACTIVE, OrderState.EXTENDED])
        .annotate(expiry_time=Max("items__end_time"))
        .filter(
            expiry_time__isnull=False, expiry_time__lte=window_end, expiry_time__gt=window_start
        )
        .select_related("customer")
        .prefetch_related("items__product")
        .order_by("expiry_time")
    )

    featured_products = None
    try:
        from apps.products.models import Product

        featured_products = list(
            Product.objects.filter(
                marketplace_status=Product.MarketplaceStatus.LIVE,
                is_active=True,
            ).order_by("-is_featured", "name")[:3]
        )
    except Exception:
        pass

    sent = 0
    for order in expiring_orders:
        recipient = order.customer.email
        if not recipient:
            continue

        try:
            items = list(order.items.select_related("product").all())
            if not items:
                continue

            expiry_date = order.expiry_time
            days_remaining = (expiry_date - timezone.now()).days

            html_body = get_lab_expiry_email_html(
                order=order,
                expiry_date=expiry_date,
                items=items,
                days_remaining=days_remaining,
                featured_products=featured_products,
            )

            text_body = """Hi,

Your lab will expire soon.

"""
            if days_remaining <= 0:
                text_body += "Your lab has expired and has been deprovisioned. All data has been deleted. To access labs again, please create a new order from the marketplace."
            elif days_remaining == 1:
                text_body += "URGENT: Your lab will expire in less than 24 hours! Please extend your lab today to keep your data and configuration."
            else:
                text_body += f"Your lab will expire in {days_remaining} day(s). Please extend before expiry to keep your lab data and configuration."

            text_body += """

Expiry Details:
"""
            for item in items:
                prod_name = getattr(item.product, "name", "Lab") if item.product else "Lab"
                text_body += f"- {prod_name}: {expiry_date.strftime('%d %b %Y, %H:%M UTC')}\n"

            text_body += f"""

Extend your lab: {getattr(settings, 'FRONTEND_URL', 'http://localhost:3000')}/orders/{order.id}
Browse more labs: {getattr(settings, 'FRONTEND_URL', 'http://localhost:3000')}/marketplace

Order ID: {order.id}
"""

            subject_prefix = "⚠️ " if days_remaining <= 1 else ""
            subject = f"[CloudMyLab] {subject_prefix}Lab Expiring Soon - Order {str(order.id)[:8]}"

            msg = EmailMultiAlternatives(
                subject=subject,
                body=text_body,
                from_email=None,
                to=[recipient],
            )
            msg.attach_alternative(html_body, "text/html")
            msg.send(fail_silently=True)
            sent += 1
        except Exception:
            pass

    return sent
