#!/bin/bash

# CloudMyLab - Trigger Lab Destruction
# Usage: ./scripts/trigger_destruction.sh <order_id>
# Example: ./scripts/trigger_destruction.sh #CML-88FFD

if [ -z "$1" ]; then
    echo "Usage: $0 <order_id>"
    echo "Example: $0 #CML-88FFD"
    exit 1
fi

ORDER_ID="$1"

# The Python script is mapped into the backend container at /app/scripts/trigger_destruction.py
docker compose exec backend python scripts/trigger_destruction.py "$ORDER_ID"
