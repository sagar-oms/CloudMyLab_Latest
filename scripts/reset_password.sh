#!/bin/bash

# CloudMyLab - Reset User Password by Email
# Usage: ./scripts/reset_password.sh <email>

if [ -z "$1" ]; then
    echo "Usage: $0 <email>"
    exit 1
fi

docker compose exec backend python scripts/reset_password.py "$1"
