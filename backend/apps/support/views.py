from __future__ import annotations

import re
from datetime import date, timedelta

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

from apps.accounts.models import User, UserRole
from apps.accounts.permissions import IsCustomer, IsStaffOrAdmin
from apps.orders.models import Order
from apps.support.models import (
    SupportCannedResponse,
    SupportEngineerProfile,
    SupportRosterAssignment,
    SupportRosterPresenceStatus,
    SupportShiftConfig,
    SupportShiftKey,
    SupportShiftStatus,
    SupportSwapRequest,
    SupportSwapRequestStatus,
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
    SupportEngineerCreateSerializer,
    SupportEngineerSerializer,
    SupportEngineerUpdateSerializer,
    SupportRosterAssignmentSerializer,
    SupportRosterAssignmentTransferSerializer,
    SupportRosterBootstrapSerializer,
    SupportRosterBulkAssignmentSerializer,
    SupportRosterGeneratePlanSerializer,
    SupportRosterPresenceStatusSerializer,
    SupportRosterPresenceUpdateSerializer,
    SupportShiftConfigBulkUpdateSerializer,
    SupportShiftConfigSerializer,
    SupportSwapRequestCreateSerializer,
    SupportSwapRequestSerializer,
    SupportSwapRequestUpdateSerializer,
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
SHIFT_ORDER = [SupportShiftKey.MORNING, SupportShiftKey.AFTERNOON, SupportShiftKey.NIGHT]
SHIFT_DEFAULTS = {
    SupportShiftKey.MORNING: {"label": "Morning", "start": "06:00", "end": "14:00", "sort_order": 0, "tone": "blue"},
    SupportShiftKey.AFTERNOON: {"label": "Afternoon", "start": "14:00", "end": "22:00", "sort_order": 1, "tone": "teal"},
    SupportShiftKey.NIGHT: {"label": "Night", "start": "22:00", "end": "06:00", "sort_order": 2, "tone": "violet"},
}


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


def _start_of_week(value: date) -> date:
    return value - timedelta(days=value.weekday())


def _parse_week_start(raw: str | None) -> date:
    if raw:
        try:
            parsed = date.fromisoformat(raw)
            return _start_of_week(parsed)
        except ValueError as exc:
            raise serializers.ValidationError({"week_start": "Invalid date. Use YYYY-MM-DD."}) from exc
    return _start_of_week(timezone.localdate())


def _ensure_shift_configs() -> None:
    for shift_key in SHIFT_ORDER:
        defaults = SHIFT_DEFAULTS[shift_key]
        SupportShiftConfig.objects.get_or_create(
            shift_key=shift_key,
            defaults={
                "label": defaults["label"],
                "start_time": defaults["start"],
                "end_time": defaults["end"],
                "sort_order": defaults["sort_order"],
                "tone": defaults["tone"],
                "is_active": True,
            },
        )


def _shift_config_map() -> dict[str, SupportShiftConfig]:
    _ensure_shift_configs()
    rows = SupportShiftConfig.objects.all()
    mapping = {row.shift_key: row for row in rows}
    for shift_key in SHIFT_ORDER:
        if shift_key not in mapping:
            defaults = SHIFT_DEFAULTS[shift_key]
            mapping[shift_key] = SupportShiftConfig.objects.create(
                shift_key=shift_key,
                label=defaults["label"],
                start_time=defaults["start"],
                end_time=defaults["end"],
                sort_order=defaults["sort_order"],
                tone=defaults["tone"],
                is_active=True,
            )
    return mapping


def _format_hh_mm(value) -> str:
    return value.strftime("%H:%M")


def _shift_time_range(config: SupportShiftConfig) -> str:
    return f"{_format_hh_mm(config.start_time)} - {_format_hh_mm(config.end_time)}"


def _staff_roster_queryset():
    return (
        User.objects.filter(role__in=[UserRole.L1_SUPPORT, UserRole.L2_SUPPORT, UserRole.ADMIN], is_active=True)
        .filter(Q(support_engineer_profile__isnull=True) | Q(support_engineer_profile__is_roster_active=True))
        .select_related("support_engineer_profile")
        .order_by("email")
    )


def _engineer_profile(user: User) -> SupportEngineerProfile | None:
    try:
        return user.support_engineer_profile
    except SupportEngineerProfile.DoesNotExist:
        return None


def _can_manage_roster(user: User) -> bool:
    if user.role == UserRole.ADMIN:
        return True
    profile = _engineer_profile(user)
    return bool(profile and profile.can_manage_roster)


def _current_active_slot(config_map: dict[str, SupportShiftConfig]) -> tuple[int, str]:
    now = timezone.localtime(timezone.now())
    day_index = now.weekday()
    minute_of_day = now.hour * 60 + now.minute

    for shift_key in SHIFT_ORDER:
        config = config_map[shift_key]
        start = config.start_time.hour * 60 + config.start_time.minute
        end = config.end_time.hour * 60 + config.end_time.minute

        if start == end:
            return day_index, shift_key
        if start < end and start <= minute_of_day < end:
            return day_index, shift_key
        if start > end:
            if minute_of_day >= start:
                return day_index, shift_key
            if minute_of_day < end:
                return (day_index - 1) % 7, shift_key
    return day_index, SHIFT_ORDER[0]


def _ensure_roster_assignments(week_start: date):
    _shift_configs = _shift_config_map()
    assignments = (
        SupportRosterAssignment.objects.filter(week_start=week_start)
        .select_related("engineer", "engineer__support_engineer_profile", "presence_status", "presence_status__engineer")
        .order_by("day_index", "shift_key")
    )
    if assignments.count() < len(SHIFT_ORDER) * 7:
        staff = list(_staff_roster_queryset())
        existing = {(entry.day_index, entry.shift_key) for entry in assignments}
        for day_index in range(7):
            for shift_position, shift_key in enumerate(SHIFT_ORDER):
                slot = (day_index, shift_key)
                if slot in existing:
                    continue
                engineer = None
                status_value = SupportShiftStatus.GAP
                if staff:
                    slot_index = (day_index * len(SHIFT_ORDER)) + shift_position
                    engineer = staff[slot_index % len(staff)]
                    status_value = SupportShiftStatus.CONFIRMED
                SupportRosterAssignment.objects.create(
                    week_start=week_start,
                    day_index=day_index,
                    shift_key=shift_key,
                    engineer=engineer,
                    status=status_value,
                )
        assignments = (
            SupportRosterAssignment.objects.filter(week_start=week_start)
            .select_related("engineer", "engineer__support_engineer_profile", "presence_status", "presence_status__engineer")
            .order_by("day_index", "shift_key")
        )

    active_day, active_shift = _current_active_slot(_shift_configs)
    now_week_start = _start_of_week(timezone.localdate())
    for assignment in assignments:
        desired = assignment.status
        if assignment.engineer_id is None:
            desired = SupportShiftStatus.GAP
        elif week_start == now_week_start and assignment.day_index == active_day and assignment.shift_key == active_shift:
            desired = SupportShiftStatus.ACTIVE
        elif assignment.status == SupportShiftStatus.ACTIVE:
            desired = SupportShiftStatus.CONFIRMED
        elif assignment.status not in {SupportShiftStatus.PENDING, SupportShiftStatus.GAP}:
            desired = SupportShiftStatus.CONFIRMED
        if desired != assignment.status:
            assignment.status = desired
            assignment.save(update_fields=["status", "updated_at"])
    return (
        SupportRosterAssignment.objects.filter(week_start=week_start)
        .select_related("engineer", "engineer__support_engineer_profile", "presence_status", "presence_status__engineer")
        .order_by("day_index", "shift_key")
    )


def _timeline_segments_for_engineers(assignments, engineer_rows: list[dict], config_map: dict[str, SupportShiftConfig]):
    segments: list[dict] = []
    by_engineer: dict[str, dict[str, list[int]]] = {}
    for assignment in assignments:
        if assignment.engineer_id is None:
            continue
        key = str(assignment.engineer_id)
        by_engineer.setdefault(key, {}).setdefault(assignment.shift_key, []).append(assignment.day_index)

    segment_index = 0
    for engineer in engineer_rows:
        engineer_id = str(engineer["id"])
        shift_map = by_engineer.get(engineer_id, {})
        for shift_key in SHIFT_ORDER:
            days = sorted(shift_map.get(shift_key, []))
            if not days:
                continue
            start = days[0]
            end = days[0]
            for day_value in days[1:]:
                if day_value == end + 1:
                    end = day_value
                    continue
                segment_index += 1
                segments.append(
                    {
                        "id": f"eng-{segment_index}",
                        "row_key": engineer_id,
                        "start_day": start,
                        "end_day": end,
                        "label": f"{config_map[shift_key].label} Shift · {_shift_time_range(config_map[shift_key])}",
                        "tone": config_map[shift_key].tone,
                    }
                )
                start = day_value
                end = day_value
            segment_index += 1
            segments.append(
                {
                    "id": f"eng-{segment_index}",
                    "row_key": engineer_id,
                    "start_day": start,
                    "end_day": end,
                    "label": f"{config_map[shift_key].label} Shift · {_shift_time_range(config_map[shift_key])}",
                    "tone": config_map[shift_key].tone,
                }
            )
    return segments


def _timeline_segments_for_shifts(assignments, config_map: dict[str, SupportShiftConfig]):
    segments: list[dict] = []
    segment_index = 0
    for shift_key in SHIFT_ORDER:
        shift_rows = [entry for entry in assignments if entry.shift_key == shift_key]
        if not shift_rows:
            continue
        start = None
        current_engineer = None
        current_status = None
        previous_day = None
        for row in shift_rows:
            if start is None:
                start = row.day_index
                previous_day = row.day_index
                current_engineer = row.engineer
                current_status = row.status
                continue
            same_engineer = (current_engineer.id if current_engineer else None) == (row.engineer.id if row.engineer else None)
            contiguous = row.day_index == (previous_day or 0) + 1
            if same_engineer and row.status == current_status and contiguous:
                previous_day = row.day_index
                continue

            segment_index += 1
            label_name = (
                f"{current_engineer.first_name} {current_engineer.last_name}".strip()
                if current_engineer
                else "Unassigned"
            )
            segments.append(
                {
                    "id": f"shift-{segment_index}",
                    "row_key": shift_key,
                    "start_day": start,
                    "end_day": previous_day,
                    "label": f"{label_name} · {_status_label(current_status)}",
                    "tone": "amber" if current_status in {SupportShiftStatus.PENDING, SupportShiftStatus.GAP} else config_map[shift_key].tone,
                }
            )

            start = row.day_index
            previous_day = row.day_index
            current_engineer = row.engineer
            current_status = row.status

        if start is not None:
            segment_index += 1
            label_name = (
                f"{current_engineer.first_name} {current_engineer.last_name}".strip()
                if current_engineer
                else "Unassigned"
            )
            segments.append(
                {
                    "id": f"shift-{segment_index}",
                    "row_key": shift_key,
                    "start_day": start,
                    "end_day": previous_day,
                    "label": f"{label_name} · {_status_label(current_status)}",
                    "tone": "amber" if current_status in {SupportShiftStatus.PENDING, SupportShiftStatus.GAP} else config_map[shift_key].tone,
                }
            )
    return segments


def _build_schedule_payload(week_start: date) -> dict:
    week_end = week_start + timedelta(days=6)
    config_map = _shift_config_map()
    assignments = list(_ensure_roster_assignments(week_start))
    assignment_payload = SupportRosterAssignmentSerializer(assignments, many=True).data

    engineers = list(_staff_roster_queryset())
    engineer_rows = []
    for user in engineers:
        profile = _engineer_profile(user)
        engineer_rows.append(
            {
                "id": user.id,
                "name": f"{user.first_name} {user.last_name}".strip() or user.email,
                "role": user.role,
                "hours_per_week": profile.hours_per_week if profile else (40 if user.role != UserRole.ADMIN else 20),
            }
        )
    shift_rows = [
        {"key": key, "label": config_map[key].label, "time_range": _shift_time_range(config_map[key])}
        for key in SHIFT_ORDER
    ]
    total_slots = len(SHIFT_ORDER) * 7
    filled_slots = len([entry for entry in assignments if entry.engineer_id])
    pending_gap_slots = len([entry for entry in assignments if entry.engineer_id is None])
    coverage_percent = round((filled_slots / total_slots) * 100, 1) if total_slots else 0.0

    return {
        "week_start": week_start.isoformat(),
        "week_end": week_end.isoformat(),
        "shift_rows": shift_rows,
        "engineer_rows": engineer_rows,
        "assignments": assignment_payload,
        "timeline_by_engineer": _timeline_segments_for_engineers(assignments, engineer_rows, config_map),
        "timeline_by_shift": _timeline_segments_for_shifts(assignments, config_map),
        "coverage_percent": coverage_percent,
        "team_load": f"{filled_slots}/{total_slots}",
        "pending_gap_slots": pending_gap_slots,
    }


def _generate_roster_plan(*, week_start: date, engineer_ids: list[str] | None = None) -> None:
    roster_staff = _staff_roster_queryset()
    if engineer_ids:
        roster_staff = roster_staff.filter(id__in=engineer_ids)
    staff = list(roster_staff)
    if not staff:
        raise serializers.ValidationError({"engineer_ids": "No active support engineers available for scheduling."})

    assignments = list(_ensure_roster_assignments(week_start))
    staff_count = len(staff)
    for index, assignment in enumerate(assignments):
        assigned = staff[index % staff_count]
        assignment.engineer = assigned
        assignment.status = SupportShiftStatus.CONFIRMED
        assignment.save(update_fields=["engineer", "status", "updated_at"])
    _ensure_roster_assignments(week_start)


def _can_update_presence(*, actor: User, assignment: SupportRosterAssignment) -> bool:
    if assignment.engineer_id is None:
        return _can_manage_roster(actor)
    if actor.role == UserRole.ADMIN or assignment.engineer_id == actor.id:
        return True
    return _can_manage_roster(actor)


def _presence_summary_payload(week_start: date) -> dict:
    week_end = week_start + timedelta(days=6)
    rows = (
        SupportRosterPresenceStatus.objects.select_related("assignment", "engineer")
        .filter(assignment__week_start=week_start)
        .order_by("-updated_at")
    )
    online_rows = [row for row in rows if row.is_online]
    payload_rows = SupportRosterPresenceStatusSerializer(online_rows, many=True).data

    active_day, active_shift = _current_active_slot(_shift_config_map())
    active_assignment = (
        SupportRosterAssignment.objects.select_related("engineer", "presence_status")
        .filter(week_start=week_start, day_index=active_day, shift_key=active_shift)
        .first()
    )
    active_presence = None
    if active_assignment is not None:
        try:
            active_presence = active_assignment.presence_status
        except SupportRosterPresenceStatus.DoesNotExist:
            active_presence = None
    active_shift_covered_live = bool(active_assignment and active_assignment.engineer_id and active_presence and active_presence.is_online)
    return {
        "week_start": week_start.isoformat(),
        "week_end": week_end.isoformat(),
        "online_count": len(payload_rows),
        "active_shift_covered_live": active_shift_covered_live,
        "online_now": payload_rows,
    }


def _name_to_identity(raw_name: str) -> tuple[str, str, str]:
    clean = re.sub(r"\s+", " ", raw_name).strip()
    if not clean:
        raise serializers.ValidationError({"engineers": "Engineer names cannot be empty."})
    parts = clean.split(" ")
    first_name = parts[0]
    last_name = " ".join(parts[1:]) if len(parts) > 1 else "Support"
    email_local = re.sub(r"[^a-z0-9]+", ".", clean.lower()).strip(".")
    if not email_local:
        email_local = "support.engineer"
    return first_name, last_name, f"{email_local}@cloudmylab.support"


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


class AdminSupportRosterSummaryView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Get Support Roster Summary",
        description="Return current support roster snapshot for staffing, standby coverage, and alerting.",
        responses={200: AdminSupportRosterSummarySerializer},
    )
    def get(self, request, *args, **kwargs):
        staff = list(_staff_roster_queryset())
        week_start = _start_of_week(timezone.localdate())
        week_assignments = list(_ensure_roster_assignments(week_start))
        presence_payload = _presence_summary_payload(week_start)
        on_shift_assignment = next((entry for entry in week_assignments if entry.status == SupportShiftStatus.ACTIVE and entry.engineer_id), None)
        on_shift_user = on_shift_assignment.engineer if on_shift_assignment else (staff[0] if staff else None)
        standby_users = [user for user in staff if on_shift_user is None or user.id != on_shift_user.id][:4]

        total_slots = len(SHIFT_ORDER) * 7
        filled_slots = len([entry for entry in week_assignments if entry.engineer_id])
        coverage_percent = round((filled_slots / total_slots) * 100, 1) if total_slots else 0.0
        pending_gap_slots = len([entry for entry in week_assignments if entry.engineer_id is None])
        team_load = f"{filled_slots}/{total_slots}"

        active_statuses = [
            SupportTicketStatus.OPEN,
            SupportTicketStatus.IN_PROGRESS,
            SupportTicketStatus.SUPPORT_PENDING,
            SupportTicketStatus.PENDING_CUSTOMER,
        ]
        urgent_active_count = SupportTicket.objects.filter(status__in=active_statuses, priority="URGENT").count()
        unassigned_active_count = SupportTicket.objects.filter(status__in=active_statuses, assigned_to__isnull=True).count()
        pending_swap_requests = SupportSwapRequest.objects.filter(
            status__in=[SupportSwapRequestStatus.NEW, SupportSwapRequestStatus.REVIEW]
        ).count()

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
        if not presence_payload["active_shift_covered_live"]:
            alerts.append(
                {
                    "id": "active-shift-offline",
                    "title": "Live Presence Mismatch",
                    "message": "Scheduled active shift engineer is not marked online. Confirm last-minute handoff.",
                    "level": "CRITICAL",
                }
            )

        payload = {
            "week_label": timezone.now().strftime("Week of %b %d, %Y"),
            "coverage_percent": coverage_percent,
            "team_load": team_load,
            "pending_gap_slots": pending_gap_slots,
            "online_count": presence_payload["online_count"],
            "active_shift_covered_live": presence_payload["active_shift_covered_live"],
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
        profile = _engineer_profile(user)
        full_name = f"{user.first_name} {user.last_name}".strip() or user.email
        return {
            "id": user.id,
            "name": full_name,
            "role": user.role,
            "location": profile.location if profile else "Remote",
            "timezone": profile.timezone if profile else (user.timezone or "UTC"),
            "hours_per_week": profile.hours_per_week if profile else (40 if user.role != UserRole.ADMIN else 20),
        }


class AdminSupportRosterScheduleView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Get Support Roster Schedule",
        description="Return live roster assignments, coverage metrics, and timeline segments for a week.",
    )
    def get(self, request, *args, **kwargs):
        week_start = _parse_week_start(request.query_params.get("week_start"))
        return Response(_build_schedule_payload(week_start), status=status.HTTP_200_OK)


