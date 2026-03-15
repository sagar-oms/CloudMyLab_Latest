from __future__ import annotations

import re

from django.db import transaction
from django.db.models import Count, F, OuterRef, Q, Subquery
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import (
    OpenApiParameter,
    OpenApiResponse,
    extend_schema,
    inline_serializer,
)
from rest_framework import serializers, status
from rest_framework.generics import ListAPIView
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.accounts.permissions import IsCustomer, IsStaffOrAdmin
from apps.orders.models import Order
from apps.support.models import (
    SupportCannedResponse,
    SupportTag,
    SupportTicket,
    SupportTicketMessage,
    SupportTicketPriority,
    SupportTicketStatus,
    SupportTicketSurvey,
)
from apps.support.serializers import (
    CustomLabRequestCreateSerializer,
    SupportCannedResponseCreateSerializer,
    SupportCannedResponseSerializer,
    SupportCannedResponseUpdateSerializer,
    SupportTagSerializer,
    SupportTicketCreateSerializer,
    SupportTicketDetailSerializer,
    SupportTicketListSerializer,
    SupportTicketMessageCreateSerializer,
    SupportTicketMessageSerializer,
    SupportTicketSurveySerializer,
    SupportTicketUpdateSerializer,
)

CUSTOM_LAB_REQUEST_CATEGORY = "CUSTOM_LAB_REQUEST"


def _notify_engineer(user, subject: str, message: str) -> None:
    """Send email notification to an engineer. Fails silently."""
    try:
        from django.conf import settings
        from django.core.mail import send_mail

        send_mail(
            subject=subject,
            message=message,
            from_email=getattr(settings, "DEFAULT_FROM_EMAIL", "noreply@cloudmylab.com"),
            recipient_list=[user.email],
            fail_silently=True,
        )
    except Exception:
        pass
def _ticket_queryset():
    latest_message_id = SupportTicketMessage.objects.filter(ticket_id=OuterRef("pk")).order_by("-created_at").values("id")[:1]
    return (
        SupportTicket.objects.select_related("customer", "assigned_to", "order")
        .prefetch_related("messages__sender", "tags")
        .annotate(message_count=Count("messages"), latest_message_id=Subquery(latest_message_id))
    )


def _build_custom_lab_message(*, customer: User, data: dict) -> str:
    customer_name = f"{customer.first_name} {customer.last_name}".strip() or customer.email
    technologies = ", ".join(data["specific_technologies"])
    team_size = data.get("team_size")
    additional_requirements = (data.get("additional_requirements") or "").strip() or "None provided."
    attachments = data.get("attachment_files", [])
    attachment_lines = [
        f"- {entry['name']} ({entry.get('mime_type') or 'unknown type'}"
        + (f", {entry['size_bytes']} bytes" if entry.get("size_bytes") else "")
        + ")"
        for entry in attachments
    ]
    attachment_section = "\n".join(attachment_lines) if attachment_lines else "None attached."
    return (
        "[CUSTOM_LAB_REQUEST]\n"
        f"Customer: {customer_name}\n"
        f"Customer email: {customer.email}\n"
        f"Customer contact: {customer.phone or 'Not provided'}\n"
        f"Customer timezone: {customer.timezone or 'UTC'}\n"
        f"Lab objective: {data['lab_objective']}\n"
        f"Estimated node count: {data['estimated_node_count']}\n"
        f"Requested technologies: {technologies}\n"
        f"Team size: {team_size if team_size is not None else 'Not specified'}\n"
        f"Estimated duration: {data['estimated_duration']}\n"
        f"Additional requirements: {additional_requirements}\n"
        "Attachment metadata:\n"
        f"{attachment_section}"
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
        "online_count": serializers.IntegerField(),
        "active_shift_covered_live": serializers.BooleanField(),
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


class CustomerCustomLabRequestCreateView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Support"],
        summary="Submit Custom Lab Request",
        request=CustomLabRequestCreateSerializer,
        responses={201: SupportTicketDetailSerializer, 400: OpenApiResponse(description="Validation error")},
    )
    @transaction.atomic
    def post(self, request, *args, **kwargs):
        serializer = CustomLabRequestCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        validated = serializer.validated_data
        ticket = SupportTicket.objects.create(
            customer=request.user,
            subject=f"Custom Lab Request: {validated['lab_objective']}",
            category=CUSTOM_LAB_REQUEST_CATEGORY,
            priority=SupportTicketPriority.HIGH,
            status=SupportTicketStatus.OPEN,
            last_customer_message_at=timezone.now(),
        )
        SupportTicketMessage.objects.create(
            ticket=ticket,
            sender=request.user,
            sender_role=request.user.role,
            body=_build_custom_lab_message(customer=request.user, data=validated),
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
        # Filter internal messages for customer view
        visible_messages = ticket.messages.filter(is_internal=False)
        serializer = SupportTicketDetailSerializer(ticket)
        data = serializer.data
        # Replace messages with filtered ones
        data['messages'] = SupportTicketMessageSerializer(visible_messages, many=True).data
        return Response(data, status=status.HTTP_200_OK)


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


class CustomerSupportSurveyView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Support"],
        summary="Get Customer Support Ticket Survey",
        responses={200: SupportTicketSurveySerializer, 404: OpenApiResponse(description="Not found")},
    )
    def get(self, request, ticket_id, *args, **kwargs):
        ticket = get_object_or_404(SupportTicket, id=ticket_id, customer=request.user)
        survey = get_object_or_404(SupportTicketSurvey, ticket=ticket)
        serializer = SupportTicketSurveySerializer(survey)
        return Response(serializer.data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Support"],
        summary="Submit Customer Support Ticket Survey",
        request=SupportTicketSurveySerializer,
        responses={200: SupportTicketSurveySerializer},
    )
    def post(self, request, ticket_id, *args, **kwargs):
        ticket = get_object_or_404(SupportTicket, id=ticket_id, customer=request.user)
        survey = get_object_or_404(SupportTicketSurvey, ticket=ticket)
        serializer = SupportTicketSurveySerializer(survey, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save(responded_at=timezone.now())
        return Response(serializer.data, status=status.HTTP_200_OK)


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
        is_internal = request.data.get("is_internal", False)
        message = SupportTicketMessage.objects.create(
            ticket=ticket,
            sender=request.user,
            sender_role=request.user.role,
            body=serializer.validated_data["message"],
            is_internal=is_internal,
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
        if not ticket.first_response_at:
            ticket.first_response_at = timezone.now()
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
                "first_response_at",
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
        tags = serializer.validated_data.get("tags")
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

        if tags is not None:
            ticket.tags.set(tags)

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


class AdminSupportTagListCreateView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="List Support Tags",
        responses={200: SupportTagSerializer(many=True)},
    )
    def get(self, request, *args, **kwargs):
        tags = SupportTag.objects.all().order_by("name")
        serializer = SupportTagSerializer(tags, many=True)
        return Response({"results": serializer.data}, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Admin"],
        summary="Create Support Tag",
        request=SupportTagSerializer,
        responses={201: SupportTagSerializer, 400: OpenApiResponse(description="Validation error")},
    )
    def post(self, request, *args, **kwargs):
        serializer = SupportTagSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        tag = serializer.save()
        return Response(SupportTagSerializer(tag).data, status=status.HTTP_201_CREATED)


class AdminSupportTagDetailView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Update Support Tag",
        request=SupportTagSerializer,
        responses={200: SupportTagSerializer, 404: OpenApiResponse(description="Not found")},
    )
    def patch(self, request, tag_id, *args, **kwargs):
        tag = get_object_or_404(SupportTag, id=tag_id)
        serializer = SupportTagSerializer(tag, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        tag = serializer.save()
        return Response(SupportTagSerializer(tag).data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Admin"],
        summary="Delete Support Tag",
        responses={204: OpenApiResponse(description="Deleted"), 404: OpenApiResponse(description="Not found")},
    )
    def delete(self, request, tag_id, *args, **kwargs):
        tag = get_object_or_404(SupportTag, id=tag_id)
        tag.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class AdminCannedResponseListView(ListAPIView):
    queryset = SupportCannedResponse.objects.filter(is_active=True)
    serializer_class = SupportCannedResponseSerializer
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="List Canned Responses",
        responses={200: SupportCannedResponseSerializer(many=True)},
    )
    def get(self, request, *args, **kwargs):
        return super().get(request, *args, **kwargs)


