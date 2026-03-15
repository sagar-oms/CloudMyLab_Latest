"""Email template utilities for account verification and notifications."""

from urllib.parse import quote

from django.conf import settings


def get_payment_confirmation_email_html(order, invoice, items) -> str:
    """Generate HTML invoice email after successful payment."""
    frontend_url = getattr(settings, "FRONTEND_URL", "http://localhost:3000")
    dashboard_url = f"{frontend_url}/orders/{order.id}"

    customer = order.customer
    full_name = f"{customer.first_name} {customer.last_name}".strip() or customer.email
    order_id_short = str(order.id).upper()[:8]
    invoice_number = invoice.invoice_number if invoice else f"INV-{order_id_short}"

    rows_html = ""
    for item in items:
        product_name = getattr(item.product, "name", "Lab") if item.product else "Lab"
        start = item.start_time.strftime("%d %b %Y, %H:%M UTC") if item.start_time else "—"
        end = item.end_time.strftime("%d %b %Y, %H:%M UTC") if item.end_time else "—"
        duration = getattr(item.product, "default_duration_days", "—") if item.product else "—"
        rows_html += f"""
        <tr>
          <td style="padding:10px 8px;border-bottom:1px solid #e8ecf4;">{product_name}</td>
          <td style="padding:10px 8px;border-bottom:1px solid #e8ecf4;text-align:center;">{duration} day(s)</td>
          <td style="padding:10px 8px;border-bottom:1px solid #e8ecf4;">{start}</td>
          <td style="padding:10px 8px;border-bottom:1px solid #e8ecf4;">{end}</td>
          <td style="padding:10px 8px;border-bottom:1px solid #e8ecf4;text-align:right;font-weight:600;">${order.total_amount_usd:.2f}</td>
        </tr>"""

    paid_at = order.updated_at.strftime("%d %b %Y, %H:%M UTC") if order.updated_at else "—"

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Payment Confirmation - CloudMyLab</title>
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
              <p style="margin:6px 0 0;color:#93b8ff;font-size:14px;">Payment Confirmed</p>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="background:#ffffff;padding:32px 36px;">
              <p style="margin:0 0 8px;color:#1e2d50;font-size:22px;font-weight:700;">Thank you, {full_name}!</p>
              <p style="margin:0 0 24px;color:#566380;font-size:15px;">Your payment has been received and your lab is being provisioned. Here's your receipt.</p>

              <!-- Invoice Meta -->
              <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:28px;">
                <tr>
                  <td style="width:50%;vertical-align:top;">
                    <p style="margin:0;font-size:11px;font-weight:700;color:#8a9ab8;text-transform:uppercase;letter-spacing:0.08em;">Invoice Number</p>
                    <p style="margin:4px 0 0;font-size:15px;font-weight:600;color:#1e2d50;">{invoice_number}</p>
                  </td>
                  <td style="width:50%;vertical-align:top;text-align:right;">
                    <p style="margin:0;font-size:11px;font-weight:700;color:#8a9ab8;text-transform:uppercase;letter-spacing:0.08em;">Payment Date</p>
                    <p style="margin:4px 0 0;font-size:15px;font-weight:600;color:#1e2d50;">{paid_at}</p>
                  </td>
                </tr>
                <tr>
                  <td style="padding-top:16px;vertical-align:top;">
                    <p style="margin:0;font-size:11px;font-weight:700;color:#8a9ab8;text-transform:uppercase;letter-spacing:0.08em;">Order ID</p>
                    <p style="margin:4px 0 0;font-size:13px;color:#1e2d50;font-family:monospace;">{order.id}</p>
                  </td>
                  <td style="padding-top:16px;vertical-align:top;text-align:right;">
                    <p style="margin:0;font-size:11px;font-weight:700;color:#8a9ab8;text-transform:uppercase;letter-spacing:0.08em;">Billed To</p>
                    <p style="margin:4px 0 0;font-size:13px;color:#1e2d50;">{full_name}</p>
                    <p style="margin:2px 0 0;font-size:13px;color:#566380;">{customer.email}</p>
                  </td>
                </tr>
              </table>

              <!-- Line Items Table -->
              <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e8ecf4;border-radius:8px;overflow:hidden;margin-bottom:24px;font-size:13px;">
                <thead>
                  <tr style="background:#f5f8ff;">
                    <th style="padding:10px 8px;text-align:left;font-size:11px;font-weight:700;color:#8a9ab8;text-transform:uppercase;letter-spacing:0.07em;">Lab</th>
                    <th style="padding:10px 8px;text-align:center;font-size:11px;font-weight:700;color:#8a9ab8;text-transform:uppercase;letter-spacing:0.07em;">Duration</th>
                    <th style="padding:10px 8px;text-align:left;font-size:11px;font-weight:700;color:#8a9ab8;text-transform:uppercase;letter-spacing:0.07em;">Start</th>
                    <th style="padding:10px 8px;text-align:left;font-size:11px;font-weight:700;color:#8a9ab8;text-transform:uppercase;letter-spacing:0.07em;">End</th>
                    <th style="padding:10px 8px;text-align:right;font-size:11px;font-weight:700;color:#8a9ab8;text-transform:uppercase;letter-spacing:0.07em;">Amount</th>
                  </tr>
                </thead>
                <tbody style="color:#1e2d50;">
                  {rows_html}
                </tbody>
              </table>

              <!-- Totals -->
              <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:28px;">
                <tr>
                  <td style="padding:4px 0;color:#566380;font-size:14px;">Subtotal</td>
                  <td style="padding:4px 0;text-align:right;color:#1e2d50;font-size:14px;">${order.total_amount_usd:.2f}</td>
                </tr>
                <tr>
                  <td style="padding:4px 0;color:#566380;font-size:14px;">Service Fee</td>
                  <td style="padding:4px 0;text-align:right;color:#22c55e;font-size:14px;font-weight:600;">FREE</td>
                </tr>
                <tr>
                  <td style="padding:4px 0;color:#566380;font-size:14px;">Tax</td>
                  <td style="padding:4px 0;text-align:right;color:#1e2d50;font-size:14px;">$0.00</td>
                </tr>
                <tr>
                  <td colspan="2" style="padding-top:10px;border-top:2px solid #e8ecf4;"></td>
                </tr>
                <tr>
                  <td style="padding:8px 0 0;color:#1e2d50;font-size:17px;font-weight:700;">Total Paid</td>
                  <td style="padding:8px 0 0;text-align:right;color:#1a3a8f;font-size:22px;font-weight:800;">${order.total_amount_usd:.2f} USD</td>
                </tr>
              </table>

              <!-- Payment method note -->
              <div style="background:#f5f8ff;border-left:4px solid #2f76ff;padding:12px 16px;border-radius:0 6px 6px 0;margin-bottom:28px;">
                <p style="margin:0;font-size:13px;color:#566380;">Payment processed securely via <strong style="color:#1e2d50;">Stripe</strong>. Your lab will be active shortly.</p>
              </div>

              <!-- CTA -->
              <div style="text-align:center;margin-bottom:8px;">
                <a href="{dashboard_url}" style="display:inline-block;background:linear-gradient(135deg,#1a3a8f 0%,#2f76ff 100%);color:#ffffff;padding:14px 36px;text-decoration:none;border-radius:8px;font-size:15px;font-weight:700;">View Your Order</a>
              </div>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background:#f5f8ff;padding:20px 36px;border-radius:0 0 12px 12px;text-align:center;border-top:1px solid #e8ecf4;">
              <p style="margin:0;font-size:12px;color:#8a9ab8;">CloudMyLab &nbsp;·&nbsp; <a href="https://cloudmylab.com" style="color:#2f76ff;text-decoration:none;">cloudmylab.com</a></p>
              <p style="margin:6px 0 0;font-size:11px;color:#aab5c8;">This is an automated receipt. Please do not reply to this email.</p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