class AdminSupportRosterPresenceView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Get live support engineer presence for roster week",
    )
    def get(self, request, *args, **kwargs):
        week_start = _parse_week_start(request.query_params.get("week_start"))
        return Response(_presence_summary_payload(week_start), status=status.HTTP_200_OK)


class AdminSupportRosterPresenceCheckInView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Mark support engineer online for assigned shift",
        request=SupportRosterPresenceUpdateSerializer,
        responses={200: SupportRosterPresenceStatusSerializer},
    )
    @transaction.atomic
    def post(self, request, *args, **kwargs):
        serializer = SupportRosterPresenceUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        assignment = get_object_or_404(SupportRosterAssignment.objects.select_related("engineer"), id=serializer.validated_data["assignment_id"])
        if not _can_update_presence(actor=request.user, assignment=assignment):
            return Response({"detail": "Only assigned engineer or roster manager can update this presence."}, status=status.HTTP_403_FORBIDDEN)
        if assignment.engineer_id is None:
            return Response({"detail": "Cannot check in an unassigned shift slot."}, status=status.HTTP_400_BAD_REQUEST)

        presence, _ = SupportRosterPresenceStatus.objects.get_or_create(
            assignment=assignment,
            defaults={"engineer": assignment.engineer},
        )
        presence.engineer = assignment.engineer
        presence.is_online = True
        presence.last_check_in_at = timezone.now()
        presence.note = serializer.validated_data.get("note", "")
        presence.updated_by = request.user
        presence.save(update_fields=["engineer", "is_online", "last_check_in_at", "note", "updated_by", "updated_at"])
        return Response(SupportRosterPresenceStatusSerializer(presence).data, status=status.HTTP_200_OK)


