from __future__ import annotations

from django.utils import timezone
from rest_framework import serializers

from apps.accounts.models import User, UserRole
from apps.support.models import (
    SupportCannedResponse,
    SupportEngineerProfile,
    SupportRosterAssignment,
    SupportRosterPresenceStatus,
    SupportShiftConfig,
    SupportShiftKey,
    SupportShiftStatus,
    SupportSwapRequest,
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


class SupportEngineerProfileSerializer(serializers.ModelSerializer):
    class Meta:
        model = SupportEngineerProfile
        fields = [
            "title",
            "location",
            "timezone",
            "hours_per_week",
            "can_manage_roster",
            "is_roster_active",
        ]


class SupportEngineerSerializer(serializers.ModelSerializer):
    profile = serializers.SerializerMethodField()

    def get_profile(self, obj):
        try:
            profile = obj.support_engineer_profile
        except SupportEngineerProfile.DoesNotExist:
            return None
        return SupportEngineerProfileSerializer(profile).data

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "first_name",
            "last_name",
            "role",
            "is_active",
            "profile",
        ]


class SupportEngineerCreateSerializer(serializers.Serializer):
    email = serializers.EmailField()
    first_name = serializers.CharField(max_length=100)
    last_name = serializers.CharField(max_length=100)
    role = serializers.ChoiceField(choices=[UserRole.L1_SUPPORT, UserRole.L2_SUPPORT, UserRole.ADMIN])
    title = serializers.CharField(max_length=120, required=False, default="Support Engineer")
    location = serializers.CharField(max_length=120, required=False, default="Remote")
    timezone = serializers.CharField(max_length=64, required=False, default="UTC")
    hours_per_week = serializers.IntegerField(min_value=1, max_value=168, required=False, default=40)
    can_manage_roster = serializers.BooleanField(required=False, default=False)
    is_roster_active = serializers.BooleanField(required=False, default=True)
    is_active = serializers.BooleanField(required=False, default=True)


class SupportEngineerUpdateSerializer(serializers.Serializer):
    first_name = serializers.CharField(max_length=100, required=False)
    last_name = serializers.CharField(max_length=100, required=False)
    role = serializers.ChoiceField(choices=[UserRole.L1_SUPPORT, UserRole.L2_SUPPORT, UserRole.ADMIN], required=False)
    title = serializers.CharField(max_length=120, required=False)
    location = serializers.CharField(max_length=120, required=False)
    timezone = serializers.CharField(max_length=64, required=False)
    hours_per_week = serializers.IntegerField(min_value=1, max_value=168, required=False)
    can_manage_roster = serializers.BooleanField(required=False)
    is_roster_active = serializers.BooleanField(required=False)
    is_active = serializers.BooleanField(required=False)


class SupportShiftConfigSerializer(serializers.ModelSerializer):
    class Meta:
        model = SupportShiftConfig
        fields = [
            "shift_key",
            "label",
            "start_time",
            "end_time",
            "sort_order",
            "is_active",
            "tone",
        ]


class SupportShiftConfigBulkUpdateSerializer(serializers.Serializer):
    shifts = SupportShiftConfigSerializer(many=True)


class SupportRosterGeneratePlanSerializer(serializers.Serializer):
    week_start = serializers.DateField(required=False)
    engineer_ids = serializers.ListField(child=serializers.UUIDField(), required=False, allow_empty=False)


class SupportRosterBootstrapSerializer(serializers.Serializer):
    engineers = serializers.ListField(child=serializers.CharField(max_length=120), min_length=1, max_length=30)


class SupportRosterBulkAssignmentEntrySerializer(serializers.Serializer):
    day_index = serializers.IntegerField(min_value=0, max_value=6)
    shift_key = serializers.ChoiceField(choices=SupportShiftKey.choices)
    engineer_id = serializers.UUIDField(required=False, allow_null=True)
    status = serializers.ChoiceField(choices=SupportShiftStatus.choices, required=False)
    notes = serializers.CharField(required=False, allow_blank=True)


class SupportRosterBulkAssignmentSerializer(serializers.Serializer):
    week_start = serializers.DateField()
    assignments = SupportRosterBulkAssignmentEntrySerializer(many=True, min_length=1, max_length=21)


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


