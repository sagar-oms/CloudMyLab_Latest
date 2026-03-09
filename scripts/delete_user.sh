#!/bin/bash

# CloudMyLab - Delete User by Email
# Usage: ./scripts/delete_user.sh <email>

if [ -z "$1" ]; then
    echo "Usage: $0 <email>"
    exit 1
fi

docker compose exec backend python scripts/delete_user.py "$1"