class AdminSupportRosterPresenceCheckOutView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Mark support engineer offline for assigned shift",
        request=SupportRosterPresenceUpdateSerializer,
        responses={200: SupportRosterPresenceStatusSerializer},
    )
    @transaction.atomic
    def post(self, request, *args, **kwargs):
        serializer = SupportRosterPresenceUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        assignment = get_object_or_404(SupportRosterAssignment.objects.select_related("engineer"), id=serializer.validated_data["assignment_id"])
        if not _can_update_presence(actor=request.user, assignment=assignment):
            return Response({"detail": "Only assigned engineer or roster manager can update this presence."}, status=status.HTTP_403_FORBIDDEN)

        presence, _ = SupportRosterPresenceStatus.objects.get_or_create(
            assignment=assignment,
            defaults={"engineer": assignment.engineer},
        )
        presence.engineer = assignment.engineer
        presence.is_online = False
        presence.last_check_out_at = timezone.now()
        presence.note = serializer.validated_data.get("note", "")
        presence.updated_by = request.user
        presence.save(update_fields=["engineer", "is_online", "last_check_out_at", "note", "updated_by", "updated_at"])
        return Response(SupportRosterPresenceStatusSerializer(presence).data, status=status.HTTP_200_OK)


class AdminSupportRosterEngineerListCreateView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="List support engineers for roster management",
        responses={200: SupportEngineerSerializer(many=True)},
    )
    def get(self, request, *args, **kwargs):
        staff = list(_staff_roster_queryset())
        for user in staff:
            SupportEngineerProfile.objects.get_or_create(
                user=user,
                defaults={
                    "title": "Support Engineer",
                    "location": "Remote",
                    "timezone": user.timezone or "UTC",
                    "hours_per_week": 40 if user.role != UserRole.ADMIN else 20,
                    "can_manage_roster": user.role == UserRole.ADMIN,
                    "is_roster_active": True,
                },
            )
        return Response({"results": SupportEngineerSerializer(staff, many=True).data}, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Admin"],
        summary="Create or register support engineer profile",
        request=SupportEngineerCreateSerializer,
        responses={201: SupportEngineerSerializer},
    )
    @transaction.atomic
    def post(self, request, *args, **kwargs):
        if not _can_manage_roster(request.user):
            return Response({"detail": "Only admins or designated roster managers can manage roster profiles."}, status=status.HTTP_403_FORBIDDEN)

        serializer = SupportEngineerCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        validated = serializer.validated_data

        user, created = User.objects.get_or_create(
            email=validated["email"].lower(),
            defaults={
                "first_name": validated["first_name"],
                "last_name": validated["last_name"],
                "role": validated["role"],
                "is_active": validated.get("is_active", True),
                "email_verified": True,
                "is_staff": True,
            },
        )
        if created:
            user.set_unusable_password()
        user.first_name = validated["first_name"]
        user.last_name = validated["last_name"]
        user.role = validated["role"]
        user.is_active = validated.get("is_active", True)
        user.is_staff = True
        user.timezone = validated.get("timezone", user.timezone or "UTC")
        user.save(
            update_fields=[
                "first_name",
                "last_name",
                "role",
                "is_active",
                "is_staff",
                "timezone",
                "password",
                "updated_at",
            ]
        )

        SupportEngineerProfile.objects.update_or_create(
            user=user,
            defaults={
                "title": validated.get("title", "Support Engineer"),
                "location": validated.get("location", "Remote"),
                "timezone": validated.get("timezone", user.timezone or "UTC"),
                "hours_per_week": validated.get("hours_per_week", 40 if user.role != UserRole.ADMIN else 20),
                "can_manage_roster": validated.get("can_manage_roster", False),
                "is_roster_active": validated.get("is_roster_active", True),
            },
        )
        user.refresh_from_db()
        return Response(SupportEngineerSerializer(user).data, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


class AdminSupportRosterEngineerDetailView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Update support engineer profile for roster",
        request=SupportEngineerUpdateSerializer,
        responses={200: SupportEngineerSerializer},
    )
    @transaction.atomic
    def patch(self, request, engineer_id, *args, **kwargs):
        if not _can_manage_roster(request.user):
            return Response({"detail": "Only admins or designated roster managers can manage roster profiles."}, status=status.HTTP_403_FORBIDDEN)

        user = get_object_or_404(User.objects.select_related("support_engineer_profile"), id=engineer_id)
        if user.role not in {UserRole.L1_SUPPORT, UserRole.L2_SUPPORT, UserRole.ADMIN}:
            return Response({"detail": "Only support/admin users can be managed in roster."}, status=status.HTTP_400_BAD_REQUEST)

        serializer = SupportEngineerUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        validated = serializer.validated_data

        for field in ["first_name", "last_name", "role", "is_active"]:
            if field in validated:
                setattr(user, field, validated[field])
        if "timezone" in validated:
            user.timezone = validated["timezone"]
        user.is_staff = True
        user.save(update_fields=["first_name", "last_name", "role", "is_active", "timezone", "is_staff", "updated_at"])

        profile_updates = {}
        for field in ["title", "location", "timezone", "hours_per_week", "can_manage_roster", "is_roster_active"]:
            if field in validated:
                profile_updates[field] = validated[field]
        if profile_updates:
            SupportEngineerProfile.objects.update_or_create(
                user=user,
                defaults=profile_updates,
            )

        user.refresh_from_db()
        return Response(SupportEngineerSerializer(user).data, status=status.HTTP_200_OK)


