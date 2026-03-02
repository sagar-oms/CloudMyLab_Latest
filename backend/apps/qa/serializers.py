from __future__ import annotations

from rest_framework import serializers

from apps.accounts.models import User
from apps.audit.models import AuditLog
from apps.awx.models import AWXJob
from apps.orders.models import Order, OrderStateHistory
from apps.orders.serializers import OrderItemSerializer
from apps.qa.models import QAChecklistItem
from apps.qa.services import get_qa_progress


class QACompleteItemSerializer(serializers.Serializer):
    checklist_key = serializers.CharField(max_length=100)
    notes = serializers.CharField(allow_blank=True, required=False, default="")


class QAFailItemSerializer(serializers.Serializer):
    checklist_key = serializers.CharField(max_length=100)
    failure_reason = serializers.CharField()


class QAResolveItemSerializer(serializers.Serializer):
    checklist_key = serializers.CharField(max_length=100)
    notes = serializers.CharField(allow_blank=True, required=False, default="")


class CancelOrderSerializer(serializers.Serializer):
    reason = serializers.CharField()


class RetryProvisioningSerializer(serializers.Serializer):
    notes = serializers.CharField(required=False, allow_blank=True, default="")


class DevTriggerSerializer(serializers.Serializer):
    order_id = serializers.UUIDField(required=False)


class DevMockAWXCallbackSerializer(serializers.Serializer):
    order_item_id = serializers.UUIDField()
    job_type = serializers.ChoiceField(choices=["provision", "destroy"])
    status = serializers.ChoiceField(choices=["success", "failure"])


class QAChecklistItemSerializer(serializers.ModelSerializer):
    checked_by = serializers.UUIDField(source="checked_by_id", read_only=True)

    class Meta:
        model = QAChecklistItem
        fields = [
            "checklist_key",
            "label",
            "description",
            "is_required",
            "display_order",
            "status",
            "checked_by",
            "checked_at",
            "notes",
            "failure_reason",
        ]


class CustomerSnapshotSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    email = serializers.EmailField()
    first_name = serializers.CharField()
    last_name = serializers.CharField()


class CustomerDetailSerializer(serializers.ModelSerializer):
    orders_count = serializers.IntegerField(read_only=True)
    active_orders = serializers.IntegerField(read_only=True)
    failed_orders = serializers.IntegerField(read_only=True)

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "first_name",
            "last_name",
            "role",
            "created_at",
            "orders_count",
            "active_orders",
            "failed_orders",
        ]


class OrderStateHistorySerializer(serializers.ModelSerializer):
    actor = serializers.UUIDField(source="actor_id", read_only=True)

    class Meta:
        model = OrderStateHistory
        fields = ["from_state", "to_state", "triggered_by", "actor", "notes", "created_at"]


class AWXJobSummarySerializer(serializers.ModelSerializer):
    order_item_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = AWXJob
        fields = [
            "id",
            "order_item_id",
            "awx_job_id",
            "job_type",
            "status",
            "launched_at",
            "completed_at",
            "failure_step",
            "error_message",
        ]


class AuditEntrySerializer(serializers.ModelSerializer):
    actor = serializers.UUIDField(source="actor_id", read_only=True)

    class Meta:
        model = AuditLog
        fields = [
            "id",
            "event_type",
            "triggered_by",
            "before_state",
            "after_state",
            "actor",
            "metadata",
            "created_at",
        ]


class AdminQueueOrderSerializer(serializers.ModelSerializer):
    customer = serializers.SerializerMethodField()
    qa_progress = serializers.SerializerMethodField()
    can_deliver = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = ["id", "state", "customer", "created_at", "updated_at", "qa_progress", "can_deliver"]

    @staticmethod
    def get_customer(obj):
        return {
            "id": obj.customer.id,
            "email": obj.customer.email,
            "first_name": obj.customer.first_name,
            "last_name": obj.customer.last_name,
        }

    @staticmethod
    def get_qa_progress(obj):
        return get_qa_progress(obj)

    @staticmethod
    def get_can_deliver(obj):
        return obj.state == "READY_FOR_DELIVERY"


class AdminOrderDetailSerializer(serializers.ModelSerializer):
    customer = serializers.SerializerMethodField()
    items = OrderItemSerializer(many=True, read_only=True)
    state_history = OrderStateHistorySerializer(many=True, read_only=True)
    qa_items = QAChecklistItemSerializer(many=True, read_only=True)
    qa_progress = serializers.SerializerMethodField()
    can_deliver = serializers.SerializerMethodField()
    awx_jobs = serializers.SerializerMethodField()
    audit_entries = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = [
            "id",
            "state",
            "total_amount_usd",
            "created_at",
            "updated_at",
            "customer",
            "items",
            "state_history",
            "qa_items",
            "qa_progress",
            "can_deliver",
            "awx_jobs",
            "audit_entries",
        ]

    @staticmethod
    def get_customer(obj):
        return {
            "id": obj.customer.id,
            "email": obj.customer.email,
            "first_name": obj.customer.first_name,
            "last_name": obj.customer.last_name,
        }

    @staticmethod
    def get_qa_progress(obj):
        return get_qa_progress(obj)

    @staticmethod
    def get_can_deliver(obj):
        return obj.state == "READY_FOR_DELIVERY"

    @staticmethod
    def get_awx_jobs(obj):
        jobs = AWXJob.objects.filter(order_item__order=obj).order_by("-launched_at")
        return AWXJobSummarySerializer(jobs, many=True).data

    @staticmethod
    def get_audit_entries(obj):
        entries = obj.audit_logs.order_by("-created_at")[:20]
        return AuditEntrySerializer(entries, many=True).data
