from __future__ import annotations

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.awx.models import AWXJob, AWXJobStatus, AWXJobType, AWXWebhookLog
from apps.orders.models import OrderState, TriggeredBy
from apps.orders.access import resolve_access_details
from apps.orders.services import InvalidStateTransitionError, OrderStateMachine

AWXWebhookPayloadSerializer = inline_serializer(
    name="AWXWebhookPayload",
    fields={
        "awx_job_id": serializers.IntegerField(),
        "order_item_id": serializers.UUIDField(),
        "status": serializers.ChoiceField(choices=["success", "failure"]),
        "job_type": serializers.ChoiceField(choices=["provision", "destroy"], required=False),
        "steps_completed": serializers.DictField(required=False),
        "failure_step": serializers.CharField(required=False, allow_blank=True),
        "error_message": serializers.CharField(required=False, allow_blank=True),
        "infrastructure": serializers.DictField(required=False),
        "lab_access_url": serializers.URLField(required=False, allow_blank=True),
        "lab_credentials": serializers.DictField(required=False),
    },
)

AWXWebhookAckSerializer = inline_serializer(
    name="AWXWebhookAck",
    fields={
        "received": serializers.BooleanField(),
        "duplicate": serializers.BooleanField(required=False),
    },
)


class AWXWebhookView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(
        tags=["AWX"],
        summary="AWX Webhook",
        description=(
            "Handle AWX provision/destroy callback payloads and transition order lifecycle states. "
            "Validates X-AWX-Token and uses AWXWebhookLog for idempotency."
        ),
        request=AWXWebhookPayloadSerializer,
        responses={200: AWXWebhookAckSerializer},
    )
    def post(self, request, *args, **kwargs):
        if request.headers.get("X-AWX-Token", "") != settings.AWX_CALLBACK_SECRET:
            return Response({"received": True}, status=200)

        payload = request.data if isinstance(request.data, dict) else {}
        awx_job_id = payload.get("awx_job_id")
        order_item_id = payload.get("order_item_id")
        status_value = str(payload.get("status", "")).lower()

        if not awx_job_id or not order_item_id:
            return Response({"received": True}, status=200)

        if AWXWebhookLog.objects.filter(awx_job_id=awx_job_id).exists():
            return Response({"received": True, "duplicate": True}, status=200)

        awx_job = AWXJob.objects.filter(awx_job_id=awx_job_id, order_item_id=order_item_id).select_related(
            "order_item__order"
        ).first()
        if awx_job is None:
            return Response({"received": True}, status=200)

        AWXWebhookLog.objects.create(
            awx_job_id=awx_job_id,
            order_item_id=order_item_id,
            status=status_value or "unknown",
        )

        awx_job.callback_payload = payload
        awx_job.failure_step = payload.get("failure_step", "") or ""
        awx_job.error_message = payload.get("error_message", "") or ""

        if status_value == "success":
            awx_job.status = AWXJobStatus.SUCCESS
            awx_job.completed_at = timezone.now()
            awx_job.save(
                update_fields=["callback_payload", "failure_step", "error_message", "status", "completed_at", "updated_at"]
            )
            self._handle_success(awx_job, payload)
        elif status_value == "failure":
            awx_job.status = AWXJobStatus.FAILURE
            awx_job.completed_at = timezone.now()
            awx_job.save(
                update_fields=["callback_payload", "failure_step", "error_message", "status", "completed_at", "updated_at"]
            )
            self._handle_failure(awx_job, payload)
        else:
            awx_job.save(update_fields=["callback_payload", "failure_step", "error_message", "updated_at"])

        return Response({"received": True}, status=200)

    @staticmethod
    def _handle_success(awx_job: AWXJob, payload: dict) -> None:
        from apps.accounts.models import CustomerCredential
        
        order_item = awx_job.order_item
        order = order_item.order
        job_type = awx_job.job_type

        if job_type == AWXJobType.PROVISION:
            infrastructure = payload.get("infrastructure") or {}
            resolved_url, resolved_credentials = resolve_access_details(
                stored_url=order_item.lab_access_url,
                stored_credentials=order_item.lab_credentials,
                callback_payload=payload,
                launch_payload=awx_job.launch_payload,
            )
            order_item.lab_access_url = resolved_url
            order_item.lab_credentials = resolved_credentials
            order_item.vm_id = infrastructure.get("vm_id", "") or ""
            order_item.network_id = infrastructure.get("network_id", "") or ""
            order_item.router_id = infrastructure.get("router_id", "") or ""
            order_item.vm_ip = infrastructure.get("vm_ip", "") or ""
            order_item.provisioning_error = ""
            order_item.failure_step = ""
            order_item.state = OrderState.PROVISIONING_COMPLETE
            order_item.save(
                update_fields=[
                    "lab_access_url",
                    "lab_credentials",
                    "vm_id",
                    "network_id",
                    "router_id",
                    "vm_ip",
                    "provisioning_error",
                    "failure_step",
                    "state",
                    "updated_at",
                ]
            )

            # Update centralized customer credentials
            lab_credentials = payload.get("lab_credentials") or {}
            if lab_credentials:
                CustomerCredential.update_from_order(order, lab_credentials)

            if order.items.exclude(state=OrderState.PROVISIONING_COMPLETE).exists():
                return

            sm = OrderStateMachine(order)
            try:
                with transaction.atomic():
                    sm.transition(
                        OrderState.PROVISIONING_COMPLETE,
                        triggered_by=TriggeredBy.AWX,
                        notes=f"AWX provision success ({awx_job.awx_job_id})",
                    )
                    sm.transition(
                        OrderState.SUPPORT_QA,
                        triggered_by=TriggeredBy.SYSTEM,
                        notes="QA checklist initialized after provisioning completion",
                    )
            except InvalidStateTransitionError:
                return
            return

        if job_type == AWXJobType.DESTROY:
            order_item.state = OrderState.DESTROYED
            order_item.save(update_fields=["state", "updated_at"])
            if order.items.exclude(state=OrderState.DESTROYED).exists():
                return
            sm = OrderStateMachine(order)
            try:
                sm.transition(
                    OrderState.DESTROYED,
                    triggered_by=TriggeredBy.AWX,
                    notes=f"AWX destroy success ({awx_job.awx_job_id})",
                )
            except InvalidStateTransitionError:
                return

    @staticmethod
    def _handle_failure(awx_job: AWXJob, payload: dict) -> None:
        order_item = awx_job.order_item
        order = order_item.order

        error_message = payload.get("error_message", "") or ""
        failure_step = payload.get("failure_step", "") or ""

        if awx_job.job_type == AWXJobType.PROVISION:
            order_item.provisioning_error = error_message
            order_item.failure_step = failure_step
            order_item.state = OrderState.FAILED
            order_item.save(update_fields=["provisioning_error", "failure_step", "state", "updated_at"])

            sm = OrderStateMachine(order)
            try:
                sm.transition(
                    OrderState.FAILED,
                    triggered_by=TriggeredBy.AWX,
                    notes=error_message or f"AWX provision failure ({awx_job.awx_job_id})",
                )
            except InvalidStateTransitionError:
                return
            return

        if awx_job.job_type == AWXJobType.DESTROY:
            order_item.provisioning_error = error_message or "Destroy job failed"
            order_item.failure_step = failure_step
            order_item.save(update_fields=["provisioning_error", "failure_step", "updated_at"])
