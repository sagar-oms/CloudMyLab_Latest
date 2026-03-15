from __future__ import annotations

from django.utils import timezone
from rest_framework import serializers

from apps.accounts.models import User
from apps.support.models import (
    SupportCannedResponse,
    SupportTag,
    SupportTicket,
    SupportTicketMessage,
    SupportTicketPriority,
    SupportTicketStatus,
    SupportTicketSurvey,
)


class CustomLabAttachmentSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=255)
    size_bytes = serializers.IntegerField(min_value=1, required=False)
    mime_type = serializers.CharField(max_length=120, required=False, allow_blank=True)


class CustomLabRequestCreateSerializer(serializers.Serializer):
    lab_objective = serializers.CharField(max_length=255)
    estimated_node_count = serializers.IntegerField(min_value=1, max_value=500)
    specific_technologies = serializers.ListField(
        child=serializers.CharField(max_length=80),
        min_length=1,
        max_length=20,
    )
    team_size = serializers.IntegerField(required=False, min_value=1, max_value=1000)
    estimated_duration = serializers.CharField(max_length=120)
    additional_requirements = serializers.CharField(required=False, allow_blank=True, default="")
    attachment_files = CustomLabAttachmentSerializer(many=True, required=False, default=list)


class SupportTicketMessageSerializer(serializers.ModelSerializer):
    sender_id = serializers.UUIDField(read_only=True)
    sender_name = serializers.SerializerMethodField()

    @staticmethod
    def get_sender_name(obj):
        full_name = f"{obj.sender.first_name} {obj.sender.last_name}".strip()
        return full_name or obj.sender.email

    class Meta:
        model = SupportTicketMessage
        fields = [
            "id",
            "sender_id",
            "sender_name",
            "sender_role",
            "body",
            "is_internal",
            "created_at",
        ]


class SupportTicketListSerializer(serializers.ModelSerializer):
    customer_id = serializers.UUIDField(source="customer.id", read_only=True)
    customer_name = serializers.SerializerMethodField()
    assigned_to_id = serializers.UUIDField(source="assigned_to.id", read_only=True)
    assigned_to_name = serializers.SerializerMethodField()
    latest_message_preview = serializers.SerializerMethodField()
    message_count = serializers.IntegerField(read_only=True)
    tags = serializers.SlugRelatedField(many=True, read_only=True, slug_field='slug')
    sla_status = serializers.SerializerMethodField()

    @staticmethod
    def get_customer_name(obj):
        full_name = f"{obj.customer.first_name} {obj.customer.last_name}".strip()
        return full_name or obj.customer.email

    @staticmethod
    def get_assigned_to_name(obj):
        if obj.assigned_to is None:
            return None
        full_name = f"{obj.assigned_to.first_name} {obj.assigned_to.last_name}".strip()
        return full_name or obj.assigned_to.email

    @staticmethod
    def get_latest_message_preview(obj):
        latest = getattr(obj, "latest_message", None)
        if latest is None:
            latest = obj.messages.order_by("-created_at").first()
        if latest is None:
            return ""
        return latest.body[:160]

    def get_sla_status(self, obj):
        if obj.status in [SupportTicketStatus.RESOLVED, SupportTicketStatus.CLOSED]:
            return "resolved"
        if obj.is_sla_breached:
            return "breached"
        now = timezone.now()
        sla_hours = obj.first_response_sla or 8
        elapsed = (now - obj.created_at).total_seconds() / 3600
        if elapsed > sla_hours * 0.75:
            return "warning"
        return "ok"

    class Meta:
        model = SupportTicket
        fields = [
            "id",
            "customer_id",
            "customer_name",
            "order_id",
            "subject",
            "category",
            "priority",
            "status",
            "assigned_to_id",
            "assigned_to_name",
            "problem_description",
            "troubleshooting_done",
            "resolution_summary",
            "latest_message_preview",
            "message_count",
            "last_customer_message_at",
            "last_staff_message_at",
            "created_at",
            "updated_at",
            "first_response_at",
            "first_response_sla",
            "resolution_sla",
            "sla_breached",
            "is_sla_breached",
            "sla_status",
            "tags",
        ]