"""


def get_payment_confirmation_email_text(order, items) -> str:
    """Generate plain text invoice email after successful payment."""
    customer = order.customer
    full_name = f"{customer.first_name} {customer.last_name}".strip() or customer.email
    order_id_short = str(order.id).upper()[:8]
    paid_at = order.updated_at.strftime("%d %b %Y, %H:%M UTC") if order.updated_at else "—"

    lines = [
        "CloudMyLab - Payment Confirmation",
        "=" * 40,
        f"Thank you, {full_name}!",
        "",
        f"Invoice Number : INV-{order_id_short}",
        f"Order ID       : {order.id}",
        f"Payment Date   : {paid_at}",
        f"Billed To      : {full_name} <{customer.email}>",
        "",
        "ITEMS",
        "-" * 40,
    ]
    for item in items:
        product_name = getattr(item.product, "name", "Lab") if item.product else "Lab"
        start = item.start_time.strftime("%d %b %Y, %H:%M UTC") if item.start_time else "—"
        end = item.end_time.strftime("%d %b %Y, %H:%M UTC") if item.end_time else "—"
        lines.append(f"  {product_name}")
        lines.append(f"    Start: {start}  |  End: {end}")
    lines += [
        "-" * 40,
        f"Total Paid: ${order.total_amount_usd:.2f} USD",
        "",
        "Your lab is being provisioned and will be active shortly.",
        "",
        f"View your order: {getattr(settings, 'FRONTEND_URL', 'http://localhost:3000')}/orders/{order.id}",
        "",
        "CloudMyLab Team",
        "https://cloudmylab.com",
    ]
    return "\n".join(lines)


def get_password_reset_email_body(token: str, user_email: str) -> str:
    """Generate plain text body for password reset email."""
    frontend_url = getattr(settings, "FRONTEND_URL", "http://localhost:3000")
    reset_url = f"{frontend_url}/auth/reset-password?email={quote(user_email)}&token={token}"

    return f"""Password Reset Request - CloudMyLab

