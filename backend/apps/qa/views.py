from __future__ import annotations

import base64
from datetime import datetime
from pathlib import Path
from uuid import UUID, uuid4

from django.conf import settings
from django.db.models import Count, Prefetch, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, OpenApiResponse, extend_schema
from rest_framework import serializers, status
from rest_framework.exceptions import ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.accounts.permissions import IsAdminOnly, IsStaffOrAdmin
from apps.audit.models import AuditLog
from apps.awx.models import AWXJob, AWXJobStatus, AWXJobType, AWXWebhookLog
from apps.awx.services import AWXService
from apps.awx.views import AWXWebhookView
from apps.billing.models import StripeWebhookLog
from apps.orders.access import build_docx_bytes, build_pdf_bytes, resolve_order_item_access
from apps.orders.models import Order, OrderItem, OrderState
from apps.orders.tasks import trigger_due_destroy_jobs, trigger_due_provisioning_jobs
from apps.qa.models import QAChecklistItem
from apps.qa.serializers import (
    AdminAWXRawLogSerializer,
    AdminOrderDetailSerializer,
    AdminOrderLogsSerializer,
    AdminQueueOrderSerializer,
    AuditEntrySerializer,
    AWXJobSummarySerializer,
    CancelOrderSerializer,
    CustomerDetailSerializer,
    DevMockAWXCallbackSerializer,
    DevTriggerSerializer,
    QAChecklistItemSerializer,
    QACompleteItemSerializer,
    QAFailItemSerializer,
    QAResolveItemSerializer,
    RetryProvisioningSerializer,
)
from apps.qa.services import (
    cancel_order,
    deliver_order,
    fail_item,
    get_qa_progress,
    pass_item,
    resolve_item,
    retry_provisioning,
)


class QueuePagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "per_page"
    max_page_size = 100


class AuditPagination(PageNumberPagination):
    page_size = 50
    page_size_query_param = "per_page"
    max_page_size = 200


class AdminOrderQueueView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Get Admin Order Queue",
        description="Get paginated order queue for support/admin users. Defaults to SUPPORT_QA state.",
        parameters=[
            OpenApiParameter(name="state", required=False, type=str, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="page", required=False, type=int, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="per_page", required=False, type=int, location=OpenApiParameter.QUERY),
        ],
        responses={200: AdminQueueOrderSerializer(many=True)},
    )
    def get(self, request, *args, **kwargs):
        requested_state = request.query_params.get("state", OrderState.SUPPORT_QA)

        queryset = Order.objects.select_related("customer").prefetch_related("qa_items").order_by("-created_at")
        if requested_state != "ALL":
            valid_states = {choice for choice, _label in OrderState.choices}
            if requested_state not in valid_states:
                raise ValidationError("Invalid state filter")
            queryset = queryset.filter(state=requested_state)

        paginator = QueuePagination()
        page = paginator.paginate_queryset(queryset, request, view=self)
        serializer = AdminQueueOrderSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)


class AdminQueueCountsView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Get Admin Queue Counts",
        description="Get counts of orders in each queue state for admin dashboard.",
        responses={200: OpenApiResponse(description="Queue counts")},
    )
    def get(self, request, *args, **kwargs):
        from django.db.models import Count
        
        # Get counts by state
        state_counts = (
            Order.objects.values("state")
            .annotate(count=Count("id"))
            .order_by("-count")
        )
        
        counts_by_state = {item["state"]: item["count"] for item in state_counts}
        
        # Get new orders (SUPPORT_QA created in last 30 minutes)
        from django.utils import timezone
        from datetime import timedelta
        thirty_minutes_ago = timezone.now() - timedelta(minutes=30)
        new_orders_count = Order.objects.filter(
            state=OrderState.SUPPORT_QA,
            created_at__gte=thirty_minutes_ago
        ).count()
        
        return Response({
            "by_state": counts_by_state,
            "support_qa_new": new_orders_count,
            "ready_for_delivery": counts_by_state.get(OrderState.READY_FOR_DELIVERY, 0),
            "total_active": counts_by_state.get(OrderState.ACTIVE, 0) + counts_by_state.get(OrderState.EXTENDED, 0),
        })


class AdminOrderDetailView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Get Admin Order Detail",
        description="Return complete admin detail for an order including QA items, AWX jobs and audit snapshot.",
        responses={200: AdminOrderDetailSerializer, 404: OpenApiResponse(description="Order not found")},
    )
    def get(self, request, order_id, *args, **kwargs):
        order = (
            Order.objects.select_related("customer")
            .prefetch_related(
                "items",
                "state_history",
                Prefetch("qa_items", queryset=QAChecklistItem.objects.select_related("checked_by").order_by("display_order")),
                "audit_logs",
            )
            .filter(id=order_id)
            .first()
        )
        if order is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        serializer = AdminOrderDetailSerializer(order)
        return Response(serializer.data, status=status.HTTP_200_OK)


