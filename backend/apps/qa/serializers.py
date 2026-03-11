from __future__ import annotations

from datetime import timedelta

from django.conf import settings
from rest_framework import serializers

from apps.accounts.models import User
from apps.audit.models import AuditLog
from apps.awx.models import AWXJob, AWXJobStatus, AWXJobType
from apps.orders.models import Order, OrderState, OrderStateHistory
from apps.orders.serializers import OrderItemSerializer
from apps.products.models import QAChecklistTemplate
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
    strategy = serializers.ChoiceField(
        choices=[("FULL_RETRY", "Full Retry"), ("FAILED_STEP", "Retry Failed Step")],
        required=False,
        default="FULL_RETRY",
    )


class DevTriggerSerializer(serializers.Serializer):
    order_id = serializers.UUIDField(required=False)


class DevMockAWXCallbackSerializer(serializers.Serializer):
    order_item_id = serializers.UUIDField()
    job_type = serializers.ChoiceField(choices=["provision", "destroy"])
    status = serializers.ChoiceField(choices=["success", "failure"])


class QAChecklistItemSerializer(serializers.ModelSerializer):
    checked_by = serializers.UUIDField(source="checked_by_id", read_only=True)
    checked_by_name = serializers.SerializerMethodField()

    @staticmethod
    def get_checked_by_name(obj):
        if obj.checked_by is None:
            return None
        full_name = f"{obj.checked_by.first_name} {obj.checked_by.last_name}".strip()
        return full_name or obj.checked_by.email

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
            "checked_by_name",
            "checked_at",
            "notes",
            "failure_reason",
        ]