We received a request to reset the password for your account ({user_email}).

Click the link below to set a new password:

{reset_url}

This link expires in 1 hour.

If you did not request a password reset, please ignore this email. Your password will not change.

Best regards,
CloudMyLab Team
"""


def get_password_reset_email_html(token: str, user_email: str) -> str:
    """Generate HTML body for password reset email."""
    frontend_url = getattr(settings, "FRONTEND_URL", "http://localhost:3000")
    reset_url = f"{frontend_url}/auth/reset-password?email={quote(user_email)}&token={token}"

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <style>
        body {{
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
            line-height: 1.6;
            color: #333;
            margin: 0;
            padding: 0;
        }}
        .container {{
            max-width: 600px;
            margin: 0 auto;
            padding: 20px;
            background-color: #f9f9f9;
        }}
        .header {{
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: white;
            padding: 30px;
            text-align: center;
            border-radius: 8px 8px 0 0;
        }}
        .header h1 {{ margin: 0; font-size: 28px; }}
        .content {{
            background: white;
            padding: 30px;
            border-radius: 0 0 8px 8px;
            box-shadow: 0 2px 4px rgba(0,0,0,0.1);
        }}
        .button {{
            display: inline-block;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: white;
            padding: 12px 30px;
            text-decoration: none;
            border-radius: 4px;
            margin: 20px 0;
            font-weight: bold;
        }}
        .warning {{
            color: #d9534f;
            font-size: 14px;
            margin-top: 15px;
        }}
        .footer {{
            text-align: center;
            color: #666;
            font-size: 12px;
            margin-top: 20px;
            padding-top: 20px;
            border-top: 1px solid #eee;
        }}
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>CloudMyLab</h1>
            <p>Password Reset</p>
        </div>
        <div class="content">
            <h2>Reset Your Password</h2>
            <p>We received a request to reset the password for your account (<strong>{user_email}</strong>).</p>
            <p>Click the button below to choose a new password:</p>

            <a href="{reset_url}" class="button" style="display:inline-block;background:linear-gradient(135deg,#667eea 0%,#764ba2 100%);color:#ffffff!important;padding:12px 30px;text-decoration:none;border-radius:4px;margin:20px 0;font-weight:bold;">Reset Password</a>

            <div class="warning">
                ⏱️ This link expires in 1 hour. After that, you'll need to request a new reset email.
            </div>

            <p>If you did not request a password reset, please ignore this email. Your password will not change.</p>

            <div class="footer">
                <p>CloudMyLab Team<br>
                <a href="https://cloudmylab.com" style="color: #667eea; text-decoration: none;">cloudmylab.com</a></p>
                <p>This is an automated message, please do not reply to this email.</p>
            </div>
        </div>
    </div>
</body>
</html>
"""


