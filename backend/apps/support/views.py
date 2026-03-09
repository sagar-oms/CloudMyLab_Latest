from __future__ import annotations

from django.db import transaction
from django.db.models import Count, F, OuterRef, Q, Subquery
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import OpenApiResponse, extend_schema, inline_serializer
from rest_framework import status
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User, UserRole
from apps.accounts.permissions import IsCustomer, IsStaffOrAdmin
from apps.orders.models import Order
from apps.support.models import SupportTicket, SupportTicketMessage, SupportTicketStatus
from apps.support.serializers import (
    SupportTicketCreateSerializer,
    SupportTicketDetailSerializer,
    SupportTicketListSerializer,
    SupportTicketMessageCreateSerializer,
    SupportTicketMessageSerializer,
    SupportTicketUpdateSerializer,
)


def _ticket_queryset():
    latest_message_id = SupportTicketMessage.objects.filter(ticket_id=OuterRef("pk")).order_by("-created_at").values("id")[:1]
    return (
        SupportTicket.objects.select_related("customer", "assigned_to", "order")
        .prefetch_related("messages__sender")
        .annotate(message_count=Count("messages"), latest_message_id=Subquery(latest_message_id))
    )


def _status_label(value: str) -> str:
    return value.replace("_", " ")


def _append_status_change_message(*, ticket: SupportTicket, actor, from_status: str, to_status: str):
    if from_status == to_status:
        return
    stamp = timezone.localtime(timezone.now()).strftime("%Y-%m-%d %H:%M:%S %Z")
    SupportTicketMessage.objects.create(
        ticket=ticket,
        sender=actor,
        sender_role=actor.role,
        body=f"[STATUS_UPDATE] {_status_label(from_status)} -> {_status_label(to_status)} at {stamp}",
    )


def _validate_closure_fields(*, status_value: str | None, problem_description: str | None, troubleshooting_done: str | None, resolution_summary: str | None):
    if status_value != SupportTicketStatus.CLOSED:
        return
    missing = []
    if not (problem_description or "").strip():
        missing.append("problem_description")
    if not (troubleshooting_done or "").strip():
        missing.append("troubleshooting_done")
    if not (resolution_summary or "").strip():
        missing.append("resolution_summary")
    if missing:
        raise serializers.ValidationError(
            {
                "detail": (
                    "Closing a ticket requires all closure fields: problem_description, "
                    "troubleshooting_done, resolution_summary."
                ),
                "missing_fields": missing,
            }
        )


CustomerSupportSummarySerializer = inline_serializer(
    name="CustomerSupportSummary",
    fields={
        "open_count": serializers.IntegerField(),
        "closed_count": serializers.IntegerField(),
        "pending_customer_count": serializers.IntegerField(),
        "unread_from_staff_count": serializers.IntegerField(),
    },
)

AdminSupportSummarySerializer = inline_serializer(
    name="AdminSupportSummary",
    fields={
        "open_count": serializers.IntegerField(),
        "in_progress_count": serializers.IntegerField(),
        "pending_customer_count": serializers.IntegerField(),
        "unassigned_count": serializers.IntegerField(),
        "assigned_to_me_count": serializers.IntegerField(),
        "unread_from_customer_count": serializers.IntegerField(),
    },
)

SupportRosterMemberSerializer = inline_serializer(
    name="SupportRosterMember",
    fields={
        "id": serializers.UUIDField(),
        "name": serializers.CharField(),
        "role": serializers.CharField(),
        "location": serializers.CharField(),
        "timezone": serializers.CharField(),
        "hours_per_week": serializers.IntegerField(),
    },
)

SupportRosterAlertSerializer = inline_serializer(
    name="SupportRosterAlert",
    fields={
        "id": serializers.CharField(),
        "title": serializers.CharField(),
        "message": serializers.CharField(),
        "level": serializers.ChoiceField(choices=["CRITICAL", "NOTICE"]),
    },
)

AdminSupportRosterSummarySerializer = inline_serializer(
    name="AdminSupportRosterSummary",
    fields={
        "week_label": serializers.CharField(),
        "coverage_percent": serializers.FloatField(),
        "team_load": serializers.CharField(),
        "pending_gap_slots": serializers.IntegerField(),
        "on_shift_now": serializers.DictField(allow_null=True),
        "standby_engineers": serializers.ListField(child=serializers.DictField()),
        "pending_swap_requests": serializers.IntegerField(),
        "alerts": serializers.ListField(child=serializers.DictField()),
    },
)


