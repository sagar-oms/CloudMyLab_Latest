from __future__ import annotations

import redis
from django.conf import settings
from django.db import connection
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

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
        return Response(
            {
                "stripe": {
                    "mode": "mock" if settings.STRIPE_MOCK_MODE else "real",
                },
                "awx": {
                    "launch_mode": "mock" if settings.AWX_MOCK_MODE else "awx",
                    "real_awx_ready": bool(settings.AWX_BASE_URL and not settings.AWX_MOCK_MODE),
                    "base_url": settings.AWX_BASE_URL,
                },
                "scheduler": {
                    "provisioning_lead_time_minutes": settings.PROVISIONING_LEAD_TIME_MINUTES,
                    "booking_horizon_days": settings.BOOKING_HORIZON_DAYS,
                },
            }
        )