def get_verification_email_body(token: str, user_email: str) -> str:
    """Generate plain text body for verification email."""
    frontend_url = getattr(settings, "FRONTEND_URL", "http://localhost:3000")
    verify_url = f"{frontend_url}/auth/verify-email?email={user_email}&token={token}"

    return f"""Welcome to CloudMyLab!

Please verify your email address to complete your account setup.

Click the link below or copy and paste the token into the verification form:

Verification Link: {verify_url}

Verification Token: {token}

This token expires in 24 hours.

If you did not create this account, please ignore this email.

Best regards,
CloudMyLab Team
"""


def get_verification_email_html(token: str, user_email: str) -> str:
    """Generate HTML body for verification email."""
    frontend_url = getattr(settings, "FRONTEND_URL", "http://localhost:3000")
    verify_url = f"{frontend_url}/auth/verify-email?email={user_email}&token={token}"

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <style>
        body {{
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
            line-height: 1.6;
            color: #333;
            margin: 0;
            padding: 0;
        }}
        .container {{
            max-width: 600px;
            margin: 0 auto;
            padding: 20px;
            background-color: #f9f9f9;
        }}
        .header {{
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: white;
            padding: 30px;
            text-align: center;
            border-radius: 8px 8px 0 0;
        }}
        .header h1 {{
            margin: 0;
            font-size: 28px;
        }}
        .content {{
            background: white;
            padding: 30px;
            border-radius: 0 0 8px 8px;
            box-shadow: 0 2px 4px rgba(0,0,0,0.1);
        }}
        .button {{
            display: inline-block;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: white;
            padding: 12px 30px;
            text-decoration: none;
            border-radius: 4px;
            margin: 20px 0;
            font-weight: bold;
        }}
        .button:hover {{
            opacity: 0.9;
        }}
        .token-box {{
            background-color: #f5f5f5;
            border-left: 4px solid #667eea;
            padding: 15px;
            margin: 20px 0;
            font-family: 'Courier New', monospace;
            word-break: break-all;
        }}
        .footer {{
            text-align: center;
            color: #666;
            font-size: 12px;
            margin-top: 20px;
            padding-top: 20px;
            border-top: 1px solid #eee;
        }}
        .warning {{
            color: #d9534f;
            font-size: 14px;
            margin-top: 15px;
        }}
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>CloudMyLab</h1>
            <p>Email Verification</p>
        </div>
        <div class="content">
            <h2>Welcome to CloudMyLab!</h2>
            <p>Thank you for creating your account. To complete your setup and start browsing our lab catalog, please verify your email address.</p>

            <a href="{verify_url}" class="button" style="display:inline-block;background:linear-gradient(135deg,#667eea 0%,#764ba2 100%);color:#ffffff!important;padding:12px 30px;text-decoration:none;border-radius:4px;margin:20px 0;font-weight:bold;">Verify Email Address</a>

            <p>Or copy and paste this verification token into the verification form:</p>
            <div class="token-box">{token}</div>

            <div class="warning">
                ⏱️ This verification link expires in 24 hours. After that, you'll need to request a new verification email.
            </div>

            <p>If you did not create this CloudMyLab account, please ignore this email or contact our support team.</p>

            <div class="footer">
                <p>CloudMyLab Team<br>
                <a href="https://cloudmylab.com" style="color: #667eea; text-decoration: none;">cloudmylab.com</a></p>
                <p>This is an automated message, please do not reply to this email.</p>
            </div>
        </div>
    </div>
