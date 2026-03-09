from __future__ import annotations

from datetime import timedelta

import redis
from django.conf import settings
from django.db import connection
from django.utils import timezone
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsStaffOrAdmin
from apps.awx.models import AWXJob, AWXJobStatus, AWXWebhookLog
from apps.billing.models import StripeWebhookLog
from apps.orders.models import Order, OrderState

HealthCheckResponseSerializer = inline_serializer(
    name="HealthCheckResponse",
    fields={
        "status": serializers.CharField(),
        "db": serializers.CharField(),
        "redis": serializers.CharField(),
    },
)

IntegrationsStatusResponseSerializer = inline_serializer(
    name="IntegrationsStatusResponse",
    fields={
        "stripe": inline_serializer(
            name="IntegrationsStripe",
            fields={"mode": serializers.CharField()},
        ),
        "awx": inline_serializer(
            name="IntegrationsAWX",
            fields={
                "launch_mode": serializers.CharField(),
                "real_awx_ready": serializers.BooleanField(),
                "base_url": serializers.CharField(allow_blank=True),
            },
        ),
        "scheduler": inline_serializer(
            name="IntegrationsScheduler",
            fields={
                "provisioning_lead_time_minutes": serializers.IntegerField(),
                "booking_horizon_days": serializers.IntegerField(),
            },
        ),
    },
)

WatchdogListenerSerializer = inline_serializer(
    name="WatchdogListener",
    fields={
        "mode": serializers.CharField(),
        "heartbeat_status": serializers.CharField(),
        "heartbeat_message": serializers.CharField(),
        "last_event_at": serializers.DateTimeField(allow_null=True),
        "last_event_id": serializers.CharField(allow_blank=True),
        "last_event_type": serializers.CharField(allow_blank=True),
        "seconds_since_last_event": serializers.IntegerField(allow_null=True),
        "related_backlog": serializers.IntegerField(),
    },
)

WatchdogGuardrailSerializer = inline_serializer(
    name="WatchdogGuardrail",
    fields={
        "id": serializers.CharField(),
        "title": serializers.CharField(),
        "status": serializers.CharField(),
        "detail": serializers.CharField(),
        "recommended_action": serializers.CharField(),
    },
)

OpsWatchdogResponseSerializer = inline_serializer(
    name="OpsWatchdogResponse",
    fields={
        "generated_at": serializers.DateTimeField(),
        "overall_status": serializers.CharField(),
        "stripe_listener": WatchdogListenerSerializer,
        "awx_callback": WatchdogListenerSerializer,
        "guardrails": serializers.ListField(child=serializers.DictField()),
    },
)

OpsHealthCheckResultSerializer = inline_serializer(
    name="OpsHealthCheckResult",
    fields={
        "id": serializers.CharField(),
        "title": serializers.CharField(),
        "status": serializers.CharField(),
        "detail": serializers.CharField(),
    },
)

OpsRunHealthChecksResponseSerializer = inline_serializer(
    name="OpsRunHealthChecksResponse",
    fields={
        "executed_at": serializers.DateTimeField(),
        "overall_status": serializers.CharField(),
        "summary": inline_serializer(
            name="OpsRunHealthChecksSummary",
            fields={
                "pass_count": serializers.IntegerField(),
                "warn_count": serializers.IntegerField(),
                "fail_count": serializers.IntegerField(),
            },
        ),
        "checks": serializers.ListField(child=serializers.DictField()),
    },
)


class HealthCheckView(APIView):
    authentication_classes = []
    permission_classes = []

    @extend_schema(
        tags=["System"],
        summary="Health Check",
        description="Check database and Redis connectivity.",
        responses={200: HealthCheckResponseSerializer, 503: HealthCheckResponseSerializer},
    )
    def get(self, request, *args, **kwargs):
        db_ok = self._check_database()
        redis_ok = self._check_redis()

        http_status = status.HTTP_200_OK if db_ok and redis_ok else status.HTTP_503_SERVICE_UNAVAILABLE
        return Response(
            {
                "status": "operational" if db_ok and redis_ok else "degraded",
                "db": "ok" if db_ok else "error",
                "redis": "ok" if redis_ok else "error",
            },
            status=http_status,
        )

    @staticmethod
    def _check_database() -> bool:
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
                cursor.fetchone()
            return True
        except Exception:
            return False

    @staticmethod
    def _check_redis() -> bool:
        try:
            client = redis.Redis.from_url(settings.REDIS_URL)
            return bool(client.ping())
        except Exception:
            return False