class AdminOrderAccessGuideRegenerateView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Regenerate Order Access Guide (Admin)",
        description="Generate access guide payload for any order with markdown/docx/pdf output formats.",
        responses={200: OpenApiResponse(description="Access guide generated")},
    )
    def post(self, request, order_id, *args, **kwargs):
        order = get_object_or_404(Order.objects.prefetch_related("items__product"), id=order_id)
        items = list(order.items.all())
        if not items:
            return Response({"detail": "Order has no order items"}, status=status.HTTP_400_BAD_REQUEST)

        output_format = str(request.data.get("output_format", "markdown")).strip().lower()
        if output_format == "md":
            output_format = "markdown"
        if output_format not in {"markdown", "docx", "pdf"}:
            return Response({"detail": "output_format must be one of: markdown, docx, pdf"}, status=status.HTTP_400_BAD_REQUEST)

        generated_at = timezone.now()
        lines: list[str] = [
            "# CloudMyLab Access Guide",
            "",
            f"- Order ID: `{order.id}`",
            f"- Current State: `{order.state}`",
            f"- Generated By (Admin): `{request.user.email}`",
            f"- Generated At (UTC): `{generated_at.isoformat()}`",
            "",
            "## Session Items",
            "",
        ]

        for index, item in enumerate(items, start=1):
            lines.extend(
                [
                    f"### Item {index}: {item.product.name}",
                    f"- Product Type: `{item.product.product_type}`",
                    f"- Lab Name: `{item.product.lab_name}`",
                    f"- Start Time: `{item.start_time.isoformat()}`",
                    f"- Duration (days): `{item.duration_days}`",
                    f"- Item State: `{item.state}`",
                ]
            )

            access_url, credentials = resolve_order_item_access(item)
            lines.append(f"- Console URL: `{access_url or 'Pending provisioning'}`")
            if credentials:
                lines.append("- Credentials:")
                for key, value in credentials.items():
                    lines.append(f"  - {key}: `{value}`")
            else:
                lines.append("- Credentials: `Pending provisioning`")
            lines.append("")

        lines.extend(
            [
                "## Support",
                "",
                "If access is not available yet, check order state and provisioning logs.",
                "For urgent issues escalate through support operations queue with Order ID.",
                "",
            ]
        )

        content = "\n".join(lines)
        filename_base = f"access-guide-{str(order.id)[:8]}-{generated_at.strftime('%Y%m%d%H%M%S')}"
        if output_format == "markdown":
            return Response(
                {
                    "generated_at": generated_at.isoformat(),
                    "filename": f"{filename_base}.md",
                    "mime_type": "text/markdown",
                    "content": content,
                },
                status=status.HTTP_200_OK,
            )

        if output_format == "docx":
            binary = build_docx_bytes(lines)
            return Response(
                {
                    "generated_at": generated_at.isoformat(),
                    "filename": f"{filename_base}.docx",
                    "mime_type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    "content_base64": base64.b64encode(binary).decode("ascii"),
                },
                status=status.HTTP_200_OK,
            )

        binary = build_pdf_bytes(lines)
        return Response(
            {
                "generated_at": generated_at.isoformat(),
                "filename": f"{filename_base}.pdf",
                "mime_type": "application/pdf",
                "content_base64": base64.b64encode(binary).decode("ascii"),
            },
            status=status.HTTP_200_OK,
        )


class AdminQACompleteItemView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Mark QA Item Complete",
        description="Mark checklist item passed; may auto-transition order to READY_FOR_DELIVERY.",
        request=QACompleteItemSerializer,
        responses={200: OpenApiResponse(description="QA item completed"), 400: OpenApiResponse(description="Invalid transition or payload")},
    )
    def post(self, request, order_id, *args, **kwargs):
        order = get_object_or_404(Order, id=order_id)
        serializer = QACompleteItemSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        _qa_item, progress = pass_item(
            order=order,
            checklist_key=serializer.validated_data["checklist_key"],
            actor=request.user,
            notes=serializer.validated_data.get("notes", ""),
        )
        order.refresh_from_db()

        return Response(
            {
                "qa_progress": progress,
                "can_deliver": order.state == OrderState.READY_FOR_DELIVERY,
                "order_state": order.state,
            },
            status=status.HTTP_200_OK,
        )


class AdminQAFailItemView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Mark QA Item Failed",
        description="Mark checklist item failed and transition order to QA_FAILED.",
        request=QAFailItemSerializer,
        responses={200: OpenApiResponse(description="QA item failed"), 400: OpenApiResponse(description="Invalid transition or payload")},
    )
    def post(self, request, order_id, *args, **kwargs):
        order = get_object_or_404(Order, id=order_id)
        serializer = QAFailItemSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        qa_item = fail_item(
            order=order,
            checklist_key=serializer.validated_data["checklist_key"],
            actor=request.user,
            failure_reason=serializer.validated_data["failure_reason"],
        )
        order.refresh_from_db()

        return Response(
            {
                "qa_item": QAChecklistItemSerializer(qa_item).data,
                "order_state": order.state,
            },
            status=status.HTTP_200_OK,
        )


