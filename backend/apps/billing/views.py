from __future__ import annotations

import json
from datetime import timedelta

import stripe
from django.conf import settings
from django.db import transaction
from django.db.models import Sum
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import OpenApiResponse, extend_schema, inline_serializer
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsCustomer
from apps.billing.models import StripeWebhookLog
from apps.billing.serializers import ApplyCouponSerializer, CheckoutSessionSerializer
from apps.billing.stripe_service import StripeService
from apps.orders.models import Order, OrderExtension, OrderState, TriggeredBy
from apps.orders.services import InvalidStateTransitionError, OrderStateMachine

StripeWebhookPayloadSerializer = inline_serializer(
    name="StripeWebhookPayload",
    fields={
        "id": serializers.CharField(required=False),
        "type": serializers.CharField(),
        "data": serializers.DictField(required=False),
    },
)

StripeWebhookAckSerializer = inline_serializer(
    name="StripeWebhookAck",
    fields={
        "received": serializers.BooleanField(),
        "duplicate": serializers.BooleanField(required=False),
    },
)


class CheckoutSessionView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Billing"],
        summary="Create Checkout Session",
        description="Create Stripe checkout session for PENDING_PAYMENT order.",
        request=CheckoutSessionSerializer,
        responses={201: OpenApiResponse(description="Checkout session created"), 400: OpenApiResponse(description="Invalid state or payload")},
    )
    def post(self, request, *args, **kwargs):
        serializer = CheckoutSessionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        order = get_object_or_404(
            Order.objects.prefetch_related("items__product"),
            id=serializer.validated_data["order_id"],
            customer=request.user,
        )
        if order.state != OrderState.PENDING_PAYMENT:
            return Response({"detail": "Order must be in PENDING_PAYMENT"}, status=status.HTTP_400_BAD_REQUEST)
        if order.items.filter(product__marketplace_status="OFFLINE").exists():
            return Response(
                {
                    "code": "product_offline",
                    "detail": "One or more labs in this order are offline and cannot be checked out.",
                },
                status=status.HTTP_409_CONFLICT,
            )

        checkout_url, session_id = StripeService.create_checkout_session(
            order=order,
            success_url=serializer.validated_data["success_url"],
            cancel_url=serializer.validated_data["cancel_url"],
        )

        order.stripe_session_id = session_id
        order.save(update_fields=["stripe_session_id", "updated_at"])

        return Response(
            {"checkout_url": checkout_url, "stripe_session_id": session_id},
            status=status.HTTP_201_CREATED,
        )


class ApplyCouponView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Billing"],
        summary="Apply Coupon",
        description="Coupon endpoint placeholder. Coupons are currently disabled.",
        request=ApplyCouponSerializer,
        responses={400: OpenApiResponse(description="Coupons not enabled")},
    )
    def post(self, request, *args, **kwargs):
        serializer = ApplyCouponSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(
            {"detail": "Coupons are not enabled yet."},
            status=status.HTTP_400_BAD_REQUEST,
        )