class IntegrationsStatusView(APIView):
    authentication_classes = []
    permission_classes = []

    @extend_schema(
        tags=["System"],
        summary="Integration Status",
        description="Return Stripe/AWX mode and scheduler configuration.",
        responses={200: IntegrationsStatusResponseSerializer},
    )
    def get(self, request, *args, **kwargs):
        provisioner_backend = str(getattr(settings, "PROVISIONER_BACKEND", "awx")).strip().lower()
        if provisioner_backend in {"runner", "ansible"}:
            launch_mode = "ansible"
            runtime_ready = bool(settings.ANSIBLE_PROJECTS_ROOT)
            base_url = settings.ANSIBLE_PROJECTS_ROOT
        else:
            launch_mode = "mock" if settings.AWX_MOCK_MODE else "awx"
            runtime_ready = bool(settings.AWX_BASE_URL and not settings.AWX_MOCK_MODE)
            base_url = settings.AWX_BASE_URL

        return Response(
            {
                "stripe": {
                    "mode": "mock" if settings.STRIPE_MOCK_MODE else "real",
                },
                "awx": {
                    "launch_mode": launch_mode,
                    "real_awx_ready": runtime_ready,
                    "base_url": base_url,
                },
                "scheduler": {
                    "provisioning_lead_time_minutes": settings.PROVISIONING_LEAD_TIME_MINUTES,
                    "booking_horizon_days": settings.BOOKING_HORIZON_DAYS,
                },
            }
        )