class QATemplatePreviewSerializer(serializers.ModelSerializer):
    product_id = serializers.UUIDField(read_only=True)
    product_name = serializers.CharField(source="product.name", read_only=True)
    display_order = serializers.IntegerField(source="order", read_only=True)

    class Meta:
        model = QAChecklistTemplate
        fields = [
            "product_id",
            "product_name",
            "checklist_key",
            "label",
            "description",
            "is_required",
            "display_order",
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
    order_id = serializers.UUIDField(source="order.id", read_only=True, allow_null=True)
    actor_email = serializers.EmailField(source="actor.email", read_only=True, allow_null=True)

    class Meta:
        model = AuditLog
        fields = [
            "id",
            "event_type",
            "triggered_by",
            "before_state",
            "after_state",
            "actor",
            "actor_email",
            "order_id",
            "metadata",
            "created_at",
        ]


class AdminOrderLogEntrySerializer(serializers.Serializer):
    id = serializers.CharField()
    channel = serializers.ChoiceField(choices=["awx", "stripe", "api", "system"])
    level = serializers.ChoiceField(choices=["debug", "info", "success", "warning", "error"])
    source = serializers.CharField()
    title = serializers.CharField()
    message = serializers.CharField()
    timestamp = serializers.DateTimeField()
    context = serializers.JSONField(required=False, allow_null=True)


class AdminOrderLogsSerializer(serializers.Serializer):
    awx = AdminOrderLogEntrySerializer(many=True)
    stripe = AdminOrderLogEntrySerializer(many=True)
    api = AdminOrderLogEntrySerializer(many=True)
    system = AdminOrderLogEntrySerializer(many=True)
    unavailable_sources = serializers.ListField(child=serializers.CharField())


class AdminAWXRawLogSerializer(serializers.Serializer):
    job_id = serializers.UUIDField()
    awx_job_id = serializers.IntegerField()
    status = serializers.CharField()
    launched_at = serializers.DateTimeField()
    completed_at = serializers.DateTimeField(allow_null=True)
    log_path = serializers.CharField(allow_blank=True)
    source = serializers.ChoiceField(choices=["runner_file", "callback_error", "missing"])
    line_count = serializers.IntegerField()
    truncated = serializers.BooleanField()
    content = serializers.CharField(allow_blank=True)


class FailureRecoverySerializer(serializers.Serializer):
    can_retry = serializers.BooleanField()
    available_strategies = serializers.ListField(child=serializers.CharField())
    default_strategy = serializers.CharField()
    last_failure_step = serializers.CharField(allow_blank=True)
    last_error_message = serializers.CharField(allow_blank=True)
    recommended_action = serializers.CharField()
    scope_notice = serializers.CharField()
    destroy_attempts = serializers.IntegerField()
    destroy_max_attempts = serializers.IntegerField()
    destroy_retry_interval_minutes = serializers.IntegerField()
    next_destroy_retry_at = serializers.DateTimeField(allow_null=True)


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
    qa_items_initialized = serializers.SerializerMethodField()
    qa_template_preview = serializers.SerializerMethodField()
    qa_progress = serializers.SerializerMethodField()
    can_deliver = serializers.SerializerMethodField()
    failure_recovery = serializers.SerializerMethodField()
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
            "qa_items_initialized",
            "qa_template_preview",
            "qa_progress",
            "can_deliver",
            "failure_recovery",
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
    def get_qa_items_initialized(obj):
        return obj.qa_items.exists()

    @staticmethod
    def get_qa_template_preview(obj):
        if obj.qa_items.exists():
            return []
        product_ids = list(obj.items.values_list("product_id", flat=True).distinct())
        if not product_ids:
            return []
        templates = QAChecklistTemplate.objects.filter(product_id__in=product_ids).order_by("product_id", "order", "created_at")
        return QATemplatePreviewSerializer(templates, many=True).data

    @staticmethod
    def get_can_deliver(obj):
        return obj.state == "READY_FOR_DELIVERY"

    @staticmethod
    def _recommended_recovery_action(failure_step: str) -> str:
        normalized = (failure_step or "").strip().lower()
        if not normalized:
            return "Review AWX logs and infrastructure telemetry, then run a full retry."
        if normalized.startswith("eveng"):
            return "Check EVE-NG API/session health and lab import details before retry."
        if normalized.startswith("openstack"):
            return "Validate OpenStack credentials, quota, network, and VM image availability."
        if normalized.startswith("inuvika"):
            return "Validate Inuvika admin auth, tenant mapping, and app-group assignment endpoints."
        if normalized.startswith("awx"):
            return "Validate AWX template mapping, launch payload, and callback secret alignment."
        return "Inspect correlated order logs for this step and retry once dependencies are healthy."

    @classmethod
    def get_failure_recovery(cls, obj):
        item = obj.items.order_by("-updated_at").first()
        last_failure_step = ""
        last_error_message = ""
        if item is not None:
            last_failure_step = item.failure_step or ""
            last_error_message = item.provisioning_error or ""

        if not last_failure_step or not last_error_message:
            failed_job = (
                AWXJob.objects.filter(order_item__order=obj, status=AWXJobStatus.FAILURE)
                .order_by("-completed_at", "-launched_at")
                .first()
            )
            if failed_job is not None:
                if not last_failure_step:
                    last_failure_step = failed_job.failure_step or ""
                if not last_error_message:
                    last_error_message = failed_job.error_message or ""

        destroy_max_attempts = max(1, int(getattr(settings, "DESTROY_MAX_ATTEMPTS", 3)))
        destroy_retry_interval_minutes = max(1, int(getattr(settings, "DESTROY_RETRY_INTERVAL_MINUTES", 10)))
        latest_failed_destroy = (
            AWXJob.objects.filter(order_item__order=obj, job_type=AWXJobType.DESTROY, status=AWXJobStatus.FAILURE)
            .order_by("-completed_at", "-launched_at")
            .first()
        )
        destroy_attempts = AWXJob.objects.filter(
            order_item__order=obj,
            job_type=AWXJobType.DESTROY,
            status=AWXJobStatus.FAILURE,
        ).count()
        next_destroy_retry_at = None
        if latest_failed_destroy is not None:
            latest_failed_destroy_at = latest_failed_destroy.completed_at or latest_failed_destroy.launched_at
            if latest_failed_destroy_at is not None:
                next_destroy_retry_at = latest_failed_destroy_at + timedelta(minutes=destroy_retry_interval_minutes)
            if obj.state == OrderState.DESTROY_FAILED:
                last_failure_step = last_failure_step or latest_failed_destroy.failure_step or ""
                last_error_message = last_error_message or latest_failed_destroy.error_message or ""

        can_retry = obj.state == OrderState.FAILED
        available_strategies = ["FULL_RETRY", "FAILED_STEP"] if last_failure_step else ["FULL_RETRY"]
        default_strategy = "FAILED_STEP" if can_retry and last_failure_step else "FULL_RETRY"
        if obj.state == OrderState.DESTROY_FAILED:
            available_strategies = []
            recommended_action = (
                f"Destroy retries exhausted ({destroy_attempts}/{destroy_max_attempts}). "
                "Fix infrastructure/API issue, then trigger manual destroy retry from ops."
            )
            scope_notice = (
                f"Auto-destroy retries run every {destroy_retry_interval_minutes} minutes and stop at "
                f"{destroy_max_attempts} failures."
            )
        else:
            recommended_action = cls._recommended_recovery_action(last_failure_step)
            scope_notice = (
                "Retry Failed Step re-runs the full AWX workflow with failed-step context for operators."
                if last_failure_step
                else "Only full workflow retry is available because no failed step was captured."
            )
        return FailureRecoverySerializer(
            {
                "can_retry": can_retry,
                "available_strategies": available_strategies,
                "default_strategy": default_strategy,
                "last_failure_step": last_failure_step,
                "last_error_message": last_error_message,
                "recommended_action": recommended_action,
                "scope_notice": scope_notice,
                "destroy_attempts": destroy_attempts,
                "destroy_max_attempts": destroy_max_attempts,
                "destroy_retry_interval_minutes": destroy_retry_interval_minutes,
                "next_destroy_retry_at": next_destroy_retry_at,
            }
        ).data

    @staticmethod
    def get_awx_jobs(obj):
        jobs = AWXJob.objects.filter(order_item__order=obj).order_by("-launched_at")
        return AWXJobSummarySerializer(jobs, many=True).data

    @staticmethod
    def get_audit_entries(obj):
        entries = obj.audit_logs.order_by("-created_at")[:20]
        return AuditEntrySerializer(entries, many=True).data