class StripeWebhookView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(
        tags=["Billing"],
        summary="Stripe Webhook",
        description=(
            "Handle Stripe webhook callbacks for order payment confirmation and extension payment success. "
            "Uses idempotency via StripeWebhookLog."
        ),
        request=StripeWebhookPayloadSerializer,
        responses={200: StripeWebhookAckSerializer},
    )
    def post(self, request, *args, **kwargs):
        payload_bytes = request.body

        if not payload_bytes:
            return Response({"received": True}, status=status.HTTP_200_OK)

        event = self._parse_event(payload_bytes, request)
        if event is None:
            return Response({"received": True}, status=status.HTTP_200_OK)

        event_id = event.get("id")
        event_type = event.get("type", "")

        if event_id and StripeWebhookLog.objects.filter(stripe_event_id=event_id).exists():
            return Response({"received": True, "duplicate": True}, status=status.HTTP_200_OK)

        if event_id:
            StripeWebhookLog.objects.create(
                stripe_event_id=event_id,
                event_type=event_type,
                payload=event,
            )

        if event_type == "payment_intent.succeeded":
            self._handle_payment_intent_succeeded(event)
        if event_type == "checkout.session.completed":
            self._handle_checkout_session_completed(event)

        return Response({"received": True}, status=status.HTTP_200_OK)

    @staticmethod
    def _parse_event(payload_bytes: bytes, request):
        if settings.STRIPE_MOCK_MODE:
            try:
                return json.loads(payload_bytes.decode("utf-8"))
            except json.JSONDecodeError:
                return None

        signature = request.headers.get("Stripe-Signature")
        if not signature:
            return None

        try:
            return stripe.Webhook.construct_event(
                payload_bytes,
                signature,
                settings.STRIPE_WEBHOOK_SECRET,
                tolerance=300,
            )
        except Exception:
            return None

    @staticmethod
    def _handle_payment_intent_succeeded(event: dict):
        data_object = event.get("data", {}).get("object", {})
        metadata = data_object.get("metadata", {})
        payment_scope = metadata.get("payment_scope")
        if payment_scope == "order":
            StripeWebhookView._handle_order_payment_succeeded(data_object, metadata)
            return
        if payment_scope == "extension":
            StripeWebhookView._handle_extension_payment_succeeded(data_object, metadata)
            return

    @staticmethod
    def _handle_checkout_session_completed(event: dict) -> None:
        data_object = event.get("data", {}).get("object", {})
        metadata = data_object.get("metadata", {})
        if not isinstance(metadata, dict):
            return

        payment_scope = metadata.get("payment_scope")
        payment_intent_id = data_object.get("payment_intent")
        normalized_payment_intent_id = (
            payment_intent_id if isinstance(payment_intent_id, str) else data_object.get("id", "")
        )
        normalized_data_object = {
            "id": normalized_payment_intent_id,
            "metadata": metadata,
        }

        if payment_scope == "order":
            StripeWebhookView._handle_order_payment_succeeded(normalized_data_object, metadata)
            return
        if payment_scope == "extension":
            StripeWebhookView._handle_extension_payment_succeeded(normalized_data_object, metadata)
            return

    @staticmethod
    def _handle_order_payment_succeeded(data_object: dict, metadata: dict) -> None:
        order_id = metadata.get("order_id")
        if not order_id:
            return

        order = Order.objects.filter(id=order_id).first()
        if order is None:
            return

        order.stripe_payment_intent_id = data_object.get("id", "")
        order.save(update_fields=["stripe_payment_intent_id", "updated_at"])

        sm = OrderStateMachine(order)
        try:
            with transaction.atomic():
                sm.transition(
                    OrderState.PAYMENT_CONFIRMED,
                    triggered_by=TriggeredBy.STRIPE,
                    notes="Stripe payment_intent.succeeded",
                )
                sm.transition(
                    OrderState.PROVISIONING_SCHEDULED,
                    triggered_by=TriggeredBy.SYSTEM,
                    notes="Auto-scheduled after payment confirmation",
                )
                order.items.update(state=OrderState.PROVISIONING_SCHEDULED, updated_at=timezone.now())
        except InvalidStateTransitionError:
            return

    @staticmethod
    def _handle_extension_payment_succeeded(data_object: dict, metadata: dict) -> None:
        extension_id = metadata.get("extension_id")
        if not extension_id:
            return

        extension = OrderExtension.objects.select_related("order").filter(id=extension_id).first()
        if extension is None:
            return
        if extension.paid_at is not None:
            return

        order = extension.order
        if order.state not in {OrderState.ACTIVE, OrderState.EXTENDED}:
            return

        items = list(order.items.select_related("product").all())
        if not items:
            return

        max_extension_days = min(item.product.default_duration_days for item in items)
        already_extended_days = (
            order.extensions.filter(paid_at__isnull=False)
            .exclude(id=extension.id)
            .aggregate(total=Sum("extension_days"))
            .get("total")
            or 0
        )
        if int(already_extended_days) + int(extension.extension_days) > int(max_extension_days):
            return

        extension.stripe_payment_intent_id = data_object.get("id", "")
        extension.paid_at = timezone.now()
        extension.save(update_fields=["stripe_payment_intent_id", "paid_at", "updated_at"])

        order.total_amount_usd = order.total_amount_usd + extension.cost_usd
        order.save(update_fields=["total_amount_usd", "updated_at"])

        for item in order.items.all():
            item.end_time = item.end_time + timedelta(days=extension.extension_days)
            item.state = OrderState.EXTENDED
            item.save(update_fields=["end_time", "state", "updated_at"])

        sm = OrderStateMachine(order)
        try:
            sm.transition(
                OrderState.EXTENDED,
                triggered_by=TriggeredBy.STRIPE,
                notes=f"Extension paid ({extension.id})",
            )
        except InvalidStateTransitionError:
            return
