from __future__ import annotations

from decimal import Decimal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.core.exceptions import ValidationError
from django.core.validators import URLValidator
from rest_framework import serializers

from apps.products.models import Product, ProductRevision, QAChecklistTemplate


class ProductSerializer(serializers.ModelSerializer):
    thumbnail_image = serializers.SerializerMethodField()

    def get_thumbnail_image(self, obj: Product) -> str:
        if not obj.thumbnail_image:
            return ""

        request = self.context.get("request")
        try:
            url = obj.thumbnail_image.url
        except Exception:
            return ""

        if request is None:
            return url
        return request.build_absolute_uri(url)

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
            "marketplace_status",
            "is_featured",
            "display_category",
            "display_label",
            "skill_level",
            "about",
            "technical_specs",
            "learning_outcomes",
            "thumbnail_url",
            "thumbnail_image",
            "thumbnail_focus_x",
            "thumbnail_focus_y",
            "has_unpublished_changes",
            "draft_updated_at",
            "awx_provision_template_id",
            "awx_destroy_template_id",
            "resource_metadata",
        ]


class ProductRevisionSerializer(serializers.ModelSerializer):
    actor_email = serializers.SerializerMethodField()

    @staticmethod
    def get_actor_email(obj: ProductRevision) -> str:
        if obj.actor is None:
            return ""
        return getattr(obj.actor, "email", "") or ""

    class Meta:
        model = ProductRevision
        fields = ["id", "product", "action", "note", "actor_email", "created_at"]
        read_only_fields = fields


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


class AdminProductUpdateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=200, required=False)
    description = serializers.CharField(required=False, allow_blank=True)
    product_type = serializers.CharField(max_length=100, required=False)
    lab_name = serializers.CharField(max_length=200, required=False)
    per_day_cost_usd = serializers.DecimalField(max_digits=10, decimal_places=2, required=False)
    default_duration_days = serializers.IntegerField(min_value=1, required=False)
    max_duration_days = serializers.IntegerField(min_value=1, required=False)
    is_active = serializers.BooleanField(required=False)
    marketplace_status = serializers.ChoiceField(choices=Product.MarketplaceStatus.choices, required=False)
    is_featured = serializers.BooleanField(required=False)
    display_category = serializers.CharField(max_length=100, required=False, allow_blank=True)
    display_label = serializers.CharField(max_length=100, required=False, allow_blank=True)
    skill_level = serializers.CharField(max_length=40, required=False, allow_blank=True)
    about = serializers.CharField(required=False, allow_blank=True)
    technical_specs = serializers.ListField(child=serializers.CharField(), required=False)
    learning_outcomes = serializers.ListField(child=serializers.CharField(), required=False)
    thumbnail_url = serializers.CharField(required=False, allow_blank=True)
    thumbnail_focus_x = serializers.IntegerField(min_value=0, max_value=100, required=False)
    thumbnail_focus_y = serializers.IntegerField(min_value=0, max_value=100, required=False)
    awx_provision_template_id = serializers.IntegerField(min_value=1, required=False)
    awx_destroy_template_id = serializers.IntegerField(min_value=1, required=False)
    resource_metadata = serializers.DictField(required=False)

    @staticmethod
    def _clean_list(values: list[str]) -> list[str]:
        cleaned: list[str] = []
        for item in values:
            value = item.strip()
            if value:
                cleaned.append(value)
        return cleaned

    def validate_technical_specs(self, value: list[str]) -> list[str]:
        return self._clean_list(value)

    def validate_learning_outcomes(self, value: list[str]) -> list[str]:
        return self._clean_list(value)

    def validate_thumbnail_url(self, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            return ""
        if normalized.startswith("/"):
            return normalized

        validator = URLValidator(schemes=["http", "https"])
        try:
            validator(normalized)
        except ValidationError as exc:
            raise serializers.ValidationError("thumbnail_url must be an absolute http(s) URL or a /media path") from exc
        return normalized

    def validate(self, attrs):
        default_duration = attrs.get("default_duration_days")
        max_duration = attrs.get("max_duration_days")

        if default_duration is not None and max_duration is not None and default_duration > max_duration:
            raise serializers.ValidationError("default_duration_days must be less than or equal to max_duration_days")

        price = attrs.get("per_day_cost_usd")
        if price is not None and price <= Decimal("0"):
            raise serializers.ValidationError("per_day_cost_usd must be greater than 0")

        return attrs


class AdminProductImageUploadSerializer(serializers.Serializer):
    image = serializers.ImageField()
    focus_x = serializers.IntegerField(min_value=0, max_value=100, required=False, default=50)
    focus_y = serializers.IntegerField(min_value=0, max_value=100, required=False, default=50)


class AdminProductImageGenerateSerializer(serializers.Serializer):
    style_hint = serializers.CharField(required=False, allow_blank=True, default="")


class AdminProductRollbackSerializer(serializers.Serializer):
    revision_id = serializers.UUIDField()
