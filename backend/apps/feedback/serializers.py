from rest_framework import serializers

from apps.feedback.models import (
    ProductFeedback,
    ProductFeedbackCategory,
    ProductFeedbackStatus,
    SupportExperienceFeedback,
)


class ProductFeedbackCreateSerializer(serializers.Serializer):
    category = serializers.ChoiceField(choices=ProductFeedbackCategory.choices)
    title = serializers.CharField(max_length=255)
    description = serializers.CharField()
    product_area = serializers.CharField(
        max_length=100, required=False, allow_blank=True, default=""
    )


class ProductFeedbackListSerializer(serializers.ModelSerializer):
    user_name = serializers.SerializerMethodField()
    attachment_count = serializers.SerializerMethodField()

    class Meta:
        model = ProductFeedback
        fields = [
            "id",
            "user_name",
            "category",
            "title",
            "description",
            "product_area",
            "status",
            "admin_response",
            "attachment_count",
            "created_at",
            "updated_at",
        ]

    def get_user_name(self, obj):
        return f"{obj.user.first_name} {obj.user.last_name}".strip() or obj.user.email

    def get_attachment_count(self, obj):
        return obj.attachments.count()


class ProductFeedbackDetailSerializer(serializers.ModelSerializer):
    user_name = serializers.SerializerMethodField()
    attachments = serializers.SerializerMethodField()

    class Meta:
        model = ProductFeedback
        fields = [
            "id",
            "user_name",
            "category",
            "title",
            "description",
            "product_area",
            "status",
            "admin_response",
            "attachments",
            "created_at",
            "updated_at",
        ]

    def get_user_name(self, obj):
        return f"{obj.user.first_name} {obj.user.last_name}".strip() or obj.user.email

    def get_attachments(self, obj):
        return [
            {
                "id": str(a.id),
                "filename": a.filename,
                "url": a.file.url if a.file else "",
                "size": a.size,
                "content_type": a.content_type,
            }
            for a in obj.attachments.all()
        ]


class ProductFeedbackUpdateSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=ProductFeedbackStatus.choices, required=False)
    admin_response = serializers.CharField(required=False, allow_blank=True)


class SupportExperienceFeedbackCreateSerializer(serializers.Serializer):
    related_ticket_id = serializers.UUIDField(required=False, allow_null=True)
    rating = serializers.IntegerField(min_value=1, max_value=5)
    went_well = serializers.CharField(required=False, allow_blank=True, default="")
    could_improve = serializers.CharField(required=False, allow_blank=True, default="")
    additional_comments = serializers.CharField(required=False, allow_blank=True, default="")


class SupportExperienceFeedbackSerializer(serializers.ModelSerializer):
    user_name = serializers.SerializerMethodField()

    class Meta:
        model = SupportExperienceFeedback
        fields = [
            "id",
            "user_name",
            "related_ticket_id",
            "rating",
            "went_well",
            "could_improve",
            "additional_comments",
            "created_at",
        ]

    def get_user_name(self, obj):
        return f"{obj.user.first_name} {obj.user.last_name}".strip() or obj.user.email


class FeedbackAnalyticsSerializer(serializers.Serializer):
    total_product_feedback = serializers.IntegerField()
    total_support_feedback = serializers.IntegerField()
    avg_support_rating = serializers.FloatField()
    product_feedback_by_category = serializers.DictField()
    product_feedback_by_status = serializers.DictField()
    support_feedback_by_rating = serializers.DictField()
