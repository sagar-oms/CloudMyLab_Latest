from __future__ import annotations

import secrets
import string
from datetime import timedelta

from django.db.models import Q

from django.contrib.auth import get_user_model
from django.db.models import Avg, Count, Q
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsStaffOrAdmin
from apps.accounts.services import AuthService
from apps.accounts.views_admin import StandardPagination

auth_service = AuthService()
User = get_user_model()

INTERNAL_ROLES = ("L1_SUPPORT", "L2_SUPPORT", "ADMIN")


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _get_internal_user_or_404(user_id: str):
    try:
        user = User.objects.get(id=user_id)
        if user.role not in INTERNAL_ROLES:
            return None
        return user
    except User.DoesNotExist:
        return None


def _user_profile_dict(user) -> dict:
    return {
        "id": str(user.id),
        "email": user.email,
        "full_name": f"{user.first_name} {user.last_name}".strip() or user.email,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "phone": user.phone,
        "role": user.role,
        "is_active": user.is_active,
        "email_verified": user.email_verified,
        "timezone": user.timezone,
        "created_at": user.created_at.isoformat(),
        "updated_at": user.updated_at.isoformat(),
        "last_login": user.last_login.isoformat() if user.last_login else None,
    }


def _compute_internal_kpis(user) -> dict:
    from apps.support.models import SupportTicket, SupportTicketSurvey

    now = timezone.now()
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)

    all_tickets = SupportTicket.objects.filter(assigned_to=user)

    open_tickets = all_tickets.filter(
        status__in=["OPEN", "IN_PROGRESS", "SUPPORT_PENDING", "PENDING_CUSTOMER"]
    ).count()

    resolved_this_month = all_tickets.filter(
        status__in=["RESOLVED", "CLOSED"],
        updated_at__gte=month_start,
    ).count()

    sla_breaches = all_tickets.filter(sla_breached=True).count()
    total_assigned = all_tickets.count()

    csat_avg = SupportTicketSurvey.objects.filter(
        ticket__assigned_to=user
    ).aggregate(avg=Avg("rating"))["avg"]
    csat_average = round(float(csat_avg), 2) if csat_avg is not None else None

    # Flags
    flags = []
    if open_tickets > 10:
        flags.append("high_workload")
    if csat_average is not None and csat_average < 3:
        flags.append("low_csat")
    if user.last_login and (now - user.last_login).days > 30:
        flags.append("inactive_30d")
    if not user.last_login:
        flags.append("never_logged_in")

    return {
        "open_tickets": open_tickets,
        "resolved_this_month": resolved_this_month,
        "sla_breaches": sla_breaches,
        "csat_average": csat_average,
        "total_assigned": total_assigned,
        "flags": flags,
    }


# ---------------------------------------------------------------------------
# List + Provision
# ---------------------------------------------------------------------------

