from __future__ import annotations

from rest_framework import serializers

from apps.products.models import Product


class ProductSerializer(serializers.ModelSerializer):
    class Meta:
        model = Product
        fields = [
            "id",
            "name",
            "description",
            "product_type",
            "lab_name",
            "per_day_cost_usd",
            "default_duration_days",
            "max_duration_days",
            "awx_provision_template_id",
            "awx_destroy_template_id",
            "resource_metadata",
        ]


class ScheduleSlotsQuerySerializer(serializers.Serializer):
    start_date = serializers.DateField()
    duration_days = serializers.IntegerField(min_value=1)