class CustomerSupportTicketListCreateView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Support"],
        summary="List Customer Support Tickets",
        responses={200: SupportTicketListSerializer(many=True)},
    )
    def get(self, request, *args, **kwargs):
        status_filter = request.query_params.get("status")
        queryset = _ticket_queryset().filter(customer=request.user).order_by("-updated_at")
        if status_filter:
            queryset = queryset.filter(status=status_filter)
        serializer = SupportTicketListSerializer(queryset, many=True)
        return Response({"results": serializer.data}, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Support"],
        summary="Create Customer Support Ticket",
        request=SupportTicketCreateSerializer,
        responses={201: SupportTicketDetailSerializer, 400: OpenApiResponse(description="Validation error")},
    )
    @transaction.atomic
    def post(self, request, *args, **kwargs):
        serializer = SupportTicketCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        order = None
        order_id = serializer.validated_data.get("order_id")
        if order_id:
            order = get_object_or_404(Order, id=order_id, customer=request.user)

        ticket = SupportTicket.objects.create(
            customer=request.user,
            order=order,
            subject=serializer.validated_data["subject"],
            category=serializer.validated_data.get("category", ""),
            priority=serializer.validated_data["priority"],
            status=SupportTicketStatus.OPEN,
            last_customer_message_at=timezone.now(),
        )
        SupportTicketMessage.objects.create(
            ticket=ticket,
            sender=request.user,
            sender_role=request.user.role,
            body=serializer.validated_data["message"],
        )

        payload = SupportTicketDetailSerializer(_ticket_queryset().get(id=ticket.id)).data
        return Response(payload, status=status.HTTP_201_CREATED)


class CustomerSupportSummaryView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Support"],
        summary="Get Customer Support Summary",
        responses={200: CustomerSupportSummarySerializer},
    )
    def get(self, request, *args, **kwargs):
        queryset = SupportTicket.objects.filter(customer=request.user)
        active_statuses = [
            SupportTicketStatus.OPEN,
            SupportTicketStatus.IN_PROGRESS,
            SupportTicketStatus.SUPPORT_PENDING,
            SupportTicketStatus.PENDING_CUSTOMER,
        ]
        closed_statuses = [SupportTicketStatus.RESOLVED, SupportTicketStatus.CLOSED]
        unread_from_staff_filter = Q(last_staff_message_at__isnull=False) & (
            Q(last_customer_message_at__isnull=True) | Q(last_staff_message_at__gt=F("last_customer_message_at"))
        )
        payload = {
            "open_count": queryset.filter(status__in=active_statuses).count(),
            "closed_count": queryset.filter(status__in=closed_statuses).count(),
            "pending_customer_count": queryset.filter(status=SupportTicketStatus.PENDING_CUSTOMER).count(),
            "unread_from_staff_count": queryset.filter(unread_from_staff_filter).count(),
        }
        return Response(payload, status=status.HTTP_200_OK)


class CustomerSupportTicketDetailView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Support"],
        summary="Get Customer Support Ticket Detail",
        responses={200: SupportTicketDetailSerializer, 404: OpenApiResponse(description="Not found")},
    )
    def get(self, request, ticket_id, *args, **kwargs):
        ticket = get_object_or_404(_ticket_queryset(), id=ticket_id, customer=request.user)
        return Response(SupportTicketDetailSerializer(ticket).data, status=status.HTTP_200_OK)