class SupportRosterAssignmentSerializer(serializers.ModelSerializer):
    engineer_id = serializers.UUIDField(source="engineer.id", read_only=True, allow_null=True)
    engineer_name = serializers.SerializerMethodField()
    engineer_role = serializers.CharField(source="engineer.role", read_only=True, allow_null=True)
    engineer_hours_per_week = serializers.SerializerMethodField()
    is_online = serializers.SerializerMethodField()
    last_check_in_at = serializers.SerializerMethodField()
    last_check_out_at = serializers.SerializerMethodField()

    @staticmethod
    def get_engineer_name(obj):
        if obj.engineer is None:
            return None
        full_name = f"{obj.engineer.first_name} {obj.engineer.last_name}".strip()
        return full_name or obj.engineer.email

    @staticmethod
    def get_engineer_hours_per_week(obj):
        if obj.engineer is None:
            return None
        try:
            profile = obj.engineer.support_engineer_profile
        except SupportEngineerProfile.DoesNotExist:
            return 40 if obj.engineer.role != UserRole.ADMIN else 20
        return profile.hours_per_week

    @staticmethod
    def _presence(obj):
        try:
            return obj.presence_status
        except SupportRosterPresenceStatus.DoesNotExist:
            return None

    def get_is_online(self, obj):
        presence = self._presence(obj)
        return bool(presence and presence.is_online)

    def get_last_check_in_at(self, obj):
        presence = self._presence(obj)
        return presence.last_check_in_at if presence else None

    def get_last_check_out_at(self, obj):
        presence = self._presence(obj)
        return presence.last_check_out_at if presence else None

    class Meta:
        model = SupportRosterAssignment
        fields = [
            "id",
            "week_start",
            "day_index",
            "shift_key",
            "status",
            "notes",
            "engineer_id",
            "engineer_name",
            "engineer_role",
            "engineer_hours_per_week",
            "is_online",
            "last_check_in_at",
            "last_check_out_at",
        ]


class SupportRosterPresenceUpdateSerializer(serializers.Serializer):
    assignment_id = serializers.UUIDField()
    note = serializers.CharField(required=False, allow_blank=True, default="")


class SupportRosterPresenceStatusSerializer(serializers.ModelSerializer):
    assignment_id = serializers.UUIDField(source="assignment.id", read_only=True)
    week_start = serializers.DateField(source="assignment.week_start", read_only=True)
    day_index = serializers.IntegerField(source="assignment.day_index", read_only=True)
    shift_key = serializers.CharField(source="assignment.shift_key", read_only=True)
    engineer_id = serializers.UUIDField(source="engineer.id", read_only=True, allow_null=True)
    engineer_name = serializers.SerializerMethodField()

    @staticmethod
    def get_engineer_name(obj):
        if obj.engineer is None:
            return None
        full_name = f"{obj.engineer.first_name} {obj.engineer.last_name}".strip()
        return full_name or obj.engineer.email

    class Meta:
        model = SupportRosterPresenceStatus
        fields = [
            "id",
            "assignment_id",
            "week_start",
            "day_index",
            "shift_key",
            "engineer_id",
            "engineer_name",
            "is_online",
            "last_check_in_at",
            "last_check_out_at",
            "note",
            "updated_at",
        ]


class SupportSwapRequestSerializer(serializers.ModelSerializer):
    assignment_id = serializers.UUIDField(source="assignment.id", read_only=True)
    assignment_week_start = serializers.DateField(source="assignment.week_start", read_only=True)
    assignment_day_index = serializers.IntegerField(source="assignment.day_index", read_only=True)
    assignment_shift_key = serializers.CharField(source="assignment.shift_key", read_only=True)
    requested_by_id = serializers.UUIDField(source="requested_by.id", read_only=True)
    requested_by_name = serializers.SerializerMethodField()
    target_engineer_id = serializers.UUIDField(source="target_engineer.id", read_only=True, allow_null=True)
    target_engineer_name = serializers.SerializerMethodField()
    reviewed_by_id = serializers.UUIDField(source="reviewed_by.id", read_only=True, allow_null=True)
    reviewed_by_name = serializers.SerializerMethodField()

    @staticmethod
    def _name(user):
        if user is None:
            return None
        full_name = f"{user.first_name} {user.last_name}".strip()
        return full_name or user.email

    def get_requested_by_name(self, obj):
        return self._name(obj.requested_by)

    def get_target_engineer_name(self, obj):
        return self._name(obj.target_engineer)

    def get_reviewed_by_name(self, obj):
        return self._name(obj.reviewed_by)

    class Meta:
        model = SupportSwapRequest
        fields = [
            "id",
            "assignment_id",
            "assignment_week_start",
            "assignment_day_index",
            "assignment_shift_key",
            "requested_by_id",
            "requested_by_name",
            "target_engineer_id",
            "target_engineer_name",
            "target_day_index",
            "target_shift_key",
            "reason",
            "status",
            "reviewed_by_id",
            "reviewed_by_name",
            "reviewed_at",
            "review_notes",
            "created_at",
            "updated_at",
        ]


class SupportSwapRequestCreateSerializer(serializers.Serializer):
    assignment_id = serializers.UUIDField()
    target_engineer_id = serializers.UUIDField(required=False, allow_null=True)
    target_day_index = serializers.IntegerField(required=False, min_value=0, max_value=6)
    target_shift_key = serializers.ChoiceField(choices=SupportShiftKey.choices, required=False)
    reason = serializers.CharField()


class SupportSwapRequestUpdateSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=["REVIEW", "APPROVE", "DECLINE", "CANCEL"])
    review_notes = serializers.CharField(required=False, allow_blank=True, default="")


class SupportRosterAssignmentTransferSerializer(serializers.Serializer):
    assignment_id = serializers.UUIDField()
    to_engineer_id = serializers.UUIDField()
    set_pending = serializers.BooleanField(required=False, default=False)

    def validate(self, attrs):
        if attrs.get("set_pending"):
            attrs["status"] = SupportShiftStatus.PENDING
        return attrs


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