class AdminQAResolveItemView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Resolve Failed QA Item",
        description="Resolve a failed checklist item and transition order back to SUPPORT_QA.",
        request=QAResolveItemSerializer,
        responses={200: OpenApiResponse(description="QA item resolved"), 400: OpenApiResponse(description="Invalid transition or payload")},
    )
    def post(self, request, order_id, *args, **kwargs):
        order = get_object_or_404(Order, id=order_id)
        serializer = QAResolveItemSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        qa_item = resolve_item(
            order=order,
            checklist_key=serializer.validated_data["checklist_key"],
            actor=request.user,
            notes=serializer.validated_data.get("notes", ""),
        )
        order.refresh_from_db()

        return Response(
            {
                "qa_item": QAChecklistItemSerializer(qa_item).data,
                "order_state": order.state,
            },
            status=status.HTTP_200_OK,
        )


class AdminDeliverOrderView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Deliver Order",
        description="Deliver READY_FOR_DELIVERY order, transition to ACTIVE, and schedule customer notification.",
        request=None,
        responses={200: OpenApiResponse(description="Order delivered"), 400: OpenApiResponse(description="Invalid transition")},
    )
    def post(self, request, order_id, *args, **kwargs):
        order = get_object_or_404(Order, id=order_id)

        delivered_order = deliver_order(order=order, actor=request.user)
        delivered_order.refresh_from_db()

        return Response(
            {
                "order_state": delivered_order.state,
                "delivered_at": delivered_order.delivered_at,
                "qa_progress": get_qa_progress(delivered_order),
            },
            status=status.HTTP_200_OK,
        )


class AdminCancelOrderView(APIView):
    permission_classes = [IsAuthenticated, IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="Cancel Order",
        description="Cancel order from non-terminal state and attempt AWX cancel/destroy orchestration when needed.",
        request=CancelOrderSerializer,
        responses={200: OpenApiResponse(description="Order cancelled"), 400: OpenApiResponse(description="Invalid transition")},
    )
    def post(self, request, order_id, *args, **kwargs):
        order = get_object_or_404(Order, id=order_id)
        serializer = CancelOrderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        cancelled_order, destroy_jobs_launched = cancel_order(
            order=order,
            actor=request.user,
            reason=serializer.validated_data["reason"],
        )
        cancelled_order.refresh_from_db()

        return Response(
            {
                "order_state": cancelled_order.state,
                "cancellation_reason": cancelled_order.cancellation_reason,
                "destroy_jobs_launched": destroy_jobs_launched,
            },
            status=status.HTTP_200_OK,
        )


class AdminOrderAWXJobsView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Get Order AWX Jobs",
        description="List AWX jobs associated with order items.",
        responses={200: AWXJobSummarySerializer(many=True)},
    )
    def get(self, request, order_id, *args, **kwargs):
        get_object_or_404(Order, id=order_id)
        jobs = AWXJob.objects.filter(order_item__order_id=order_id).order_by("-launched_at")
        return Response(AWXJobSummarySerializer(jobs, many=True).data, status=status.HTTP_200_OK)


class AdminOrderAWXRawLogView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Get Raw AWX/Runner Log",
        description="Return raw ansible/runner output for a specific order job with tail-line truncation.",
        parameters=[
            OpenApiParameter(name="lines", required=False, type=int, location=OpenApiParameter.QUERY),
        ],
        responses={200: AdminAWXRawLogSerializer, 404: OpenApiResponse(description="Job not found")},
    )
    def get(self, request, order_id, job_id, *args, **kwargs):
        job = (
            AWXJob.objects.filter(order_item__order_id=order_id, id=job_id)
            .select_related("order_item__order")
            .first()
        )
        if job is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        requested_lines = request.query_params.get("lines")
        tail_lines = 2000
        if requested_lines is not None:
            try:
                tail_lines = int(requested_lines)
            except ValueError as exc:
                raise ValidationError("lines must be an integer") from exc
        tail_lines = max(50, min(50000, tail_lines))

        content, source, log_path, line_count, truncated = self._read_job_log(job=job, tail_lines=tail_lines)
        payload = {
            "job_id": job.id,
            "awx_job_id": job.awx_job_id,
            "status": job.status,
            "launched_at": job.launched_at,
            "completed_at": job.completed_at,
            "log_path": log_path,
            "source": source,
            "line_count": line_count,
            "truncated": truncated,
            "content": content,
        }
        return Response(AdminAWXRawLogSerializer(payload).data, status=status.HTTP_200_OK)

    @staticmethod
    def _read_job_log(*, job: AWXJob, tail_lines: int) -> tuple[str, str, str, int, bool]:
        callback_payload = job.callback_payload if isinstance(job.callback_payload, dict) else {}
        runner_meta = callback_payload.get("runner") if isinstance(callback_payload, dict) else {}
        runner_log_path = ""
        if isinstance(runner_meta, dict):
            runner_log_path = str(runner_meta.get("log_path", "")).strip()

        fallback_log_path = str((Path(settings.ANSIBLE_LOG_DIR) / f"{job.awx_job_id}.log").resolve())
        selected_path = runner_log_path or fallback_log_path
        safe_path = AdminOrderAWXRawLogView._safe_log_path(selected_path)
        if safe_path and safe_path.exists() and safe_path.is_file():
            content = safe_path.read_text(encoding="utf-8", errors="replace")
            lines = content.splitlines()
            line_count = len(lines)
            truncated = line_count > tail_lines
            if truncated:
                content = "\n".join(lines[-tail_lines:])
            return content, "runner_file", str(safe_path), line_count, truncated

        callback_error = str(job.error_message or "").strip()
        if callback_error:
            lines = callback_error.splitlines()
            line_count = len(lines)
            truncated = line_count > tail_lines
            if truncated:
                callback_error = "\n".join(lines[-tail_lines:])
            return callback_error, "callback_error", safe_path.as_posix() if safe_path else "", line_count, truncated

        return "", "missing", safe_path.as_posix() if safe_path else "", 0, False

    @staticmethod
    def _safe_log_path(value: str) -> Path | None:
        if not value:
            return None
        try:
            candidate = Path(value).resolve()
            root = Path(settings.ANSIBLE_LOG_DIR).resolve()
        except (RuntimeError, OSError, ValueError):
            return None
        if candidate == root or root in candidate.parents:
            return candidate
        return None


