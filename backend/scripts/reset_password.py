#!/usr/bin/env python
"""
CloudMyLab - Reset User Password
Usage: python scripts/reset_password.py <email>
"""

import os
import sys
import random
import string
import django

sys.path.insert(0, "/app")
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.development")
django.setup()

from django.contrib.auth import get_user_model  # noqa: E402

User = get_user_model()


def generate_password(length=10):
    """Generate a simple readable password: letters + digits, no ambiguous chars."""
    chars = string.ascii_letters.replace("l", "").replace("O", "").replace("I", "") + string.digits
    return "".join(random.choices(chars, k=length))


def reset_password(email):
    try:
        user = User.objects.get(email=email)
    except User.DoesNotExist:
        print(f"Error: No user found with email '{email}'")
        sys.exit(1)

    new_password = generate_password()
    user.set_password(new_password)
    user.save()

    print(f"Password reset successful.")
    print(f"  Email   : {user.email}")
    print(f"  Name    : {user.first_name} {user.last_name}")
    print(f"  Password: {new_password}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print(f"Usage: python {sys.argv[0]} <email>")
        sys.exit(1)

    reset_password(sys.argv[1])
