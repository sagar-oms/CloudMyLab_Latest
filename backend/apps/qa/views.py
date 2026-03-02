from __future__ import annotations

from django.db.models import Prefetch
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsStaffOrAdmin
from apps.orders.models import Order, OrderState
from apps.qa.models import QAChecklistItem
from apps.qa.serializers import (
    AdminOrderDetailSerializer,
    AdminQueueOrderSerializer,
    QAChecklistItemSerializer,
    QACompleteItemSerializer,
    QAFailItemSerializer,
    QAResolveItemSerializer,
)
from apps.qa.services import deliver_order, fail_item, get_qa_progress, pass_item, resolve_item


class QueuePagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "per_page"
    max_page_size = 100


class AdminOrderQueueView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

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
