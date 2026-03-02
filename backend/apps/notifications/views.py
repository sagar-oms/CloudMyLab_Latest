from __future__ import annotations

from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsCustomer
from apps.notifications.services import get_expiring_orders

ExpiryNotificationsResponseSerializer = inline_serializer(
    name="ExpiryNotificationsResponse",
    fields={
        "within_hours": serializers.IntegerField(),
        "results": serializers.ListField(
            child=inline_serializer(
                name="ExpiryNotificationItem",
                fields={
                    "order_id": serializers.UUIDField(),
                    "state": serializers.CharField(),
                    "expiry_time": serializers.DateTimeField(),
                },
            )
        ),
    },
)


class ExpiryNotificationsView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Notifications"],
        summary="Get Expiry Notifications",
        description="List ACTIVE/EXTENDED customer orders expiring within specified hour window.",
        parameters=[
            OpenApiParameter(name="within_hours", required=False, type=int, location=OpenApiParameter.QUERY),
        ],
        responses={200: ExpiryNotificationsResponseSerializer},
    )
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