class AdminSupportRosterShiftConfigView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="List support shift timings",
        responses={200: SupportShiftConfigSerializer(many=True)},
    )
    def get(self, request, *args, **kwargs):
        config_map = _shift_config_map()
        rows = [config_map[key] for key in SHIFT_ORDER]
        return Response({"results": SupportShiftConfigSerializer(rows, many=True).data}, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Admin"],
        summary="Update support shift timings",
        request=SupportShiftConfigBulkUpdateSerializer,
        responses={200: SupportShiftConfigSerializer(many=True)},
    )
    @transaction.atomic
    def put(self, request, *args, **kwargs):
        if not _can_manage_roster(request.user):
            return Response({"detail": "Only admins or designated roster managers can manage shifts."}, status=status.HTTP_403_FORBIDDEN)

        serializer = SupportShiftConfigBulkUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        for shift in serializer.validated_data["shifts"]:
            SupportShiftConfig.objects.update_or_create(
                shift_key=shift["shift_key"],
                defaults={
                    "label": shift["label"],
                    "start_time": shift["start_time"],
                    "end_time": shift["end_time"],
                    "sort_order": shift.get("sort_order", SHIFT_DEFAULTS[shift["shift_key"]]["sort_order"]),
                    "is_active": shift.get("is_active", True),
                    "tone": shift.get("tone", SHIFT_DEFAULTS[shift["shift_key"]]["tone"]),
                },
            )
        rows = [_shift_config_map()[key] for key in SHIFT_ORDER]
        return Response({"results": SupportShiftConfigSerializer(rows, many=True).data}, status=status.HTTP_200_OK)