class AdminOrderLogsView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Get Order Inspection Logs",
        description="Return correlated AWX, Stripe, API and backend/system logs for a specific order.",
        responses={200: AdminOrderLogsSerializer},
    )
    def get(self, request, order_id, *args, **kwargs):
        order = get_object_or_404(Order, id=order_id)
        item_ids = list(order.items.values_list("id", flat=True))

        payload = {
            "awx": self._awx_logs(order=order, item_ids=item_ids),
            "stripe": self._stripe_logs(order=order),
            "api": self._api_logs(order=order),
            "system": self._system_logs(order=order, item_ids=item_ids),
            "unavailable_sources": [
                "container_runtime_stdout",
                "container_runtime_stderr",
            ],
        }
        serializer = AdminOrderLogsSerializer(payload)
        return Response(serializer.data, status=status.HTTP_200_OK)

    @staticmethod
    def _awx_logs(*, order: Order, item_ids: list) -> list[dict]:
        jobs = list(
            AWXJob.objects.filter(order_item__order=order)
            .select_related("order_item")
            .order_by("-launched_at")[:30]
        )
        if not jobs:
            return []

        webhook_map = {
            log.awx_job_id: log
            for log in AWXWebhookLog.objects.filter(order_item_id__in=item_ids, awx_job_id__in=[job.awx_job_id for job in jobs])
        }

        entries: list[dict] = []
        for job in jobs:
            entries.append(
                {
                    "id": f"awx-launch-{job.id}",
                    "channel": "awx",
                    "level": "info",
                    "source": "awx.launch",
                    "title": f"AWX Job #{job.awx_job_id} launched",
                    "message": f"{job.job_type} requested for order item {job.order_item_id}",
                    "timestamp": job.launched_at,
                    "context": job.launch_payload or None,
                }
            )

            if job.status == AWXJobStatus.SUCCESS:
                entries.append(
                    {
                        "id": f"awx-complete-{job.id}",
                        "channel": "awx",
                        "level": "success",
                        "source": "awx.callback",
                        "title": f"AWX Job #{job.awx_job_id} completed",
                        "message": "Provisioning callback reported SUCCESS.",
                        "timestamp": job.completed_at or job.updated_at,
                        "context": job.callback_payload or None,
                    }
                )
            elif job.status == AWXJobStatus.FAILURE:
                entries.append(
                    {
                        "id": f"awx-failure-{job.id}",
                        "channel": "awx",
                        "level": "error",
                        "source": "awx.callback",
                        "title": f"AWX Job #{job.awx_job_id} failed",
                        "message": job.error_message or "Provisioning callback reported FAILURE.",
                        "timestamp": job.completed_at or job.updated_at,
                        "context": {
                            "failure_step": job.failure_step,
                            "error_message": job.error_message,
                            "callback_payload": job.callback_payload or {},
                        },
                    }
                )
            elif job.status == AWXJobStatus.CANCELLED:
                entries.append(
                    {
                        "id": f"awx-cancelled-{job.id}",
                        "channel": "awx",
                        "level": "warning",
                        "source": "awx.cancel",
                        "title": f"AWX Job #{job.awx_job_id} cancelled",
                        "message": "Cancellation request acknowledged by controller.",
                        "timestamp": job.completed_at or job.updated_at,
                        "context": None,
                    }
                )

            webhook_log = webhook_map.get(job.awx_job_id)
            if webhook_log is not None:
                entries.append(
                    {
                        "id": f"awx-webhook-{job.id}",
                        "channel": "awx",
                        "level": "info",
                        "source": "awx.webhook",
                        "title": f"AWX webhook received for #{job.awx_job_id}",
                        "message": f"Webhook status={webhook_log.status}",
                        "timestamp": webhook_log.received_at,
                        "context": {"order_item_id": str(webhook_log.order_item_id), "status": webhook_log.status},
                    }
                )

        return sorted(entries, key=lambda x: x["timestamp"], reverse=True)[:120]

    @staticmethod
    def _stripe_logs(*, order: Order) -> list[dict]:
        extension_ids = {str(extension_id) for extension_id in order.extensions.values_list("id", flat=True)}
        payment_intent_ids = {pid for pid in [order.stripe_payment_intent_id] if pid}
        payment_intent_ids.update(
            {pid for pid in order.extensions.values_list("stripe_payment_intent_id", flat=True) if pid}
        )

        logs = StripeWebhookLog.objects.order_by("-processed_at")[:300]
        filtered = [
            log
            for log in logs
            if AdminOrderLogsView._stripe_event_matches_order(
                log=log,
                order_id=str(order.id),
                extension_ids=extension_ids,
                payment_intent_ids=payment_intent_ids,
            )
        ][:60]

        entries: list[dict] = []
        for log in filtered:
            data_object = ((log.payload or {}).get("data") or {}).get("object") or {}
            metadata = data_object.get("metadata", {}) if isinstance(data_object, dict) else {}
            event_type = log.event_type or "unknown"
            level = "info"
            if "failed" in event_type:
                level = "error"
            if "succeeded" in event_type or "completed" in event_type:
                level = "success"

            entries.append(
                {
                    "id": f"stripe-{log.stripe_event_id}",
                    "channel": "stripe",
                    "level": level,
                    "source": "stripe.webhook",
                    "title": f"Stripe event {event_type}",
                    "message": f"Event {log.stripe_event_id} processed.",
                    "timestamp": log.processed_at,
                    "context": {
                        "event_id": log.stripe_event_id,
                        "object_id": data_object.get("id") if isinstance(data_object, dict) else None,
                        "payment_intent": data_object.get("payment_intent") if isinstance(data_object, dict) else None,
                        "metadata": metadata if isinstance(metadata, dict) else {},
                    },
                }
            )

        return sorted(entries, key=lambda x: x["timestamp"], reverse=True)

    @staticmethod
    def _api_logs(*, order: Order) -> list[dict]:
        audit_entries = (
            AuditLog.objects.filter(order=order)
            .select_related("actor")
            .order_by("-created_at")[:120]
        )
        entries: list[dict] = []
        for entry in audit_entries:
            level = "info"
            if "failed" in entry.event_type or entry.after_state in {
                OrderState.FAILED,
                OrderState.QA_FAILED,
                OrderState.DESTROY_FAILED,
                OrderState.CANCELLED,
            }:
                level = "error"
            elif "passed" in entry.event_type or "delivered" in entry.event_type:
                level = "success"

            actor_label = "system"
            if entry.actor is not None:
                full_name = f"{entry.actor.first_name} {entry.actor.last_name}".strip()
                actor_label = full_name or entry.actor.email

            entries.append(
                {
                    "id": f"api-{entry.id}",
                    "channel": "api",
                    "level": level,
                    "source": f"api.{entry.triggered_by}",
                    "title": entry.event_type,
                    "message": f"Triggered by {actor_label}.",
                    "timestamp": entry.created_at,
                    "context": {
                        "before_state": entry.before_state,
                        "after_state": entry.after_state,
                        "metadata": entry.metadata or {},
                    },
                }
            )

        return entries

    @staticmethod
    def _system_logs(*, order: Order, item_ids: list) -> list[dict]:
        now = timezone.now()
        entries: list[dict] = [
            {
                "id": f"system-unavailable-{order.id}",
                "channel": "system",
                "level": "warning",
                "source": "backend.observability",
                "title": "Container runtime logs not persisted",
                "message": "Docker/container stdout/stderr streams are not stored in the database yet. Showing correlated backend events.",
                "timestamp": now,
                "context": {"unavailable_sources": ["container_runtime_stdout", "container_runtime_stderr"]},
            }
        ]

        for history in order.state_history.select_related("actor").order_by("-created_at")[:30]:
            level = "info"
            if history.to_state in {
                OrderState.FAILED,
                OrderState.QA_FAILED,
                OrderState.DESTROY_FAILED,
                OrderState.CANCELLED,
            }:
                level = "error"
            elif history.to_state in {OrderState.SUPPORT_QA, OrderState.READY_FOR_DELIVERY, OrderState.ACTIVE}:
                level = "success"

            entries.append(
                {
                    "id": f"system-history-{history.id}",
                    "channel": "system",
                    "level": level,
                    "source": f"state.{history.triggered_by}",
                    "title": f"{history.from_state or 'INIT'} -> {history.to_state}",
                    "message": history.notes or "State transition recorded.",
                    "timestamp": history.created_at,
                    "context": {
                        "triggered_by": history.triggered_by,
                        "actor_id": str(history.actor_id) if history.actor_id else None,
                    },
                }
            )

        for item in order.items.all():
            if item.provisioning_error or item.failure_step:
                entries.append(
                    {
                        "id": f"system-item-error-{item.id}",
                        "channel": "system",
                        "level": "error",
                        "source": "backend.order_item",
                        "title": f"Order item {item.id} error",
                        "message": item.provisioning_error or "Provisioning failure captured.",
                        "timestamp": item.updated_at,
                        "context": {"failure_step": item.failure_step, "state": item.state},
                    }
                )
            elif item.current_awx_job_id:
                entries.append(
                    {
                        "id": f"system-item-awx-{item.id}",
                        "channel": "system",
                        "level": "debug",
                        "source": "backend.order_item",
                        "title": f"Order item {item.id} attached to AWX job",
                        "message": f"Current AWX job id={item.current_awx_job_id}",
                        "timestamp": item.updated_at,
                        "context": {"state": item.state},
                    }
                )

        if item_ids and not AWXWebhookLog.objects.filter(order_item_id__in=item_ids).exists():
            entries.append(
                {
                    "id": f"system-webhook-missing-{order.id}",
                    "channel": "system",
                    "level": "warning",
                    "source": "backend.webhook",
                    "title": "No AWX webhook evidence yet",
                    "message": "No AWX webhook callbacks have been recorded for this order.",
                    "timestamp": now,
                    "context": None,
                }
            )

        return sorted(entries, key=lambda x: x["timestamp"], reverse=True)[:120]

    @staticmethod
    def _stripe_event_matches_order(
        *,
        log: StripeWebhookLog,
        order_id: str,
        extension_ids: set[str],
        payment_intent_ids: set[str],
    ) -> bool:
        payload = log.payload or {}
        data_object = ((payload.get("data") or {}).get("object") or {}) if isinstance(payload, dict) else {}
        metadata = data_object.get("metadata", {}) if isinstance(data_object, dict) else {}

        if isinstance(metadata, dict):
            if str(metadata.get("order_id", "")) == order_id:
                return True
            extension_id = metadata.get("extension_id")
            if extension_id and str(extension_id) in extension_ids:
                return True

        object_id = data_object.get("id") if isinstance(data_object, dict) else None
        payment_intent = data_object.get("payment_intent") if isinstance(data_object, dict) else None
        if object_id and object_id in payment_intent_ids:
            return True
        if payment_intent and payment_intent in payment_intent_ids:
            return True
        return False