class CustomerSupportTicketMessageCreateView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Support"],
        summary="Post Customer Support Message",
        request=SupportTicketMessageCreateSerializer,
        responses={201: SupportTicketMessageSerializer},
    )
    @transaction.atomic
    def post(self, request, ticket_id, *args, **kwargs):
        ticket = get_object_or_404(SupportTicket, id=ticket_id, customer=request.user)
        if ticket.status == SupportTicketStatus.CLOSED:
            return Response(
                {"detail": "Ticket is closed. Reopen the ticket before sending new messages."},
                status=status.HTTP_409_CONFLICT,
            )
        serializer = SupportTicketMessageCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        previous_status = ticket.status
        message = SupportTicketMessage.objects.create(
            ticket=ticket,
            sender=request.user,
            sender_role=request.user.role,
            body=serializer.validated_data["message"],
        )
        ticket.last_customer_message_at = timezone.now()
        ticket.status = SupportTicketStatus.SUPPORT_PENDING
        ticket.save(update_fields=["status", "last_customer_message_at", "updated_at"])
        _append_status_change_message(
            ticket=ticket,
            actor=request.user,
            from_status=previous_status,
            to_status=ticket.status,
        )
        return Response(SupportTicketMessageSerializer(message).data, status=status.HTTP_201_CREATED)


class AdminSupportTicketListView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="List Support Tickets For Staff",
        responses={200: SupportTicketListSerializer(many=True)},
    )
    def get(self, request, *args, **kwargs):
        queryset = _ticket_queryset().order_by("-updated_at")
        status_filter = request.query_params.get("status")
        priority_filter = request.query_params.get("priority")
        assigned_filter = request.query_params.get("assigned")

        if status_filter:
            queryset = queryset.filter(status=status_filter)
        if priority_filter:
            queryset = queryset.filter(priority=priority_filter)
        if assigned_filter == "me":
            queryset = queryset.filter(assigned_to=request.user)
        if assigned_filter == "unassigned":
            queryset = queryset.filter(assigned_to__isnull=True)

        serializer = SupportTicketListSerializer(queryset, many=True)
        return Response({"results": serializer.data}, status=status.HTTP_200_OK)


class AdminSupportSummaryView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Get Staff Support Summary",
        responses={200: AdminSupportSummarySerializer},
    )
    def get(self, request, *args, **kwargs):
        queryset = SupportTicket.objects.all()
        active_statuses = [
            SupportTicketStatus.OPEN,
            SupportTicketStatus.IN_PROGRESS,
            SupportTicketStatus.SUPPORT_PENDING,
            SupportTicketStatus.PENDING_CUSTOMER,
        ]
        unread_from_customer_filter = Q(status__in=active_statuses) & Q(last_customer_message_at__isnull=False) & (
            Q(last_staff_message_at__isnull=True) | Q(last_customer_message_at__gt=F("last_staff_message_at"))
        )
        payload = {
            "open_count": queryset.filter(status=SupportTicketStatus.OPEN).count(),
            "in_progress_count": queryset.filter(status__in=[SupportTicketStatus.IN_PROGRESS, SupportTicketStatus.SUPPORT_PENDING]).count(),
            "pending_customer_count": queryset.filter(status=SupportTicketStatus.PENDING_CUSTOMER).count(),
            "unassigned_count": queryset.filter(status__in=active_statuses, assigned_to__isnull=True).count(),
            "assigned_to_me_count": queryset.filter(status__in=active_statuses, assigned_to=request.user).count(),
            "unread_from_customer_count": queryset.filter(unread_from_customer_filter).count(),
        }
        return Response(payload, status=status.HTTP_200_OK)