class AdminCannedResponseListCreateView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="List Support Templates",
        description="List all support canned response templates. By default only returns active templates. Use include_inactive=true to include inactive templates.",
        parameters=[
            OpenApiParameter(name="include_inactive", description="Include inactive templates", type=bool, required=False),
        ],
        responses={200: SupportCannedResponseSerializer(many=True)},
    )
    def get(self, request, *args, **kwargs):
        include_inactive = request.query_params.get("include_inactive", "false").lower() == "true"
        if include_inactive:
            templates = SupportCannedResponse.objects.all().order_by("category", "title")
        else:
            templates = SupportCannedResponse.objects.filter(is_active=True).order_by("category", "title")
        serializer = SupportCannedResponseSerializer(templates, many=True)
        return Response({"results": serializer.data}, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Admin"],
        summary="Create Support Template",
        description="Create a new support canned response template.",
        request=SupportCannedResponseCreateSerializer,
        responses={
            201: SupportCannedResponseSerializer,
            400: OpenApiResponse(description="Validation error"),
        },
    )
    def post(self, request, *args, **kwargs):
        serializer = SupportCannedResponseCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            template = serializer.save()
        except Exception:
            return Response(
                {"detail": "Slug must be unique"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        response_serializer = SupportCannedResponseSerializer(template)
        return Response(response_serializer.data, status=status.HTTP_201_CREATED)


class AdminCannedResponseDetailView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @staticmethod
    def _get_template(template_id):
        return get_object_or_404(SupportCannedResponse, id=template_id)

    @extend_schema(
        tags=["Admin"],
        summary="Update Support Template",
        description="Partially update a support canned response template.",
        request=SupportCannedResponseUpdateSerializer,
        responses={
            200: SupportCannedResponseSerializer,
            400: OpenApiResponse(description="Validation error"),
        },
    )
    def patch(self, request, template_id, *args, **kwargs):
        template = self._get_template(template_id)
        serializer = SupportCannedResponseUpdateSerializer(template, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)

        for field, value in serializer.validated_data.items():
            setattr(template, field, value)
        template.save()

        response_serializer = SupportCannedResponseSerializer(template)
        return Response(response_serializer.data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Admin"],
        summary="Delete Support Template",
        description="Delete a support canned response template.",
        responses={204: OpenApiResponse(description="Deleted successfully")},
    )
    def delete(self, request, template_id, *args, **kwargs):
        template = self._get_template(template_id)
        template.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