class AdminOrderAuditView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Get Order Audit Log",
        description="Get paginated audit log entries for a specific order.",
        parameters=[
            OpenApiParameter(name="page", required=False, type=int, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="per_page", required=False, type=int, location=OpenApiParameter.QUERY),
        ],
        responses={200: AuditEntrySerializer(many=True)},
    )
    def get(self, request, order_id, *args, **kwargs):
        get_object_or_404(Order, id=order_id)
        logs = AuditLog.objects.filter(order_id=order_id).order_by("-created_at")
        paginator = AuditPagination()
        page = paginator.paginate_queryset(logs, request, view=self)
        serializer = AuditEntrySerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)


SUPPORT_QUEUE_STATES = {
    OrderState.SUPPORT_QA,
    OrderState.READY_FOR_DELIVERY,
    OrderState.QA_FAILED,
    OrderState.DESTROY_FAILED,
}


class AdminAuditLogView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Get Global Audit Log",
        description="Get paginated global audit log with optional filters.",
        parameters=[
            OpenApiParameter(name="event_type", required=False, type=str, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="triggered_by", required=False, type=str, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="scope", required=False, type=str, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="q", required=False, type=str, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="order_id", required=False, type=str, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="actor_id", required=False, type=str, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="from", required=False, type=str, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="to", required=False, type=str, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="page", required=False, type=int, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="per_page", required=False, type=int, location=OpenApiParameter.QUERY),
        ],
        responses={200: AuditEntrySerializer(many=True)},
    )
    def get(self, request, *args, **kwargs):
        logs = AuditLog.objects.select_related("actor", "order").order_by("-created_at")

        event_type = request.query_params.get("event_type")
        triggered_by = request.query_params.get("triggered_by")
        scope = (request.query_params.get("scope") or "global").strip().lower()
        query = (request.query_params.get("q") or "").strip()
        order_id = (request.query_params.get("order_id") or "").strip()
        actor_id = (request.query_params.get("actor_id") or "").strip()
        from_ts = request.query_params.get("from")
        to_ts = request.query_params.get("to")

        if scope not in {"global", "team"}:
            raise ValidationError("scope must be one of: global, team")
        if scope == "team":
            logs = logs.filter(Q(actor=request.user) | Q(order__state__in=SUPPORT_QUEUE_STATES))

        if event_type:
            logs = logs.filter(event_type=event_type)
        if triggered_by:
            logs = logs.filter(triggered_by=triggered_by)
        if order_id:
            parsed_order_id = _parse_uuid_or_400(order_id, field_name="order_id")
            logs = logs.filter(order_id=parsed_order_id)
        if actor_id:
            parsed_actor_id = _parse_uuid_or_400(actor_id, field_name="actor_id")
            logs = logs.filter(actor_id=parsed_actor_id)
        if query:
            query_filter = (
                Q(event_type__icontains=query)
                | Q(triggered_by__icontains=query)
                | Q(before_state__icontains=query)
                | Q(after_state__icontains=query)
                | Q(metadata__icontains=query)
                | Q(actor__email__icontains=query)
            )
            parsed_query_uuid = _try_parse_uuid(query)
            if parsed_query_uuid is not None:
                query_filter = query_filter | Q(order_id=parsed_query_uuid) | Q(actor_id=parsed_query_uuid)
            logs = logs.filter(query_filter)
        if from_ts:
            logs = logs.filter(created_at__gte=_parse_datetime_or_400(from_ts))
        if to_ts:
            logs = logs.filter(created_at__lte=_parse_datetime_or_400(to_ts))

        paginator = AuditPagination()
        page = paginator.paginate_queryset(logs, request, view=self)
        serializer = AuditEntrySerializer(page, many=True)
        paginated = paginator.get_paginated_response(serializer.data)

        summary_window = logs[:500]
        summary = {
            "state_transitions": 0,
            "error_events": 0,
            "payment_events": 0,
            "automation_events": 0,
            "unique_actors": set(),
        }
        for entry in summary_window:
            event_name = entry.event_type.lower()
            summary["state_transitions"] += int("transition" in event_name)
            summary["payment_events"] += int("payment" in event_name or "stripe" in event_name)
            summary["automation_events"] += int("awx" in event_name or "provision" in event_name or "destroy" in event_name)
            summary["error_events"] += int(
                any(token in event_name for token in ("failed", "error", "cancel", "reject"))
            )
            if entry.actor_id:
                summary["unique_actors"].add(str(entry.actor_id))

        payload = dict(paginated.data)
        payload["summary"] = {
            "state_transitions": summary["state_transitions"],
            "error_events": summary["error_events"],
            "payment_events": summary["payment_events"],
            "automation_events": summary["automation_events"],
            "unique_actors": len(summary["unique_actors"]),
        }
        return Response(payload, status=status.HTTP_200_OK)


