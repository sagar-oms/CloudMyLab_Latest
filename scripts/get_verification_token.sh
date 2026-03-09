#!/bin/bash

# CloudMyLab - Get User Verification Token
# Usage: ./scripts/get_verification_token.sh <user_email>

if [ -z "$1" ]; then
    echo "Usage: $0 <user_email>"
    exit 1
fi

EMAIL="$1"

docker compose exec backend python manage.py shell -c "
from django.contrib.auth import get_user_model
User = get_user_model()
try:
    user = User.objects.get(email='$EMAIL')
    if hasattr(user, 'email_verification_token'):
        print(f'Verification Token for {user.email}: {user.email_verification_token.token}')
    else:
        print('Error: No email_verification_token field attached to this user.')
except User.DoesNotExist:
    print('Error: User not found with email $EMAIL.')
"