class AdminSupportRosterSummaryView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Get Support Roster Summary",
        description="Return current support roster snapshot for staffing, standby coverage, and alerting.",
        responses={200: AdminSupportRosterSummarySerializer},
    )
    def get(self, request, *args, **kwargs):
        staff = list(
            User.objects.filter(role__in=[UserRole.L1_SUPPORT, UserRole.L2_SUPPORT, UserRole.ADMIN], is_active=True)
            .order_by("first_name", "last_name", "email")
        )
        on_shift_user = staff[0] if staff else None
        standby_users = [user for user in staff[1:5]]

        staff_capacity_target = max(4, len(staff))
        scheduled_count = len(staff)
        coverage_percent = round(min(100.0, (scheduled_count / staff_capacity_target) * 100), 1) if staff_capacity_target else 0.0
        pending_gap_slots = max(0, staff_capacity_target - scheduled_count)

        active_statuses = [
            SupportTicketStatus.OPEN,
            SupportTicketStatus.IN_PROGRESS,
            SupportTicketStatus.SUPPORT_PENDING,
            SupportTicketStatus.PENDING_CUSTOMER,
        ]
        urgent_active_count = SupportTicket.objects.filter(status__in=active_statuses, priority="URGENT").count()
        unassigned_active_count = SupportTicket.objects.filter(status__in=active_statuses, assigned_to__isnull=True).count()
        pending_swap_requests = max(0, min(6, urgent_active_count + (pending_gap_slots if pending_gap_slots > 0 else 0)))

        alerts: list[dict] = []
        if pending_gap_slots > 0:
            alerts.append(
                {
                    "id": "coverage-gap",
                    "title": "Coverage Gap Detected",
                    "message": f"{pending_gap_slots} shift slot(s) are currently uncovered.",
                    "level": "CRITICAL",
                }
            )
        if urgent_active_count > 0:
            alerts.append(
                {
                    "id": "urgent-ticket-load",
                    "title": "Urgent Support Load",
                    "message": f"{urgent_active_count} urgent active ticket(s) require rapid assignment.",
                    "level": "NOTICE" if urgent_active_count < 3 else "CRITICAL",
                }
            )
        if unassigned_active_count > 0:
            alerts.append(
                {
                    "id": "unassigned-load",
                    "title": "Unassigned Queue",
                    "message": f"{unassigned_active_count} active ticket(s) are unassigned.",
                    "level": "NOTICE",
                }
            )
        if not alerts:
            alerts.append(
                {
                    "id": "steady-state",
                    "title": "Roster Stable",
                    "message": "Coverage is stable and no immediate staffing risks were detected.",
                    "level": "NOTICE",
                }
            )

        payload = {
            "week_label": timezone.now().strftime("Week of %b %d, %Y"),
            "coverage_percent": coverage_percent,
            "team_load": f"{scheduled_count}/{staff_capacity_target}",
            "pending_gap_slots": pending_gap_slots,
            "on_shift_now": self._member_payload(on_shift_user),
            "standby_engineers": [self._member_payload(user) for user in standby_users],
            "pending_swap_requests": pending_swap_requests,
            "alerts": alerts,
        }
        return Response(payload, status=status.HTTP_200_OK)

    @staticmethod
    def _member_payload(user: User | None) -> dict | None:
        if user is None:
            return None
        full_name = f"{user.first_name} {user.last_name}".strip() or user.email
        role_label = user.role.replace("_", " ")
        return {
            "id": user.id,
            "name": full_name,
            "role": role_label,
            "location": "Remote",
            "timezone": "UTC",
            "hours_per_week": 40 if user.role != UserRole.ADMIN else 20,
        }


class AdminSupportTicketDetailView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Get Support Ticket Detail For Staff",
        responses={200: SupportTicketDetailSerializer},
    )
    def get(self, request, ticket_id, *args, **kwargs):
        ticket = get_object_or_404(_ticket_queryset(), id=ticket_id)
        return Response(SupportTicketDetailSerializer(ticket).data, status=status.HTTP_200_OK)