class AdminCustomerDetailView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Get Customer Detail",
        description="Get customer profile with aggregate order counters.",
        responses={200: CustomerDetailSerializer},
    )
    def get(self, request, user_id, *args, **kwargs):
        customer = (
            User.objects.annotate(
                orders_count=Count("orders", distinct=True),
                active_orders=Count(
                    "orders",
                    filter=Q(orders__state__in=[OrderState.ACTIVE, OrderState.EXTENDED]),
                    distinct=True,
                ),
                failed_orders=Count("orders", filter=Q(orders__state=OrderState.FAILED), distinct=True),
            )
            .filter(id=user_id)
            .first()
        )
        if customer is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        serializer = CustomerDetailSerializer(customer)
        return Response(serializer.data, status=status.HTTP_200_OK)


class AdminRetryProvisioningView(APIView):
    permission_classes = [IsAuthenticated, IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="Retry Provisioning",
        description="Retry provisioning for FAILED order by launching new AWX provision jobs.",
        request=RetryProvisioningSerializer,
        responses={200: OpenApiResponse(description="Provisioning retry launched"), 400: OpenApiResponse(description="Invalid transition")},
    )
    def post(self, request, order_id, *args, **kwargs):
        order = get_object_or_404(Order, id=order_id)
        serializer = RetryProvisioningSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        retried_order, awx_job_ids, retry_context = retry_provisioning(
            order=order,
            actor=request.user,
            notes=serializer.validated_data.get("notes", ""),
            strategy=serializer.validated_data.get("strategy", "FULL_RETRY"),
        )
        retried_order.refresh_from_db()

        return Response(
            {
                "order_state": retried_order.state,
                "awx_job_ids": awx_job_ids,
                "retry_strategy": retry_context["retry_strategy"],
                "failed_step_context": retry_context["failed_step_context"],
                "scope_behavior": retry_context["scope_behavior"],
            },
            status=status.HTTP_200_OK,
        )


