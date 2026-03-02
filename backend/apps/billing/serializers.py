from __future__ import annotations

from rest_framework import serializers


class CheckoutSessionSerializer(serializers.Serializer):
    order_id = serializers.UUIDField()
    success_url = serializers.URLField()
    cancel_url = serializers.URLField()


class ApplyCouponSerializer(serializers.Serializer):
    order_id = serializers.UUIDField()
    coupon_code = serializers.CharField(max_length=100)
