from __future__ import annotations

from datetime import datetime
from uuid import uuid4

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
from apps.orders.models import Order, OrderItem, OrderState
from apps.orders.tasks import trigger_due_destroy_jobs, trigger_due_provisioning_jobs
from apps.qa.models import QAChecklistItem
from apps.qa.serializers import (
    AdminOrderDetailSerializer,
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
                Prefetch("qa_items", queryset=QAChecklistItem.objects.order_by("display_order")),
                "audit_logs",
            )
            .filter(id=order_id)
            .first()
        )
        if order is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        serializer = AdminOrderDetailSerializer(order)
        return Response(serializer.data, status=status.HTTP_200_OK)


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


class AdminAuditLogView(APIView):
    permission_classes = [IsAuthenticated, IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="Get Global Audit Log",
        description="Get paginated global audit log with optional filters.",
        parameters=[
            OpenApiParameter(name="event_type", required=False, type=str, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="triggered_by", required=False, type=str, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="from", required=False, type=str, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="to", required=False, type=str, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="page", required=False, type=int, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="per_page", required=False, type=int, location=OpenApiParameter.QUERY),
        ],
        responses={200: AuditEntrySerializer(many=True)},
    )
    def get(self, request, *args, **kwargs):
        logs = AuditLog.objects.all().order_by("-created_at")

        event_type = request.query_params.get("event_type")
        triggered_by = request.query_params.get("triggered_by")
        from_ts = request.query_params.get("from")
        to_ts = request.query_params.get("to")

        if event_type:
            logs = logs.filter(event_type=event_type)
        if triggered_by:
            logs = logs.filter(triggered_by=triggered_by)
        if from_ts:
            logs = logs.filter(created_at__gte=_parse_datetime_or_400(from_ts))
        if to_ts:
            logs = logs.filter(created_at__lte=_parse_datetime_or_400(to_ts))

        paginator = AuditPagination()
        page = paginator.paginate_queryset(logs, request, view=self)
        serializer = AuditEntrySerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)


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

        retried_order, awx_job_ids = retry_provisioning(
            order=order,
            actor=request.user,
            notes=serializer.validated_data.get("notes", ""),
        )
        retried_order.refresh_from_db()

        return Response(
            {
                "order_state": retried_order.state,
                "awx_job_ids": awx_job_ids,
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