class AdminAWXTemplatesView(APIView):
    permission_classes = [IsAuthenticated, IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="List AWX Templates",
        description="Fetch AWX templates from AWX API (or mock templates in mock mode).",
        responses={
            200: OpenApiResponse(
                response=serializers.ListSerializer(
                    child=serializers.DictField(),
                ),
                description="AWX template list",
            )
        },
    )
    def get(self, request, *args, **kwargs):
        templates = AWXService().get_job_templates()
        return Response({"results": templates}, status=status.HTTP_200_OK)


class AdminDevTriggerProvisioningView(APIView):
    permission_classes = [IsAuthenticated, IsAdminOnly]

    @extend_schema(
        tags=["Admin Dev"],
        summary="Dev Trigger Provisioning",
        description="Manually trigger provisioning scheduler. Requires ENABLE_ADMIN_DEV_ENDPOINTS=true.",
        request=DevTriggerSerializer,
        responses={200: OpenApiResponse(description="Dev trigger executed"), 404: OpenApiResponse(description="Endpoint disabled")},
    )
    def post(self, request, *args, **kwargs):
        if not settings.ENABLE_ADMIN_DEV_ENDPOINTS:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        serializer = DevTriggerSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        order_id = serializer.validated_data.get("order_id")

        if order_id is None:
            launched = trigger_due_provisioning_jobs()
            return Response({"launched": launched}, status=status.HTTP_200_OK)

        due_items = OrderItem.objects.filter(
            order_id=order_id,
            order__state=OrderState.PROVISIONING_SCHEDULED,
            state=OrderState.PROVISIONING_SCHEDULED,
            provision_trigger_time__lte=timezone.now(),
        )
        due_items.update(provision_trigger_time=timezone.now())
        launched = trigger_due_provisioning_jobs()
        return Response({"launched": launched}, status=status.HTTP_200_OK)


