from __future__ import annotations

from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsCustomer
from apps.notifications.services import get_expiring_orders


class ExpiryNotificationsView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    def get(self, request, *args, **kwargs):
        within_hours = int(request.query_params.get("within_hours", 24))
        within_hours = max(1, min(within_hours, 168))

        orders = get_expiring_orders(customer=request.user, within_hours=within_hours)
        payload = [
            {
                "order_id": str(order.id),
                "state": order.state,
                "expiry_time": order.expiry_time.isoformat().replace("+00:00", "Z"),
            }
            for order in orders
        ]

        return Response({"within_hours": within_hours, "results": payload})
