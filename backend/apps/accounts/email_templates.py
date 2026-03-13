"""Email template utilities for account verification and notifications."""

from django.conf import settings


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

            <a href="{verify_url}" class="button">Verify Email Address</a>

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
