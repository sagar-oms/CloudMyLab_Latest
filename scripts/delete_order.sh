#!/bin/bash

# CloudMyLab - Delete Order by ID
# Usage: ./scripts/delete_order.sh <order_id>

if [ -z "$1" ]; then
    echo "Usage: $0 <order_id>"
    echo "Example: $0 #CML-D470F"
    exit 1
fi

docker compose exec backend python scripts/delete_order.py "$1"