class AdminDevTriggerDestroyView(APIView):
    permission_classes = [IsAuthenticated, IsAdminOnly]

    @extend_schema(
        tags=["Admin Dev"],
        summary="Dev Trigger Destroy",
        description="Manually trigger destroy scheduler. Requires ENABLE_ADMIN_DEV_ENDPOINTS=true.",
        request=DevTriggerSerializer,
        responses={200: OpenApiResponse(description="Dev trigger executed"), 404: OpenApiResponse(description="Endpoint disabled")},
    )
    def post(self, request, *args, **kwargs):
        if not settings.ENABLE_ADMIN_DEV_ENDPOINTS:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        serializer = DevTriggerSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        order_id = serializer.validated_data.get("order_id")

        if order_id is None:
            launched = trigger_due_destroy_jobs()
            return Response({"launched": launched}, status=status.HTTP_200_OK)

        due_items = OrderItem.objects.filter(
            order_id=order_id,
            order__state__in=[OrderState.ACTIVE, OrderState.EXTENDED, OrderState.CANCELLED],
            end_time__lte=timezone.now(),
        )
        due_items.update(end_time=timezone.now())
        launched = trigger_due_destroy_jobs()
        return Response({"launched": launched}, status=status.HTTP_200_OK)


class AdminDevMockAWXCallbackView(APIView):
    permission_classes = [IsAuthenticated, IsAdminOnly]

    @extend_schema(
        tags=["Admin Dev"],
        summary="Dev Mock AWX Callback",
        description="Simulate AWX callback processing for a specific order item. Requires ENABLE_ADMIN_DEV_ENDPOINTS=true.",
        request=DevMockAWXCallbackSerializer,
        responses={200: OpenApiResponse(description="Mock callback processed"), 404: OpenApiResponse(description="Endpoint disabled")},
    )
    def post(self, request, *args, **kwargs):
        if not settings.ENABLE_ADMIN_DEV_ENDPOINTS:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        serializer = DevMockAWXCallbackSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        order_item = get_object_or_404(OrderItem, id=serializer.validated_data["order_item_id"])
        job_type = serializer.validated_data["job_type"]
        callback_status = serializer.validated_data["status"]

        awx_job = AWXJob.objects.create(
            order_item=order_item,
            awx_job_id=int(datetime.now().timestamp()) + (uuid4().int % 1000),
            job_type=AWXJobType.PROVISION if job_type == "provision" else AWXJobType.DESTROY,
            status=AWXJobStatus.RUNNING,
            launch_payload={},
        )

        payload = {
            "order_item_id": str(order_item.id),
            "awx_job_id": awx_job.awx_job_id,
            "job_type": job_type,
            "status": callback_status,
            "infrastructure": {
                "vm_id": order_item.vm_id or "vm-mock",
                "network_id": order_item.network_id or "net-mock",
                "router_id": order_item.router_id or "router-mock",
                "vm_ip": order_item.vm_ip or "10.0.0.10",
            },
            "lab_access_url": order_item.lab_access_url or "https://mock-lab",
            "lab_credentials": order_item.lab_credentials or {"username": "mock", "password": "mock"},
            "steps_completed": {},
            "error_message": "mock failure" if callback_status == "failure" else "",
            "failure_step": "mock" if callback_status == "failure" else "",
        }

        AWXWebhookLog.objects.create(
            awx_job_id=awx_job.awx_job_id,
            order_item_id=order_item.id,
            status=callback_status,
        )

        awx_job.callback_payload = payload
        awx_job.failure_step = payload["failure_step"]
        awx_job.error_message = payload["error_message"]
        awx_job.completed_at = timezone.now()
        awx_job.status = AWXJobStatus.SUCCESS if callback_status == "success" else AWXJobStatus.FAILURE
        awx_job.save(
            update_fields=["callback_payload", "failure_step", "error_message", "completed_at", "status", "updated_at"]
        )

        if callback_status == "success":
            AWXWebhookView._handle_success(awx_job, payload)
        else:
            AWXWebhookView._handle_failure(awx_job, payload)

        return Response({"received": True, "awx_job_id": awx_job.awx_job_id}, status=status.HTTP_200_OK)


def _parse_datetime_or_400(value: str):
    try:
        if value.endswith("Z"):
            value = value[:-1] + "+00:00"
        parsed = datetime.fromisoformat(value)
        if timezone.is_naive(parsed):
            parsed = timezone.make_aware(parsed, timezone.get_current_timezone())
        return parsed
    except ValueError as exc:  # pragma: no cover - trivial parse guard
        raise ValidationError("Invalid datetime filter") from exc


def _try_parse_uuid(value: str) -> UUID | None:
    try:
        return UUID(value)
    except ValueError:
        return None


def _parse_uuid_or_400(value: str, *, field_name: str) -> UUID:
    parsed = _try_parse_uuid(value)
    if parsed is None:
        raise ValidationError({field_name: "Must be a valid UUID"})
    return parsed
