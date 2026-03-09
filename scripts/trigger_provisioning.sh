#!/bin/bash

# CloudMyLab - Trigger Order Provisioning
# Usage: ./scripts/trigger_provisioning.sh <order_id>
# Example: ./scripts/trigger_provisioning.sh #CML-D470F

if [ -z "$1" ]; then
    echo "Usage: $0 <order_id>"
    echo "Example: $0 #CML-D470F"
    exit 1
fi

ORDER_ID="$1"

# The Python script is mapped into the backend container at /app/scripts/trigger_provisioning.py
docker compose exec backend python scripts/trigger_provisioning.py "$ORDER_ID"
