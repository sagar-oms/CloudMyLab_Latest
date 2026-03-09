from __future__ import annotations

from rest_framework import serializers

from apps.support.models import SupportTicket, SupportTicketMessage, SupportTicketPriority, SupportTicketStatus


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
            "created_at",
        ]


class SupportTicketListSerializer(serializers.ModelSerializer):
    customer_id = serializers.UUIDField(source="customer.id", read_only=True)
    customer_name = serializers.SerializerMethodField()
    assigned_to_id = serializers.UUIDField(source="assigned_to.id", read_only=True)
    assigned_to_name = serializers.SerializerMethodField()
    latest_message_preview = serializers.SerializerMethodField()
    message_count = serializers.IntegerField(read_only=True)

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
