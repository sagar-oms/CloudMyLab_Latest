#!/bin/bash

# CloudMyLab - Get Order Item ID from Order ID
# Usage: ./scripts/get_order_item_id.sh <order_id>
# Example: ./scripts/get_order_item_id.sh #CML-88FFD

if [ -z "$1" ]; then
    echo "Usage: $0 <order_id>"
    echo "Example: $0 #CML-88FFD"
    exit 1
fi

ORDER_ID="$1"

# The Python script is mapped into the backend container at /app/scripts/get_order_item_id.py
docker compose exec backend python scripts/get_order_item_id.py "$ORDER_ID"