class AdminSupportRosterPlanBootstrapView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Bootstrap support engineers for roster planning",
        request=SupportRosterBootstrapSerializer,
    )
    @transaction.atomic
    def post(self, request, *args, **kwargs):
        if not _can_manage_roster(request.user):
            return Response({"detail": "Only admins or designated roster managers can bootstrap roster users."}, status=status.HTTP_403_FORBIDDEN)

        serializer = SupportRosterBootstrapSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        count = 0
        for full_name in serializer.validated_data["engineers"]:
            first_name, last_name, email = _name_to_identity(full_name)
            user, created = User.objects.get_or_create(
                email=email,
                defaults={
                    "first_name": first_name,
                    "last_name": last_name,
                    "role": UserRole.L1_SUPPORT,
                    "is_active": True,
                    "is_staff": True,
                    "email_verified": True,
                    "timezone": "UTC",
                },
            )
            if created:
                user.set_unusable_password()
            user.first_name = first_name
            user.last_name = last_name
            user.role = UserRole.L1_SUPPORT
            user.is_active = True
            user.is_staff = True
            user.save(update_fields=["first_name", "last_name", "role", "is_active", "is_staff", "password", "updated_at"])
            SupportEngineerProfile.objects.update_or_create(
                user=user,
                defaults={
                    "title": "Support Engineer",
                    "location": "Remote",
                    "timezone": "UTC",
                    "hours_per_week": 40,
                    "can_manage_roster": False,
                    "is_roster_active": True,
                },
            )
            count += 1

        return Response({"created_or_updated_count": count}, status=status.HTTP_200_OK)