class OpsWatchdogView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    STALE_AFTER_SECONDS = 30 * 60

    @extend_schema(
        tags=["Admin"],
        summary="Get Ops Watchdog Snapshot",
        description="Return Stripe/AWX listener heartbeat, runtime guardrails, and actionable reliability signals.",
        responses={200: OpsWatchdogResponseSerializer},
    )
    def get(self, request, *args, **kwargs):
        return Response(self.build_snapshot(), status=status.HTTP_200_OK)

    @classmethod
    def build_snapshot(cls) -> dict:
        now = timezone.now()

        pending_payment_orders = Order.objects.filter(state=OrderState.PENDING_PAYMENT).count()
        provisioning_orders = Order.objects.filter(
            state__in=[OrderState.PROVISIONING_SCHEDULED, OrderState.PROVISIONING]
        ).count()

        latest_stripe = StripeWebhookLog.objects.order_by("-processed_at").first()
        latest_awx = AWXWebhookLog.objects.order_by("-received_at").first()
        recent_awx_failures = AWXJob.objects.filter(
            status=AWXJobStatus.FAILURE,
            launched_at__gte=now - timedelta(hours=6),
        ).count()

        stripe_mode = "mock" if settings.STRIPE_MOCK_MODE else "real"
        provisioner_backend = str(getattr(settings, "PROVISIONER_BACKEND", "awx")).strip().lower()
        awx_mode = "ansible" if provisioner_backend in {"runner", "ansible"} else "mock" if settings.AWX_MOCK_MODE else "awx"

        stripe_listener = cls._build_listener_health(
            mode=stripe_mode,
            last_event_at=latest_stripe.processed_at if latest_stripe else None,
            last_event_id=latest_stripe.stripe_event_id if latest_stripe else "",
            last_event_type=latest_stripe.event_type if latest_stripe else "",
            backlog=pending_payment_orders,
            stale_after_seconds=cls.STALE_AFTER_SECONDS,
            backlog_label="pending payment orders",
        )
        awx_listener = cls._build_listener_health(
            mode=awx_mode,
            last_event_at=latest_awx.received_at if latest_awx else None,
            last_event_id=str(latest_awx.awx_job_id) if latest_awx else "",
            last_event_type=latest_awx.status if latest_awx else "",
            backlog=provisioning_orders,
            stale_after_seconds=cls.STALE_AFTER_SECONDS,
            backlog_label="provisioning orders",
        )

        stripe_runtime_ok = settings.STRIPE_MOCK_MODE or bool(settings.STRIPE_SECRET_KEY and settings.STRIPE_WEBHOOK_SECRET)
        if provisioner_backend in {"runner", "ansible"}:
            awx_runtime_ok = bool(settings.ANSIBLE_PROJECTS_ROOT)
            runtime_detail = (
                "Ansible runtime configuration is complete."
                if awx_runtime_ok
                else "Ansible mode is enabled but ANSIBLE_PROJECTS_ROOT is missing."
            )
            runtime_action = (
                "No action required."
                if awx_runtime_ok
                else "Set ANSIBLE_PROJECTS_ROOT and ensure ansible worker container is running."
            )
        else:
            awx_runtime_ok = settings.AWX_MOCK_MODE or bool(
                settings.AWX_BASE_URL and settings.AWX_TOKEN and settings.AWX_CALLBACK_URL and settings.AWX_CALLBACK_SECRET
            )
            runtime_detail = (
                "AWX runtime configuration is complete."
                if awx_runtime_ok
                else "AWX is in real mode but one or more required settings are missing."
            )
            runtime_action = (
                "No action required."
                if awx_runtime_ok
                else "Set AWX_BASE_URL, AWX_TOKEN, AWX_CALLBACK_URL, AWX_CALLBACK_SECRET and reload services."
            )

        guardrails = [
            {
                "id": "stripe_runtime_config",
                "title": "Stripe Runtime Configuration",
                "status": "ok" if stripe_runtime_ok else "critical",
                "detail": (
                    "Stripe runtime credentials and webhook secret are configured."
                    if stripe_runtime_ok
                    else "Stripe is in real mode but STRIPE_SECRET_KEY or STRIPE_WEBHOOK_SECRET is missing."
                ),
                "recommended_action": (
                    "No action required."
                    if stripe_runtime_ok
                    else "Set STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET, then restart backend + worker."
                ),
            },
            {
                "id": "awx_runtime_config",
                "title": "AWX Runtime Configuration",
                "status": "ok" if awx_runtime_ok else "critical",
                "detail": runtime_detail,
                "recommended_action": runtime_action,
            },
            {
                "id": "stripe_listener_heartbeat",
                "title": "Stripe Listener Heartbeat",
                "status": stripe_listener["heartbeat_status"],
                "detail": stripe_listener["heartbeat_message"],
                "recommended_action": (
                    "No action required."
                    if stripe_listener["heartbeat_status"] == "ok"
                    else "Confirm Stripe webhook forwarding/listener is running and events are hitting /api/v1/webhooks/stripe."
                ),
            },
            {
                "id": "awx_callback_heartbeat",
                "title": "AWX Callback Heartbeat",
                "status": awx_listener["heartbeat_status"],
                "detail": awx_listener["heartbeat_message"],
                "recommended_action": (
                    "No action required."
                    if awx_listener["heartbeat_status"] == "ok"
                    else "Confirm callback URL/token config and ensure success/failure callbacks are emitted."
                ),
            },
            {
                "id": "awx_recent_failure_burst",
                "title": "AWX Recent Failure Burst",
                "status": "warning" if recent_awx_failures >= 3 else "ok",
                "detail": f"{recent_awx_failures} AWX provisioning failures observed in last 6 hours.",
                "recommended_action": (
                    "Review recent failed jobs and root causes in AWX before retrying queued workloads."
                    if recent_awx_failures >= 3
                    else "No action required."
                ),
            },
        ]

        return {
            "generated_at": now,
            "overall_status": cls._aggregate_guardrail_status(guardrails),
            "stripe_listener": stripe_listener,
            "awx_callback": awx_listener,
            "guardrails": guardrails,
        }

    @classmethod
    def _build_listener_health(
        cls,
        *,
        mode: str,
        last_event_at,
        last_event_id: str,
        last_event_type: str,
        backlog: int,
        stale_after_seconds: int,
        backlog_label: str,
    ) -> dict:
        if mode == "mock":
            return {
                "mode": mode,
                "heartbeat_status": "ok",
                "heartbeat_message": "Mock mode active; external listener heartbeat is bypassed.",
                "last_event_at": last_event_at,
                "last_event_id": last_event_id,
                "last_event_type": last_event_type,
                "seconds_since_last_event": cls._seconds_since(last_event_at),
                "related_backlog": backlog,
            }

        seconds_since = cls._seconds_since(last_event_at)
        if seconds_since is None:
            heartbeat_status = "critical" if backlog > 0 else "warning"
            heartbeat_message = (
                f"No events recorded yet while {backlog} {backlog_label} exist."
                if backlog > 0
                else "No events recorded yet."
            )
        elif seconds_since <= stale_after_seconds:
            heartbeat_status = "ok"
            heartbeat_message = f"Heartbeat healthy ({seconds_since}s since last event)."
        elif backlog > 0:
            heartbeat_status = "critical"
            heartbeat_message = (
                f"Heartbeat stale ({seconds_since}s) while {backlog} {backlog_label} require processing."
            )
        else:
            heartbeat_status = "warning"
            heartbeat_message = f"Heartbeat stale ({seconds_since}s)."

        return {
            "mode": mode,
            "heartbeat_status": heartbeat_status,
            "heartbeat_message": heartbeat_message,
            "last_event_at": last_event_at,
            "last_event_id": last_event_id,
            "last_event_type": last_event_type,
            "seconds_since_last_event": seconds_since,
            "related_backlog": backlog,
        }

    @staticmethod
    def _seconds_since(value) -> int | None:
        if value is None:
            return None
        delta = timezone.now() - value
        return max(0, int(delta.total_seconds()))

    @staticmethod
    def _aggregate_guardrail_status(guardrails: list[dict]) -> str:
        severity = {"ok": 0, "warning": 1, "critical": 2}
        highest = 0
        for item in guardrails:
            highest = max(highest, severity.get(item.get("status", "warning"), 1))
        reverse = {0: "ok", 1: "warning", 2: "critical"}
        return reverse[highest]


