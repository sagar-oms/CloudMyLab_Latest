from __future__ import annotations

from rest_framework import serializers

from apps.orders.models import Order, OrderItem, OrderStateHistory
from apps.qa.services import get_qa_progress


class OrderItemCreateSerializer(serializers.Serializer):
    product_id = serializers.UUIDField()
    start_time = serializers.DateTimeField()
    duration_days = serializers.IntegerField(min_value=1)


class OrderCreateSerializer(serializers.Serializer):
    items = serializers.ListSerializer(child=OrderItemCreateSerializer(), allow_empty=False)


class OrderExtendSerializer(serializers.Serializer):
    extension_days = serializers.IntegerField(min_value=1, max_value=30)
    success_url = serializers.URLField()
    cancel_url = serializers.URLField()


class OrderStateHistorySerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderStateHistory
        fields = ["from_state", "to_state", "triggered_by", "notes", "created_at"]


class OrderItemSerializer(serializers.ModelSerializer):
    product_id = serializers.UUIDField(source="product.id", read_only=True)

    class Meta:
        model = OrderItem
        fields = [
            "id",
            "product_id",
            "start_time",
            "end_time",
            "duration_days",
            "provision_trigger_time",
            "unit_price_usd",
            "state",
        ]


class OrderListSerializer(serializers.ModelSerializer):
    class Meta:
        model = Order
        fields = ["id", "state", "total_amount_usd", "created_at", "updated_at"]


class OrderDetailSerializer(serializers.ModelSerializer):
    items = OrderItemSerializer(many=True, read_only=True)
    state_history = OrderStateHistorySerializer(many=True, read_only=True)
    qa_summary = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = [
            "id",
            "state",
            "total_amount_usd",
            "created_at",
            "updated_at",
            "items",
            "state_history",
            "qa_summary",
        ]

    @staticmethod
    def get_qa_summary(obj):
        return get_qa_progress(obj)