class AdminSupportRosterPlanGenerateView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Generate or refresh roster plan for a week",
        request=SupportRosterGeneratePlanSerializer,
    )
    @transaction.atomic
    def post(self, request, *args, **kwargs):
        if not _can_manage_roster(request.user):
            return Response({"detail": "Only admins or designated roster managers can generate plans."}, status=status.HTTP_403_FORBIDDEN)

        serializer = SupportRosterGeneratePlanSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        raw_week = serializer.validated_data.get("week_start") or timezone.localdate()
        week_start = _start_of_week(raw_week)
        engineer_ids = [str(entry) for entry in serializer.validated_data.get("engineer_ids", [])]
        _generate_roster_plan(week_start=week_start, engineer_ids=engineer_ids or None)
        return Response(_build_schedule_payload(week_start), status=status.HTTP_200_OK)


class AdminSupportRosterBulkAssignmentView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Bulk update roster assignments for a week",
        request=SupportRosterBulkAssignmentSerializer,
        responses={200: SupportRosterAssignmentSerializer(many=True)},
    )
    @transaction.atomic
    def post(self, request, *args, **kwargs):
        if not _can_manage_roster(request.user):
            return Response({"detail": "Only admins or designated roster managers can update assignments."}, status=status.HTTP_403_FORBIDDEN)

        serializer = SupportRosterBulkAssignmentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        week_start = _start_of_week(serializer.validated_data["week_start"])
        _ensure_roster_assignments(week_start)

        assignment_map = {
            (row.day_index, row.shift_key): row
            for row in SupportRosterAssignment.objects.filter(week_start=week_start).select_related("engineer")
        }
        engineer_map = {str(user.id): user for user in _staff_roster_queryset()}

        for row in serializer.validated_data["assignments"]:
            key = (row["day_index"], row["shift_key"])
            assignment = assignment_map.get(key)
            if assignment is None:
                assignment = SupportRosterAssignment.objects.create(
                    week_start=week_start,
                    day_index=row["day_index"],
                    shift_key=row["shift_key"],
                )
                assignment_map[key] = assignment

            engineer_id = row.get("engineer_id")
            if engineer_id is not None:
                engineer = engineer_map.get(str(engineer_id))
                if engineer is None:
                    raise serializers.ValidationError({"assignments": f"Engineer {engineer_id} is not in active roster staff."})
                assignment.engineer = engineer
            else:
                assignment.engineer = None
            assignment.status = row.get("status") or (SupportShiftStatus.CONFIRMED if assignment.engineer_id else SupportShiftStatus.GAP)
            if "notes" in row:
                assignment.notes = row["notes"]
            assignment.save(update_fields=["engineer", "status", "notes", "updated_at"])

        _ensure_roster_assignments(week_start)
        return Response(_build_schedule_payload(week_start), status=status.HTTP_200_OK)


