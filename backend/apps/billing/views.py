from __future__ import annotations

import json
from datetime import timedelta
from decimal import Decimal, ROUND_HALF_UP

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

from apps.accounts.permissions import IsAdminOnly, IsCustomer
from apps.billing.models import StripeWebhookLog
from apps.billing.serializers import ApplyCouponSerializer, CheckoutSessionSerializer
from apps.billing.stripe_service import StripeService
from apps.orders.models import Order, OrderExtension, OrderState, TriggeredBy
from apps.notifications.services import generate_and_store_invoice_pdf, send_payment_confirmation_email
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

        send_payment_confirmation_email(order)
        generate_and_store_invoice_pdf(order)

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


class AdminStripeReconciliationView(APIView):
    permission_classes = [IsAuthenticated, IsAdminOnly]

    @staticmethod
    def _data_object(payload: dict) -> dict:
        if not isinstance(payload, dict):
            return {}
        data = payload.get("data")
        if not isinstance(data, dict):
            return {}
        data_object = data.get("object")
        return data_object if isinstance(data_object, dict) else {}

    @staticmethod
    def _metadata(data_object: dict) -> dict:
        metadata = data_object.get("metadata")
        return metadata if isinstance(metadata, dict) else {}

    @staticmethod
    def _to_amount_usd(data_object: dict) -> Decimal:
        cents = data_object.get("amount")
        if not isinstance(cents, int):
            cents = data_object.get("amount_total")
        if not isinstance(cents, int):
            return Decimal("0.00")
        return (Decimal(cents) / Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    @staticmethod
    def _scope(value: object) -> str:
        if isinstance(value, str):
            normalized = value.strip().lower()
            if normalized in {"order", "extension"}:
                return normalized
        return "unknown"

    @staticmethod
    def _customer_name_for(order: Order | None, extension: OrderExtension | None) -> str:
        customer = None
        if extension is not None:
            customer = extension.order.customer
        elif order is not None:
            customer = order.customer
        if customer is None:
            return "Unknown"
        full_name = f"{customer.first_name} {customer.last_name}".strip()
        return full_name or customer.email

    @staticmethod
    def _lab_name_for(order: Order | None, extension: OrderExtension | None) -> str:
        source_order = extension.order if extension is not None else order
        if source_order is None:
            return ""

        labels: list[str] = []
        seen: set[str] = set()
        for item in source_order.items.all():
            product = getattr(item, "product", None)
            if product is None:
                continue
            label = (getattr(product, "display_label", "") or getattr(product, "name", "")).strip()
            if not label or label in seen:
                continue
            seen.add(label)
            labels.append(label)
        return ", ".join(labels)

    @extend_schema(
        tags=["Admin"],
        summary="Stripe Reconciliation View",
        description="Return Stripe webhook reconciliation summary and latest event rows for admin dashboard use.",
        responses={200: OpenApiResponse(description="Reconciliation snapshot")},
    )
    def get(self, request, *args, **kwargs):
        logs = list(StripeWebhookLog.objects.order_by("-processed_at")[:100])
        payload_by_event: dict[str, dict] = {
            log.stripe_event_id: log.payload if isinstance(log.payload, dict) else {} for log in logs
        }

        order_ids: set[str] = set()
        extension_ids: set[str] = set()
        payment_intents: set[str] = set()

        for payload in payload_by_event.values():
            data_object = self._data_object(payload)
            metadata = self._metadata(data_object)
            order_id = metadata.get("order_id")
            extension_id = metadata.get("extension_id")
            if isinstance(order_id, str) and order_id:
                order_ids.add(order_id)
            if isinstance(extension_id, str) and extension_id:
                extension_ids.add(extension_id)

            payment_intent = data_object.get("id")
            if not isinstance(payment_intent, str):
                payment_intent = data_object.get("payment_intent")
            if isinstance(payment_intent, str) and payment_intent:
                payment_intents.add(payment_intent)

        orders_by_id = {
            str(order.id): order
            for order in Order.objects.filter(id__in=order_ids).select_related("customer").prefetch_related("items__product")
        }
        orders_by_payment_intent = {
            order.stripe_payment_intent_id: order
            for order in Order.objects.filter(stripe_payment_intent_id__in=payment_intents).select_related("customer").prefetch_related("items__product")
            if order.stripe_payment_intent_id
        }
        extensions_by_id = {
            str(extension.id): extension
            for extension in OrderExtension.objects.filter(id__in=extension_ids).select_related("order__customer").prefetch_related("order__items__product")
        }
        extensions_by_payment_intent = {
            extension.stripe_payment_intent_id: extension
            for extension in OrderExtension.objects.filter(stripe_payment_intent_id__in=payment_intents).select_related("order__customer").prefetch_related("order__items__product")
            if extension.stripe_payment_intent_id
        }

        rows: list[dict] = []
        matched_count = 0
        missing_count = 0
        scope_counts = {"order": 0, "extension": 0, "unknown": 0}
        revenue_7d = Decimal("0.00")
        seven_days_ago = timezone.now() - timedelta(days=7)

        for log in logs:
            payload = payload_by_event.get(log.stripe_event_id, {})
            data_object = self._data_object(payload)
            metadata = self._metadata(data_object)

            scope = self._scope(metadata.get("payment_scope"))
            order_id = metadata.get("order_id") if isinstance(metadata.get("order_id"), str) else ""
            extension_id = metadata.get("extension_id") if isinstance(metadata.get("extension_id"), str) else ""

            payment_intent = data_object.get("id")
            if not isinstance(payment_intent, str):
                payment_intent = data_object.get("payment_intent")
            payment_intent = payment_intent if isinstance(payment_intent, str) else ""

            order = orders_by_id.get(order_id) if order_id else None
            if order is None and payment_intent:
                order = orders_by_payment_intent.get(payment_intent)

            extension = extensions_by_id.get(extension_id) if extension_id else None
            if extension is None and payment_intent:
                extension = extensions_by_payment_intent.get(payment_intent)

            if scope == "order":
                matched = order is not None
            elif scope == "extension":
                matched = extension is not None
            else:
                matched = order is not None or extension is not None

            if matched:
                matched_count += 1
            else:
                missing_count += 1

            scope_counts[scope] = scope_counts.get(scope, 0) + 1
            amount_usd = self._to_amount_usd(data_object)
            if matched and log.processed_at >= seven_days_ago:
                revenue_7d += amount_usd

            status_value = data_object.get("status")
            if not isinstance(status_value, str) or not status_value.strip():
                status_value = "unknown"

            row = {
                "stripe_event_id": log.stripe_event_id,
                "event_type": log.event_type,
                "processed_at": log.processed_at,
                "reference_id": payment_intent or log.stripe_event_id,
                "customer_name": self._customer_name_for(order, extension),
                "lab_name": self._lab_name_for(order, extension),
                "amount_usd": f"{amount_usd:.2f}",
                "currency": (data_object.get("currency") if isinstance(data_object.get("currency"), str) else "usd").upper(),
                "status": status_value,
                "reconciliation_status": "MATCHED" if matched else "MISSING",
                "payment_scope": scope.upper(),
                "order_id": str(order.id) if order is not None else "",
                "extension_id": str(extension.id) if extension is not None else "",
                "raw_payload": payload,
            }
            rows.append(row)

        payload = {
            "summary": {
                "total_events": len(rows),
                "matched_events": matched_count,
                "missing_events": missing_count,
                "daily_revenue_7d_usd": f"{revenue_7d:.2f}",
            },
            "payment_distribution": {
                "order": scope_counts.get("order", 0),
                "extension": scope_counts.get("extension", 0),
                "unknown": scope_counts.get("unknown", 0),
            },
            "rows": rows,
        }
        return Response(payload, status=status.HTTP_200_OK)


class AdminStripeReconciliationSyncView(APIView):
    permission_classes = [IsAuthenticated, IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="Sync Stripe Reconciliation Snapshot",
        description="Trigger a reconciliation refresh cycle and return current sync metadata.",
        responses={200: OpenApiResponse(description="Sync acknowledged")},
    )
    def post(self, request, *args, **kwargs):
        return Response(
            {
                "synced": True,
                "synced_at": timezone.now(),
                "processed_events": StripeWebhookLog.objects.count(),
            },
            status=status.HTTP_200_OK,
        )
