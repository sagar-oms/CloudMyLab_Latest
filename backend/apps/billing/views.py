from __future__ import annotations

import json

import stripe
from django.conf import settings
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsCustomer
from apps.billing.models import StripeWebhookLog
from apps.billing.serializers import ApplyCouponSerializer, CheckoutSessionSerializer
from apps.billing.stripe_service import StripeService
from apps.orders.models import Order, OrderState, TriggeredBy
from apps.orders.services import InvalidStateTransitionError, OrderStateMachine


class CheckoutSessionView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    def post(self, request, *args, **kwargs):
        serializer = CheckoutSessionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        order = get_object_or_404(Order, id=serializer.validated_data["order_id"], customer=request.user)
        if order.state != OrderState.PENDING_PAYMENT:
            return Response({"detail": "Order must be in PENDING_PAYMENT"}, status=status.HTTP_400_BAD_REQUEST)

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

    def post(self, request, *args, **kwargs):
        serializer = ApplyCouponSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(
            {"detail": "Coupons are not enabled yet."},
            status=status.HTTP_400_BAD_REQUEST,
        )


class StripeWebhookView(APIView):
    permission_classes = [AllowAny]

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

        if metadata.get("payment_scope") != "order":
            return

        order_id = metadata.get("order_id")
        if not order_id:
            return

        try:
            order = Order.objects.get(id=order_id)
        except Order.DoesNotExist:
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