class AdminSupportRosterSwapRequestListCreateView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="List Support Roster Swap Requests",
    )
    def get(self, request, *args, **kwargs):
        queryset = (
            SupportSwapRequest.objects.select_related(
                "assignment",
                "requested_by",
                "target_engineer",
                "reviewed_by",
            )
            .order_by("-created_at")
        )
        status_filter = request.query_params.get("status")
        if status_filter:
            queryset = queryset.filter(status=status_filter)
        week_start_raw = request.query_params.get("week_start")
        if week_start_raw:
            week_start = _parse_week_start(week_start_raw)
            queryset = queryset.filter(assignment__week_start=week_start)
        serializer = SupportSwapRequestSerializer(queryset, many=True)
        return Response({"results": serializer.data}, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Admin"],
        summary="Create Support Roster Swap Request",
        request=SupportSwapRequestCreateSerializer,
        responses={201: SupportSwapRequestSerializer},
    )
    @transaction.atomic
    def post(self, request, *args, **kwargs):
        serializer = SupportSwapRequestCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        assignment = get_object_or_404(
            SupportRosterAssignment.objects.select_related("engineer"),
            id=serializer.validated_data["assignment_id"],
        )
        if request.user.role != UserRole.ADMIN and assignment.engineer_id != request.user.id:
            return Response(
                {"detail": "You can only request swaps for shifts assigned to your account."},
                status=status.HTTP_403_FORBIDDEN,
            )

        target_engineer = None
        target_engineer_id = serializer.validated_data.get("target_engineer_id")
        if target_engineer_id:
            target_engineer = get_object_or_404(_staff_roster_queryset(), id=target_engineer_id)

        swap_request = SupportSwapRequest.objects.create(
            assignment=assignment,
            requested_by=request.user,
            target_engineer=target_engineer,
            target_day_index=serializer.validated_data.get("target_day_index"),
            target_shift_key=serializer.validated_data.get("target_shift_key", ""),
            reason=serializer.validated_data["reason"],
            status=SupportSwapRequestStatus.NEW,
        )

        if assignment.engineer_id is None:
            assignment.status = SupportShiftStatus.GAP
        elif assignment.status in {SupportShiftStatus.CONFIRMED, SupportShiftStatus.ACTIVE}:
            assignment.status = SupportShiftStatus.PENDING
        assignment.save(update_fields=["status", "updated_at"])

        payload = SupportSwapRequestSerializer(
            SupportSwapRequest.objects.select_related("assignment", "requested_by", "target_engineer", "reviewed_by").get(id=swap_request.id)
        ).data
        return Response(payload, status=status.HTTP_201_CREATED)