class AdminInternalUserListView(APIView):
    """List all internal (non-customer) users. POST provisions a new one."""
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin - Internal Users"],
        summary="List internal users",
        parameters=[
            OpenApiParameter(name="search", type=str, required=False),
            OpenApiParameter(name="role", type=str, required=False),
            OpenApiParameter(name="page", type=int, required=False),
            OpenApiParameter(name="page_size", type=int, required=False),
        ],
    )
    def get(self, request: Request) -> Response:
        from apps.support.models import SupportTicket

        search = request.query_params.get("search", "").strip()
        role_filter = request.query_params.get("role", "").strip()

        qs = User.objects.filter(role__in=INTERNAL_ROLES).order_by("role", "first_name")

        if search:
            qs = qs.filter(
                Q(email__icontains=search)
                | Q(first_name__icontains=search)
                | Q(last_name__icontains=search)
            )

        if role_filter and role_filter in INTERNAL_ROLES:
            qs = qs.filter(role=role_filter)

        paginator = StandardPagination()
        page = paginator.paginate_queryset(qs, request)

        open_statuses = ["OPEN", "IN_PROGRESS", "SUPPORT_PENDING", "PENDING_CUSTOMER"]
        data = []
        for u in page:
            open_count = SupportTicket.objects.filter(
                assigned_to=u, status__in=open_statuses
            ).count()
            data.append({
                "id": str(u.id),
                "email": u.email,
                "full_name": f"{u.first_name} {u.last_name}".strip() or u.email,
                "role": u.role,
                "is_active": u.is_active,
                "last_login": u.last_login.isoformat() if u.last_login else None,
                "created_at": u.created_at.isoformat(),
                "open_tickets": open_count,
            })

        return paginator.get_paginated_response(data)

    @extend_schema(
        tags=["Admin - Internal Users"],
        summary="Provision a new internal user",
    )
    def post(self, request: Request) -> Response:
        data = request.data
        email = (data.get("email") or "").strip().lower()
        first_name = (data.get("first_name") or "").strip()
        last_name = (data.get("last_name") or "").strip()
        role = (data.get("role") or "").strip()

        if not email:
            return Response({"detail": "email is required."}, status=status.HTTP_400_BAD_REQUEST)
        if role not in INTERNAL_ROLES:
            return Response(
                {"detail": f"role must be one of: {', '.join(INTERNAL_ROLES)}."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if User.objects.filter(email=email).exists():
            return Response({"detail": "A user with this email already exists."}, status=status.HTTP_400_BAD_REQUEST)

        # Generate a secure random password
        alphabet = string.ascii_letters + string.digits + "!@#$%^&*"
        auto_password = "".join(secrets.choice(alphabet) for _ in range(16))

        user = User.objects.create_user(
            email=email,
            password=auto_password,
            first_name=first_name,
            last_name=last_name,
            role=role,
            is_active=True,
            email_verified=True,
        )

        # Optionally send invite email with password
        send_invite = data.get("send_invite", True)
        if send_invite:
            try:
                auth_service.admin_set_password(user=user, new_password=auto_password)
            except Exception:
                pass  # account created; email failed non-fatally

        return Response(_user_profile_dict(user), status=status.HTTP_201_CREATED)


# ---------------------------------------------------------------------------
# Overview
# ---------------------------------------------------------------------------

class AdminInternalUserOverviewView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(tags=["Admin - Internal Users"], summary="Internal user 360 overview")
    def get(self, request: Request, user_id: str) -> Response:
        user = _get_internal_user_or_404(user_id)
        if user is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        return Response({
            "profile": _user_profile_dict(user),
            "kpis": _compute_internal_kpis(user),
        })

    @extend_schema(tags=["Admin - Internal Users"], summary="Update internal user profile fields")
    def patch(self, request: Request, user_id: str) -> Response:
        user = _get_internal_user_or_404(user_id)
        if user is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        allowed_fields = {"first_name", "last_name", "phone", "timezone", "role"}
        update_fields = []

        for field in allowed_fields:
            if field in request.data:
                value = request.data[field]
                if field == "role":
                    if value not in INTERNAL_ROLES:
                        return Response(
                            {"detail": f"role must be one of: {', '.join(INTERNAL_ROLES)}."},
                            status=status.HTTP_400_BAD_REQUEST,
                        )
                setattr(user, field, value)
                update_fields.append(field)

        if not update_fields:
            return Response({"detail": "No valid fields provided."}, status=status.HTTP_400_BAD_REQUEST)

        update_fields.append("updated_at")
        user.save(update_fields=update_fields)
        return Response(_user_profile_dict(user))


# ---------------------------------------------------------------------------
# Delete
# ---------------------------------------------------------------------------

class AdminInternalUserDeleteView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(tags=["Admin - Internal Users"], summary="Permanently delete an internal user account")
    def delete(self, request: Request, user_id: str) -> Response:
        user = _get_internal_user_or_404(user_id)
        if user is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        if request.user.id == user.id:
            return Response({"detail": "You cannot delete your own account."}, status=status.HTTP_400_BAD_REQUEST)

        user.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------------------
# Tickets assigned to this internal user
# ---------------------------------------------------------------------------

class AdminInternalUserTicketsView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(tags=["Admin - Internal Users"], summary="Tickets assigned to internal user")
    def get(self, request: Request, user_id: str) -> Response:
        user = _get_internal_user_or_404(user_id)
        if user is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        from apps.support.models import SupportTicket

        tickets = (
            SupportTicket.objects.filter(assigned_to=user)
            .select_related("customer")
            .order_by("-created_at")
        )

        paginator = StandardPagination()
        page = paginator.paginate_queryset(tickets, request)

        data = []
        for t in page:
            csat = None
            if hasattr(t, "survey"):
                csat = t.survey.rating
            data.append({
                "id": str(t.id),
                "subject": t.subject,
                "priority": t.priority,
                "status": t.status,
                "customer_email": t.customer.email if t.customer else None,
                "sla_breached": t.sla_breached,
                "csat": csat,
                "created_at": t.created_at.isoformat(),
                "updated_at": t.updated_at.isoformat(),
            })

        return paginator.get_paginated_response(data)


# ---------------------------------------------------------------------------
# Feedback (CSAT) for this internal user
# ---------------------------------------------------------------------------

class AdminInternalUserFeedbackView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(tags=["Admin - Internal Users"], summary="Support feedback for internal user")
    def get(self, request: Request, user_id: str) -> Response:
        user = _get_internal_user_or_404(user_id)
        if user is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        from apps.support.models import SupportTicketSurvey

        surveys = SupportTicketSurvey.objects.filter(
            ticket__assigned_to=user
        ).select_related("ticket").order_by("-created_at")

        total = surveys.count()
        avg = surveys.aggregate(a=Avg("rating"))["a"]
        negative_count = surveys.filter(rating__lte=2).count()

        recent = []
        for s in surveys[:20]:
            recent.append({
                "id": str(s.id),
                "rating": s.rating,
                "ticket_subject": s.ticket.subject if s.ticket else None,
                "created_at": s.created_at.isoformat(),
            })

        return Response({
            "avg_rating": round(float(avg), 2) if avg is not None else None,
            "total_ratings": total,
            "negative_count": negative_count,
            "recent": recent,
        })


# ---------------------------------------------------------------------------
# Audit trail for this internal user
# ---------------------------------------------------------------------------

class AdminInternalUserAuditView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(tags=["Admin - Internal Users"], summary="Audit trail for internal user")
    def get(self, request: Request, user_id: str) -> Response:
        user = _get_internal_user_or_404(user_id)
        if user is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        from apps.audit.models import AuditLog

        logs = AuditLog.objects.filter(actor=user).select_related("actor").order_by("-created_at")

        paginator = StandardPagination()
        page = paginator.paginate_queryset(logs, request)

        data = []
        for log in page:
            data.append({
                "id": str(log.id),
                "event_type": log.event_type,
                "triggered_by": log.triggered_by,
                "actor_email": log.actor.email if log.actor else None,
                "before_state": log.before_state,
                "after_state": log.after_state,
                "metadata": log.metadata,
                "created_at": log.created_at.isoformat(),
            })

        return paginator.get_paginated_response(data)


# ---------------------------------------------------------------------------
# Actions
# ---------------------------------------------------------------------------

class AdminInternalUserActionsView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin - Internal Users"],
        summary="Perform action on internal user",
        description=(
            "action values:\n"
            "- suspend: deactivate account\n"
            "- reactivate: restore account\n"
            "- reset-password-random: generate random password and email user\n"
            "- reset-password-manual: set provided new_password and email user"
        ),
    )
    def post(self, request: Request, user_id: str) -> Response:
        user = _get_internal_user_or_404(user_id)
        if user is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        # Prevent self-suspension
        if request.user.id == user.id:
            return Response({"detail": "You cannot perform this action on your own account."}, status=status.HTTP_400_BAD_REQUEST)

        action = request.data.get("action") or request.query_params.get("action")

        if action == "suspend":
            user.is_active = False
            user.save(update_fields=["is_active", "updated_at"])
            return Response({"detail": "Account suspended."})

        elif action == "reactivate":
            user.is_active = True
            user.save(update_fields=["is_active", "updated_at"])
            return Response({"detail": "Account reactivated."})

        elif action == "reset-password-random":
            try:
                auth_service.admin_set_random_password(user=user)
            except Exception as exc:
                return Response({"detail": f"Failed to reset password: {exc}"}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
            return Response({"detail": "Password reset and emailed to the user. Their active sessions have been invalidated."})

        elif action == "reset-password-manual":
            new_password = request.data.get("new_password", "").strip()
            if not new_password or len(new_password) < 8:
                return Response({"detail": "new_password must be at least 8 characters."}, status=status.HTTP_400_BAD_REQUEST)
            try:
                auth_service.admin_set_password(user=user, new_password=new_password)
            except Exception as exc:
                return Response({"detail": f"Failed to set password: {exc}"}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
            return Response({"detail": "Password updated and emailed to the user. Their active sessions have been invalidated."})

        return Response(
            {"detail": "Unknown action. Use: suspend, reactivate, reset-password-random, reset-password-manual."},
            status=status.HTTP_400_BAD_REQUEST,
        )


# ---------------------------------------------------------------------------
# Schedule (roster data for a specific internal user)
# ---------------------------------------------------------------------------

class AdminInternalUserScheduleView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(tags=["Admin - Internal Users"], summary="Roster schedule data for internal user")
    def get(self, request: Request, user_id: str) -> Response:
        user = _get_internal_user_or_404(user_id)
        if user is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        from apps.support.models import (
            SupportEngineerProfile,
            SupportRosterAssignment,
            SupportRosterPresenceStatus,
            SupportSwapRequest,
        )

        now = timezone.now()
        today = now.date()
        four_weeks_ahead = today + timedelta(weeks=4)
        four_weeks_ago = today - timedelta(weeks=4)

        # Engineer profile
        engineer_profile = None
        try:
            profile = SupportEngineerProfile.objects.get(user=user)
            engineer_profile = {
                "job_title": profile.job_title,
                "location": profile.location,
                "timezone": profile.timezone,
                "hours_per_week": profile.hours_per_week,
                "is_roster_active": profile.is_roster_active,
            }
        except SupportEngineerProfile.DoesNotExist:
            pass

        # Upcoming assignments (next 4 weeks)
        upcoming_qs = SupportRosterAssignment.objects.filter(
            engineer=user,
            week_start__gte=today,
            week_start__lte=four_weeks_ahead,
        ).order_by("week_start", "day_index")

        upcoming_data = [
            {
                "id": str(a.id),
                "week_start": a.week_start.isoformat(),
                "day_index": a.day_index,
                "shift_key": a.shift_key,
                "status": a.status,
                "notes": a.notes,
            }
            for a in upcoming_qs
        ]

        # Past assignments (last 4 weeks)
        past_qs = SupportRosterAssignment.objects.filter(
            engineer=user,
            week_start__gte=four_weeks_ago,
            week_start__lt=today,
        ).order_by("-week_start", "day_index")

        past_data = [
            {
                "id": str(a.id),
                "week_start": a.week_start.isoformat(),
                "day_index": a.day_index,
                "shift_key": a.shift_key,
                "status": a.status,
                "notes": a.notes,
            }
            for a in past_qs
        ]

        # Swap request history
        swap_qs = (
            SupportSwapRequest.objects.filter(
                Q(requested_by=user) | Q(target_engineer=user)
            )
            .select_related("requested_by", "target_engineer", "reviewed_by")
            .order_by("-created_at")[:20]
        )

        swap_data = [
            {
                "id": str(s.id),
                "status": s.status,
                "reason": s.reason,
                "requested_by_email": s.requested_by.email if s.requested_by else None,
                "target_engineer_email": s.target_engineer.email if s.target_engineer else None,
                "reviewed_by_email": s.reviewed_by.email if s.reviewed_by else None,
                "review_notes": s.review_notes,
                "created_at": s.created_at.isoformat(),
                "reviewed_at": s.reviewed_at.isoformat() if s.reviewed_at else None,
            }
            for s in swap_qs
        ]

        # Current presence / on-duty status
        presence = (
            SupportRosterPresenceStatus.objects.filter(
                engineer=user,
                checked_out_at__isnull=True,
            )
            .order_by("-checked_in_at")
            .first()
        )

        if presence:
            online_status = {
                "is_on_duty": True,
                "checked_in_at": presence.checked_in_at.isoformat(),
                "assignment_id": str(presence.assignment_id) if presence.assignment_id else None,
            }
        else:
            online_status = {"is_on_duty": False}

        return Response({
            "engineer_profile": engineer_profile,
            "upcoming_assignments": upcoming_data,
            "past_assignments": past_data,
            "swap_history": swap_data,
            "online_status": online_status,
        })