class SupportTicketDetailSerializer(SupportTicketListSerializer):
    messages = SupportTicketMessageSerializer(many=True, read_only=True)

    class Meta(SupportTicketListSerializer.Meta):
        fields = SupportTicketListSerializer.Meta.fields + ["messages"]


class SupportTicketCreateSerializer(serializers.Serializer):
    order_id = serializers.UUIDField(required=False, allow_null=True)
    subject = serializers.CharField(max_length=255)
    category = serializers.CharField(max_length=100, allow_blank=True, required=False, default="")
    priority = serializers.ChoiceField(choices=SupportTicketPriority.choices, required=False, default=SupportTicketPriority.MEDIUM)
    message = serializers.CharField()


class SupportTicketMessageCreateSerializer(serializers.Serializer):
    message = serializers.CharField()
    status = serializers.ChoiceField(choices=SupportTicketStatus.choices, required=False)
    problem_description = serializers.CharField(required=False, allow_blank=True)
    troubleshooting_done = serializers.CharField(required=False, allow_blank=True)
    resolution_summary = serializers.CharField(required=False, allow_blank=True)


class SupportTicketUpdateSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=SupportTicketStatus.choices, required=False)
    priority = serializers.ChoiceField(choices=SupportTicketPriority.choices, required=False)
    category = serializers.CharField(max_length=100, allow_blank=True, required=False)
    problem_description = serializers.CharField(required=False, allow_blank=True)
    troubleshooting_done = serializers.CharField(required=False, allow_blank=True)
    resolution_summary = serializers.CharField(required=False, allow_blank=True)
    assigned_to_self = serializers.BooleanField(required=False, default=False)
    assigned_to_id = serializers.UUIDField(required=False, allow_null=True)
    tags = serializers.SlugRelatedField(
        many=True,
        slug_field='slug',
        queryset=SupportTag.objects.all(),
        required=False
    )



class SupportTicketSurveySerializer(serializers.ModelSerializer):
    class Meta:
        model = SupportTicketSurvey
        fields = ['id', 'rating', 'comment', 'created_at', 'responded_at']
        read_only_fields = ['created_at', 'responded_at']


class SupportTagSerializer(serializers.ModelSerializer):
    class Meta:
        model = SupportTag
        fields = ['id', 'name', 'slug', 'color', 'description', 'created_at']
        read_only_fields = ['created_at']


class SupportCannedResponseSerializer(serializers.ModelSerializer):
    class Meta:
        model = SupportCannedResponse
        fields = [
            'id',
            'title',
            'slug',
            'category',
            'body',
            'available_variables',
            'is_active',
            'usage_count',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['created_at', 'updated_at', 'usage_count']


class SupportCannedResponseCreateSerializer(serializers.ModelSerializer):
    slug = serializers.SlugField(required=False, allow_blank=True)

    class Meta:
        model = SupportCannedResponse
        fields = [
            'title',
            'slug',
            'category',
            'body',
            'available_variables',
            'is_active',
        ]

    def validate_slug(self, value):
        if not value:
            title = ''
            if self.initial_data:
                title = self.initial_data.get('title', '')
            from django.utils.text import slugify
            value = slugify(title)
        return value.lower().replace('-', '_')

    def create(self, validated_data):
        if 'slug' not in validated_data or not validated_data.get('slug'):
            from django.utils.text import slugify
            validated_data['slug'] = slugify(validated_data.get('title', '')).lower().replace('-', '_')
        return super().create(validated_data)


class SupportCannedResponseUpdateSerializer(serializers.ModelSerializer):
    title = serializers.CharField(required=False)
    slug = serializers.SlugField(required=False, allow_blank=True)
    category = serializers.CharField(required=False)
    body = serializers.CharField(required=False)
    available_variables = serializers.JSONField(required=False)
    is_active = serializers.BooleanField(required=False)

    class Meta:
        model = SupportCannedResponse
        fields = [
            'title',
            'slug',
            'category',
            'body',
            'available_variables',
            'is_active',
        ]

    def validate_slug(self, value):
        if not value:
            title = self.initial_data.get('title', '') or (self.instance.title if self.instance else '')
            from django.utils.text import slugify
            value = slugify(title)
        return value.lower().replace('-', '_')