class OpsRunHealthChecksView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Run One-Click Ops Health Checks",
        description="Execute a focused reliability check suite for DB/Redis, runtime config, and listener heartbeat.",
        responses={200: OpsRunHealthChecksResponseSerializer},
    )
    def post(self, request, *args, **kwargs):
        snapshot = OpsWatchdogView.build_snapshot()
        db_ok = HealthCheckView._check_database()
        redis_ok = HealthCheckView._check_redis()

        guardrail_by_id = {item["id"]: item for item in snapshot["guardrails"]}
        checks = [
            {
                "id": "database_connectivity",
                "title": "Database Connectivity",
                "status": "pass" if db_ok else "fail",
                "detail": "Database ping succeeded." if db_ok else "Database ping failed.",
            },
            {
                "id": "redis_connectivity",
                "title": "Redis Connectivity",
                "status": "pass" if redis_ok else "fail",
                "detail": "Redis ping succeeded." if redis_ok else "Redis ping failed.",
            },
            self._map_guardrail_check(guardrail_by_id["stripe_runtime_config"]),
            self._map_guardrail_check(guardrail_by_id["awx_runtime_config"]),
            self._map_guardrail_check(guardrail_by_id["stripe_listener_heartbeat"]),
            self._map_guardrail_check(guardrail_by_id["awx_callback_heartbeat"]),
            self._map_guardrail_check(guardrail_by_id["awx_recent_failure_burst"]),
        ]

        pass_count = len([item for item in checks if item["status"] == "pass"])
        warn_count = len([item for item in checks if item["status"] == "warn"])
        fail_count = len([item for item in checks if item["status"] == "fail"])
        overall_status = "critical" if fail_count else "warning" if warn_count else "ok"

        payload = {
            "executed_at": timezone.now(),
            "overall_status": overall_status,
            "summary": {
                "pass_count": pass_count,
                "warn_count": warn_count,
                "fail_count": fail_count,
            },
            "checks": checks,
        }
        return Response(payload, status=status.HTTP_200_OK)

    @staticmethod
    def _map_guardrail_check(guardrail: dict) -> dict:
        status_map = {
            "ok": "pass",
            "warning": "warn",
            "critical": "fail",
        }
        return {
            "id": guardrail["id"],
            "title": guardrail["title"],
            "status": status_map.get(guardrail["status"], "warn"),
            "detail": guardrail["detail"],
        }
