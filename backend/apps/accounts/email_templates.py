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