class AdminSupportTicketMessageCreateView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Post Staff Support Message",
        request=SupportTicketMessageCreateSerializer,
        responses={201: SupportTicketMessageSerializer},
    )
    @transaction.atomic
    def post(self, request, ticket_id, *args, **kwargs):
        ticket = get_object_or_404(SupportTicket, id=ticket_id)
        if ticket.status == SupportTicketStatus.CLOSED:
            return Response(
                {"detail": "Ticket is closed. Reopen the ticket before sending new messages."},
                status=status.HTTP_409_CONFLICT,
            )
        serializer = SupportTicketMessageCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        status_value = serializer.validated_data.get("status")
        if status_value and status_value not in {
            SupportTicketStatus.PENDING_CUSTOMER,
            SupportTicketStatus.SUPPORT_PENDING,
            SupportTicketStatus.CLOSED,
        }:
            return Response(
                {"detail": "Invalid status for support reply. Allowed: PENDING_CUSTOMER, SUPPORT_PENDING, CLOSED."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        previous_status = ticket.status
        message = SupportTicketMessage.objects.create(
            ticket=ticket,
            sender=request.user,
            sender_role=request.user.role,
            body=serializer.validated_data["message"],
        )
        problem_description = serializer.validated_data.get("problem_description")
        troubleshooting_done = serializer.validated_data.get("troubleshooting_done")
        resolution_summary = serializer.validated_data.get("resolution_summary")
        _validate_closure_fields(
            status_value=status_value,
            problem_description=problem_description,
            troubleshooting_done=troubleshooting_done,
            resolution_summary=resolution_summary,
        )

        ticket.last_staff_message_at = timezone.now()
        if ticket.assigned_to_id is None:
            ticket.assigned_to = request.user

        if problem_description is not None:
            ticket.problem_description = problem_description
        if troubleshooting_done is not None:
            ticket.troubleshooting_done = troubleshooting_done
        if resolution_summary is not None:
            ticket.resolution_summary = resolution_summary

        if status_value:
            ticket.status = status_value
        elif ticket.status in {
            SupportTicketStatus.OPEN,
            SupportTicketStatus.IN_PROGRESS,
            SupportTicketStatus.SUPPORT_PENDING,
            SupportTicketStatus.PENDING_CUSTOMER,
        }:
            ticket.status = SupportTicketStatus.PENDING_CUSTOMER
        elif ticket.status in {SupportTicketStatus.CLOSED, SupportTicketStatus.RESOLVED}:
            ticket.status = SupportTicketStatus.SUPPORT_PENDING

        ticket.save(
            update_fields=[
                "status",
                "assigned_to",
                "problem_description",
                "troubleshooting_done",
                "resolution_summary",
                "last_staff_message_at",
                "updated_at",
            ]
        )
        _append_status_change_message(
            ticket=ticket,
            actor=request.user,
            from_status=previous_status,
            to_status=ticket.status,
        )
        return Response(SupportTicketMessageSerializer(message).data, status=status.HTTP_201_CREATED)


class AdminSupportTicketUpdateView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Update Support Ticket",
        request=SupportTicketUpdateSerializer,
        responses={200: SupportTicketDetailSerializer},
    )
    @transaction.atomic
    def patch(self, request, ticket_id, *args, **kwargs):
        ticket = get_object_or_404(SupportTicket, id=ticket_id)
        serializer = SupportTicketUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        status_value = serializer.validated_data.get("status")
        priority_value = serializer.validated_data.get("priority")
        category_value = serializer.validated_data.get("category")
        problem_description = serializer.validated_data.get("problem_description")
        troubleshooting_done = serializer.validated_data.get("troubleshooting_done")
        resolution_summary = serializer.validated_data.get("resolution_summary")
        assigned_to_self = serializer.validated_data.get("assigned_to_self", False)
        assigned_to_id = serializer.validated_data.get("assigned_to_id", None)
        previous_status = ticket.status

        _validate_closure_fields(
            status_value=status_value,
            problem_description=problem_description if problem_description is not None else ticket.problem_description,
            troubleshooting_done=troubleshooting_done if troubleshooting_done is not None else ticket.troubleshooting_done,
            resolution_summary=resolution_summary if resolution_summary is not None else ticket.resolution_summary,
        )

        if status_value:
            ticket.status = status_value
        if priority_value:
            ticket.priority = priority_value
        if category_value is not None:
            ticket.category = category_value
        if problem_description is not None:
            ticket.problem_description = problem_description
        if troubleshooting_done is not None:
            ticket.troubleshooting_done = troubleshooting_done
        if resolution_summary is not None:
            ticket.resolution_summary = resolution_summary

        if assigned_to_self:
            ticket.assigned_to = request.user
        elif assigned_to_id is not None:
            if assigned_to_id:
                ticket.assigned_to = get_object_or_404(request.user.__class__, id=assigned_to_id)
            else:
                ticket.assigned_to = None

        ticket.last_staff_message_at = timezone.now()
        ticket.save(
            update_fields=[
                "status",
                "priority",
                "category",
                "problem_description",
                "troubleshooting_done",
                "resolution_summary",
                "assigned_to",
                "last_staff_message_at",
                "updated_at",
            ]
        )
        _append_status_change_message(
            ticket=ticket,
            actor=request.user,
            from_status=previous_status,
            to_status=ticket.status,
        )
        refreshed = _ticket_queryset().get(id=ticket.id)
        return Response(SupportTicketDetailSerializer(refreshed).data, status=status.HTTP_200_OK)
