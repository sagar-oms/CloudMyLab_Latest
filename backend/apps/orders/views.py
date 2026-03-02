from __future__ import annotations

from decimal import Decimal

from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import status
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsCustomer
from apps.billing.stripe_service import StripeService
from apps.orders.models import Order, OrderExtension, OrderState
from apps.orders.serializers import (
    OrderCreateSerializer,
    OrderDetailSerializer,
    OrderExtendSerializer,
    OrderListSerializer,
)
from apps.orders.services import OrderService


class OrderPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "per_page"
    max_page_size = 100


class OrderListCreateView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Orders"],
        summary="List Customer Orders",
        description="Return paginated orders for current authenticated customer.",
        responses={200: OrderListSerializer(many=True)},
    )
    def get(self, request, *args, **kwargs):
        queryset = Order.objects.filter(customer=request.user).order_by("-created_at")
        paginator = OrderPagination()
        page = paginator.paginate_queryset(queryset, request, view=self)
        serializer = OrderListSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)

    @extend_schema(
        tags=["Orders"],
        summary="Create Order",
        description="Create a new order in PENDING_PAYMENT for current customer.",
        request=OrderCreateSerializer,
        responses={201: OrderDetailSerializer, 400: OpenApiResponse(description="Validation error")},
    )
    def post(self, request, *args, **kwargs):
        serializer = OrderCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        order = OrderService.create_order(customer=request.user, items_data=serializer.validated_data["items"])
        return Response(OrderDetailSerializer(order).data, status=status.HTTP_201_CREATED)


class OrderDetailView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Orders"],
        summary="Get Order Detail",
        description="Return full order details including items and state history.",
        responses={200: OrderDetailSerializer},
    )
    def get(self, request, order_id, *args, **kwargs):
        order = get_object_or_404(Order, id=order_id, customer=request.user)
        return Response(OrderDetailSerializer(order).data, status=status.HTTP_200_OK)


class OrderExtendView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Orders"],
        summary="Create Order Extension Checkout",
        description="Create Stripe checkout session for extending ACTIVE/EXTENDED order duration.",
        request=OrderExtendSerializer,
        responses={201: OpenApiResponse(description="Extension checkout created"), 400: OpenApiResponse(description="Invalid state or payload")},
    )
    def post(self, request, order_id, *args, **kwargs):
        order = get_object_or_404(Order, id=order_id, customer=request.user)
        if order.state not in {OrderState.ACTIVE, OrderState.EXTENDED}:
            return Response({"detail": "Order must be ACTIVE or EXTENDED"}, status=status.HTTP_400_BAD_REQUEST)

        serializer = OrderExtendSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        extension_days = serializer.validated_data["extension_days"]
        items = order.items.select_related("product").all()
        cost_usd = sum((item.product.per_day_cost_usd * extension_days for item in items), Decimal("0"))

        extension = OrderExtension.objects.create(
            order=order,
            extension_days=extension_days,
            cost_usd=cost_usd,
            stripe_session_id="pending",
        )

        checkout_url, session_id = StripeService.create_extension_checkout_session(
            order=order,
            extension=extension,
            success_url=serializer.validated_data["success_url"],
            cancel_url=serializer.validated_data["cancel_url"],
        )
        extension.stripe_session_id = session_id
        extension.save(update_fields=["stripe_session_id", "updated_at"])

        # Keep latest order update timestamp in sync with extension creation.
        order.updated_at = timezone.now()
        order.save(update_fields=["updated_at"])

        return Response(
            {
                "checkout_url": checkout_url,
                "extension_id": str(extension.id),
                "cost_usd": str(extension.cost_usd),
            },
            status=status.HTTP_201_CREATED,
        )