</body>
</html>
"""


def get_lab_expiry_email_html(
    order, expiry_date, items, days_remaining: int, featured_products=None
) -> str:
    """Generate HTML email for lab expiry warning with upsell options."""
    from django.conf import settings

    frontend_url = getattr(settings, "FRONTEND_URL", "http://localhost:3000")
    extend_url = f"{frontend_url}/orders/{order.id}"
    marketplace_url = f"{frontend_url}/marketplace"

    customer = order.customer
    full_name = f"{customer.first_name} {customer.last_name}".strip() or customer.email

    expiry_formatted = expiry_date.strftime("%d %b %Y, %H:%M UTC") if expiry_date else "—"

    rows_html = ""
    for item in items:
        product_name = getattr(item.product, "name", "Lab") if item.product else "Lab"
        rows_html += f"""
        <tr>
          <td style="padding:12px 8px;border-bottom:1px solid #e8ecf4;color:#1e2d50;font-weight:500;">{product_name}</td>
          <td style="padding:12px 8px;border-bottom:1px solid #e8ecf4;text-align:center;color:#566380;">{expiry_formatted}</td>
        </tr>"""

    warning_message = ""
    if days_remaining <= 0:
        warning_message = """
        <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:8px;padding:16px;margin-bottom:24px;">
            <p style="margin:0;color:#991b1b;font-weight:600;font-size:14px;">⚠️ Your lab has expired!</p>
            <p style="margin:8px 0 0;color:#7f1d1d;font-size:13px;">The lab has been deprovisioned and all data has been deleted. To access labs again, please create a new order from the marketplace.</p>
        </div>"""
    elif days_remaining == 1:
        warning_message = """
        <div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:8px;padding:16px;margin-bottom:24px;">
            <p style="margin:0;color:#9a3412;font-weight:600;font-size:14px;">⏰ Last chance to extend!</p>
            <p style="margin:8px 0 0;color:#c2410c;font-size:13px;">Your lab will expire in less than 24 hours. <strong>Renew today to keep your lab data and configuration.</strong></p>
        </div>"""
    else:
        warning_message = f"""
        <div style="background:#fefce8;border:1px solid #fef08a;border-radius:8px;padding:16px;margin-bottom:24px;">
            <p style="margin:0;color:#854d0e;font-weight:600;font-size:14px;">⏳ Your lab is expiring soon</p>
            <p style="margin:8px 0 0;color:#a16207;font-size:13px;">Your lab will expire in <strong>{days_remaining} day(s)</strong>. Please renew before expiry to keep your lab data and configuration.</p>
        </div>"""

    featured_html = ""
    if featured_products:
        featured_html = """
        <tr>
            <td style="background:#f8fafc;padding:24px 36px;border-top:1px solid #e2e8f0;">
                <p style="margin:0 0 16px;font-size:14px;font-weight:700;color:#1e293b;text-transform:uppercase;letter-spacing:0.05em;">Featured Labs</p>
                <table width="100%" cellpadding="0" cellspacing="0">"""
        for product in featured_products[:3]:
            prod_name = getattr(product, "name", "Lab")
            prod_price = getattr(product, "per_day_cost_usd", "0")
            prod_url = f"{frontend_url}/marketplace"
            featured_html += f"""
            <tr>
                <td style="padding:8px 0;border-bottom:1px solid #e2e8f0;">
                    <a href="{prod_url}" style="color:#1e40af;font-weight:600;text-decoration:none;font-size:14px;">{prod_name}</a>
                    <p style="margin:2px 0 0;color:#64748b;font-size:12px;">From ${prod_price}/day</p>
                </td>
            </tr>"""
        featured_html += """
                </table>
            </td>
        </tr>"""

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Lab Expiring Soon - CloudMyLab</title>
</head>
<body style="margin:0;padding:0;background-color:#f0f4fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f0f4fb;padding:32px 0;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;">

          <!-- Header -->
          <tr>
            <td style="background:linear-gradient(135deg,#ea580c 0%,#c2410c 100%);padding:28px 36px;border-radius:12px 12px 0 0;text-align:center;">
              <h1 style="margin:0;color:#ffffff;font-size:24px;font-weight:700;letter-spacing:-0.5px;">CloudMyLab</h1>
              <p style="margin:6px 0 0;color:#fed7aa;font-size:14px;">Lab Expiring Soon</p>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="background:#ffffff;padding:32px 36px;">
              <p style="margin:0 0 8px;color:#1e2d50;font-size:20px;font-weight:700;">Hi {full_name},</p>

              {warning_message}

              <!-- Expiry Details -->
              <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:28px;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
                <tr style="background:#f8fafc;">
                  <th style="padding:12px 8px;text-align:left;font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.05em;border-bottom:1px solid #e2e8f0;">Lab Name</th>
                  <th style="padding:12px 8px;text-align:center;font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.05em;border-bottom:1px solid #e2e8f0;">Expires At</th>
                </tr>
                {rows_html}
              </table>

              <!-- CTAs -->
              <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:24px;">
                <tr>
                  <td align="center" style="padding-bottom:12px;">
                    <a href="{extend_url}" style="display:inline-block;background:linear-gradient(135deg,#ea580c 0%,#c2410c 100%);color:#ffffff;font-weight:600;font-size:15px;text-decoration:none;padding:14px 32px;border-radius:8px;">Extend Your Lab →</a>
                  </td>
                </tr>
                <tr>
                  <td align="center">
                    <a href="{marketplace_url}" style="display:inline-block;background:#f1f5f9;color:#475569;font-weight:600;font-size:14px;text-decoration:none;padding:12px 24px;border-radius:8px;">Browse More Labs</a>
                  </td>
                </tr>
              </table>

              <!-- Order ID -->
              <p style="margin:0;color:#94a3b8;font-size:12px;">Order ID: <span style="font-family:monospace;color:#64748b;">{order.id}</span></p>
            </td>
          </tr>

          {featured_html}

          <!-- Footer -->
          <tr>
            <td style="background:#1e293b;padding:24px 36px;border-radius:0 0 12px 12px;text-align:center;">
              <p style="margin:0;color:#94a3b8;font-size:12px;">Need help? Contact our support team</p>
              <p style="margin:8px 0 0;">
                <a href="{frontend_url}/support" style="color:#60a5fa;text-decoration:none;font-size:12px;">Get Support</a>
                <span style="color:#475569;margin:0 8px;">|</span>
                <a href="{frontend_url}" style="color:#60a5fa;text-decoration:none;font-size:12px;">cloudmylab.com</a>
              </p>
              <p style="margin:16px 0 0;color:#475569;font-size:11px;">This is an automated message, please do not reply to this email.</p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""


def get_admin_password_reset_email_html(user_email: str, full_name: str, new_password: str) -> str:
    """Branded HTML email sent when an admin sets a new password for a customer."""
    frontend_url = getattr(settings, "FRONTEND_URL", "http://localhost:3000")
    login_url = f"{frontend_url}/auth/login"
    display_name = full_name or user_email

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Your Password Has Been Reset - CloudMyLab</title>
</head>
<body style="margin:0;padding:0;background-color:#f0f4fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f0f4fb;padding:32px 0;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;">

          <!-- Header -->
          <tr>
            <td style="background:linear-gradient(135deg,#1a3a8f 0%,#0e2260 100%);padding:32px 36px;border-radius:12px 12px 0 0;text-align:center;">
              <table width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="center">
                    <div style="display:inline-flex;align-items:center;justify-content:center;width:48px;height:48px;border-radius:12px;background:rgba(255,255,255,0.15);margin-bottom:12px;">
                      <span style="font-size:24px;">🔑</span>
                    </div>
                    <h1 style="margin:0;font-size:26px;font-weight:700;color:#ffffff;letter-spacing:-0.5px;">CloudMyLab</h1>
                    <p style="margin:6px 0 0;font-size:13px;color:rgba(255,255,255,0.7);letter-spacing:0.08em;text-transform:uppercase;font-weight:600;">Password Reset by Administrator</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="background:#ffffff;padding:36px 36px 28px;border-left:1px solid #e2e8f4;border-right:1px solid #e2e8f4;">
              <p style="margin:0 0 16px;font-size:16px;color:#1e293b;">Hi <strong>{display_name}</strong>,</p>
              <p style="margin:0 0 20px;font-size:15px;color:#475569;line-height:1.6;">
                An administrator has reset your password on CloudMyLab. Your new temporary password is shown below.
                Please log in and change it immediately.
              </p>

              <!-- Password box -->
              <table width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0;">
                <tr>
                  <td style="background:#f0f4fb;border:1px dashed #94a3b8;border-radius:8px;padding:20px;text-align:center;">
                    <p style="margin:0 0 6px;font-size:12px;color:#64748b;text-transform:uppercase;letter-spacing:0.1em;font-weight:600;">Your Temporary Password</p>
                    <p style="margin:0;font-size:22px;font-weight:700;color:#1a3a8f;font-family:monospace;letter-spacing:0.05em;">{new_password}</p>
                  </td>
                </tr>
              </table>

              <p style="margin:0 0 24px;font-size:14px;color:#ef4444;font-weight:500;">
                ⚠️ This password was generated for you. Please change it immediately after logging in.
              </p>

              <!-- CTA -->
              <table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 28px;">
                <tr>
                  <td align="center">
                    <a href="{login_url}"
                       style="display:inline-block;background:linear-gradient(135deg,#1a3a8f 0%,#0e2260 100%);color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:14px 36px;border-radius:8px;letter-spacing:0.02em;">
                      Log In to CloudMyLab
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin:0;font-size:13px;color:#94a3b8;line-height:1.6;">
                If you did not expect this change or believe this was done in error, please contact our support team immediately at
                <a href="mailto:support@cloudmylab.com" style="color:#1a3a8f;text-decoration:none;">support@cloudmylab.com</a>.
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background:#f8fafd;padding:20px 36px;border-radius:0 0 12px 12px;border:1px solid #e2e8f4;border-top:none;text-align:center;">
              <p style="margin:0;font-size:12px;color:#94a3b8;">
                &copy; CloudMyLab · Virtual Lab Platform<br>
                <a href="{frontend_url}" style="color:#1a3a8f;text-decoration:none;">cloudmylab.com</a>
                &nbsp;·&nbsp;
                <a href="mailto:support@cloudmylab.com" style="color:#1a3a8f;text-decoration:none;">support@cloudmylab.com</a>
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""


def get_admin_password_reset_email_body(user_email: str, full_name: str, new_password: str) -> str:
    """Plain-text version of admin password reset email."""
    frontend_url = getattr(settings, "FRONTEND_URL", "http://localhost:3000")
    display_name = full_name or user_email
    return f"""Hi {display_name},

An administrator has reset your CloudMyLab password.

Your temporary password is: {new_password}

Please log in at {frontend_url}/auth/login and change your password immediately.

If you did not expect this change, contact support@cloudmylab.com right away.

CloudMyLab Team
"""