class AdminSupportRosterSwapRequestUpdateView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Update Support Roster Swap Request",
        request=SupportSwapRequestUpdateSerializer,
        responses={200: SupportSwapRequestSerializer},
    )
    @transaction.atomic
    def patch(self, request, swap_request_id, *args, **kwargs):
        swap_request = get_object_or_404(
            SupportSwapRequest.objects.select_related("assignment", "requested_by", "target_engineer", "reviewed_by"),
            id=swap_request_id,
        )
        serializer = SupportSwapRequestUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        action = serializer.validated_data["action"]
        review_notes = serializer.validated_data.get("review_notes", "")

        if action == "CANCEL":
            if request.user.role != UserRole.ADMIN and swap_request.requested_by_id != request.user.id:
                return Response({"detail": "Only the requester or an admin can cancel this request."}, status=status.HTTP_403_FORBIDDEN)
            swap_request.status = SupportSwapRequestStatus.CANCELLED
            assignment = swap_request.assignment
            assignment.status = SupportShiftStatus.CONFIRMED if assignment.engineer_id else SupportShiftStatus.GAP
            assignment.save(update_fields=["status", "updated_at"])
        elif action == "REVIEW":
            swap_request.status = SupportSwapRequestStatus.REVIEW
            swap_request.reviewed_by = request.user
            swap_request.reviewed_at = timezone.now()
            swap_request.review_notes = review_notes
        elif action == "DECLINE":
            swap_request.status = SupportSwapRequestStatus.DECLINED
            swap_request.reviewed_by = request.user
            swap_request.reviewed_at = timezone.now()
            swap_request.review_notes = review_notes
            assignment = swap_request.assignment
            assignment.status = SupportShiftStatus.CONFIRMED if assignment.engineer_id else SupportShiftStatus.GAP
            assignment.save(update_fields=["status", "updated_at"])
        elif action == "APPROVE":
            swap_request.status = SupportSwapRequestStatus.APPROVED
            swap_request.reviewed_by = request.user
            swap_request.reviewed_at = timezone.now()
            swap_request.review_notes = review_notes
            assignment = swap_request.assignment
            if swap_request.target_engineer_id:
                assignment.engineer = swap_request.target_engineer
            assignment.status = SupportShiftStatus.CONFIRMED if assignment.engineer_id else SupportShiftStatus.GAP
            assignment.save(update_fields=["engineer", "status", "updated_at"])

        swap_request.save(update_fields=["status", "reviewed_by", "reviewed_at", "review_notes", "updated_at"])
        refreshed = SupportSwapRequest.objects.select_related("assignment", "requested_by", "target_engineer", "reviewed_by").get(id=swap_request.id)
        return Response(SupportSwapRequestSerializer(refreshed).data, status=status.HTTP_200_OK)


class AdminSupportRosterAssignmentTransferView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin"],
        summary="Transfer Support Roster Assignment",
        request=SupportRosterAssignmentTransferSerializer,
        responses={200: SupportRosterAssignmentSerializer},
    )
    @transaction.atomic
    def post(self, request, *args, **kwargs):
        serializer = SupportRosterAssignmentTransferSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        assignment = get_object_or_404(SupportRosterAssignment, id=serializer.validated_data["assignment_id"])
        target_user = get_object_or_404(_staff_roster_queryset(), id=serializer.validated_data["to_engineer_id"])
        assignment.engineer = target_user
        assignment.status = SupportShiftStatus.PENDING if serializer.validated_data.get("set_pending") else SupportShiftStatus.CONFIRMED
        assignment.save(update_fields=["engineer", "status", "updated_at"])
        return Response(SupportRosterAssignmentSerializer(assignment).data, status=status.HTTP_200_OK)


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
