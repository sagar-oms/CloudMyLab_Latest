from __future__ import annotations

from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from rest_framework import serializers

from apps.products.models import Product, QAChecklistTemplate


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
    timezone = serializers.CharField(required=False, default="UTC")

    @staticmethod
    def validate_timezone(value: str) -> str:
        try:
            ZoneInfo(value)
        except ZoneInfoNotFoundError as exc:
            raise serializers.ValidationError("Invalid IANA timezone name") from exc
        return value


class QAChecklistTemplateSerializer(serializers.ModelSerializer):
    class Meta:
        model = QAChecklistTemplate
        fields = [
            "id",
            "product",
            "checklist_key",
            "label",
            "description",
            "is_required",
            "order",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "product", "created_at", "updated_at"]


class QAChecklistTemplateCreateSerializer(serializers.Serializer):
    checklist_key = serializers.CharField(max_length=100)
    label = serializers.CharField(max_length=255)
    description = serializers.CharField(required=False, allow_blank=True, default="")
    is_required = serializers.BooleanField(required=False, default=True)
    order = serializers.IntegerField(required=False, min_value=0, default=0)


class QAChecklistTemplateUpdateSerializer(serializers.Serializer):
    label = serializers.CharField(max_length=255, required=False)
    description = serializers.CharField(required=False, allow_blank=True)
    is_required = serializers.BooleanField(required=False)
    order = serializers.IntegerField(required=False, min_value=0)
