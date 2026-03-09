#!/bin/bash

# CloudMyLab - Set Order Status to PROVISIONING_SCHEDULED
# Usage: ./scripts/set_order_scheduled.sh <order_id>
# Example: ./scripts/set_order_scheduled.sh #CML-88FFD

if [ -z "$1" ]; then
    echo "Usage: $0 <order_id>"
    echo "Example: $0 #CML-88FFD"
    exit 1
fi

ORDER_ID="$1"

# The Python script is mapped into the backend container at /app/scripts/set_order_scheduled.py
docker compose exec backend python scripts/set_order_scheduled.py "$ORDER_ID"
