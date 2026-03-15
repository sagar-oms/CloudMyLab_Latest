from __future__ import annotations

from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db.models import Avg, Count, Q, Sum
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers, status
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsStaffOrAdmin
from apps.accounts.services import AuthService

auth_service = AuthService()

User = get_user_model()


# ---------------------------------------------------------------------------
# Pagination
# ---------------------------------------------------------------------------

class StandardPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100


# ---------------------------------------------------------------------------
# Serializers
# ---------------------------------------------------------------------------

class CustomerListSerializer(serializers.ModelSerializer):
    full_name = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "email", "full_name", "first_name", "last_name", "phone", "role", "is_active", "email_verified", "created_at"]

    def get_full_name(self, obj) -> str:
        return f"{obj.first_name} {obj.last_name}".strip()


# ---------------------------------------------------------------------------
# Helper: compute KPIs for a single user
# ---------------------------------------------------------------------------

def _compute_kpis(user) -> dict:
    from apps.orders.models import Order, OrderState
    from apps.support.models import SupportTicket
    from apps.cloud_instances.models import CustomerCloudSubscription

    orders = Order.objects.filter(customer=user)
    paid_orders = orders.filter(state__in=[
        OrderState.ACTIVE, OrderState.EXTENDED, OrderState.DESTROYED,
        OrderState.PROVISIONING, OrderState.PROVISIONING_COMPLETE,
        OrderState.PROVISIONING_SCHEDULED, OrderState.SUPPORT_QA,
        OrderState.READY_FOR_DELIVERY, OrderState.PAYMENT_CONFIRMED,
    ])
    total_paid = paid_orders.aggregate(s=Sum("total_amount_usd"))["s"] or Decimal("0")
    orders_count = orders.count()

    open_tickets = SupportTicket.objects.filter(
        customer=user,
        status__in=["OPEN", "IN_PROGRESS", "SUPPORT_PENDING", "PENDING_CUSTOMER"],
    ).count()

    active_sub = CustomerCloudSubscription.objects.filter(customer=user, status="ACTIVE").exists()
    labs_booked = CustomerCloudSubscription.objects.filter(customer=user).count()

    # CSAT from support ticket surveys
    try:
        from apps.support.models import SupportTicketSurvey
        csat = SupportTicketSurvey.objects.filter(
            ticket__customer=user
        ).aggregate(avg=Avg("rating"))["avg"]
        csat_average = round(float(csat), 2) if csat is not None else None
    except Exception:
        csat_average = None

    # Flags
    flags = []
    if total_paid == 0 and orders_count > 0:
        flags.append("payment_overdue")
    has_urgent = SupportTicket.objects.filter(
        customer=user, priority="URGENT",
        status__in=["OPEN", "IN_PROGRESS"],
    ).exists()
    if has_urgent:
        flags.append("open_p1_ticket")
    if csat_average is not None and csat_average < 3:
        flags.append("negative_csat")
    if float(total_paid) >= 5000:
        flags.append("high_value_customer")

    return {
        "lifetime_value_usd": str(total_paid),
        "orders_count": orders_count,
        "total_paid_usd": str(total_paid),
        "outstanding_usd": "0.00",
        "active_subscription": active_sub,
        "open_tickets": open_tickets,
        "labs_booked": labs_booked,
        "csat_average": csat_average,
        "flags": flags,
    }


def _user_profile_dict(user) -> dict:
    return {
        "id": str(user.id),
        "email": user.email,
        "full_name": f"{user.first_name} {user.last_name}".strip(),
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


def _get_customer_or_404(user_id: str) -> User:
    try:
        return User.objects.get(id=user_id)
    except User.DoesNotExist:
        return None


# ---------------------------------------------------------------------------
# Views
# ---------------------------------------------------------------------------

class AdminCustomerListView(APIView):
    """Global customer search."""
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin - Customers"],
        summary="Search customers",
        parameters=[
            OpenApiParameter(name="search", description="Search by name, email, phone, user ID, order number, ticket number", type=str, required=False),
            OpenApiParameter(name="page", type=int, required=False),
            OpenApiParameter(name="page_size", type=int, required=False),
        ],
        responses={200: CustomerListSerializer(many=True)},
    )
    def get(self, request: Request) -> Response:
        search = request.query_params.get("search", "").strip()
        qs = User.objects.filter(role="CUSTOMER").order_by("-created_at")

        if search:
            from apps.orders.models import Order
            from apps.support.models import SupportTicket

            # Find user IDs matching order number or ticket number
            order_user_ids = Order.objects.filter(
                Q(id__icontains=search)
            ).values_list("customer_id", flat=True)

            ticket_user_ids = SupportTicket.objects.filter(
                Q(id__icontains=search)
            ).values_list("customer_id", flat=True)

            qs = qs.filter(
                Q(email__icontains=search)
                | Q(first_name__icontains=search)
                | Q(last_name__icontains=search)
                | Q(phone__icontains=search)
                | Q(id__icontains=search)
                | Q(id__in=order_user_ids)
                | Q(id__in=ticket_user_ids)
            )

        paginator = StandardPagination()
        page = paginator.paginate_queryset(qs, request)
        serializer = CustomerListSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)


class AdminCustomerOverviewView(APIView):
    """Full profile + KPI summary for a single customer."""
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin - Customers"],
        summary="Customer 360 overview",
        responses={200: {}},
    )
    def get(self, request: Request, user_id: str) -> Response:
        user = _get_customer_or_404(user_id)
        if user is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        return Response({
            "profile": _user_profile_dict(user),
            "kpis": _compute_kpis(user),
        })


class AdminCustomerOrdersView(APIView):
    """Paginated orders for a customer."""
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(tags=["Admin - Customers"], summary="Customer orders")
    def get(self, request: Request, user_id: str) -> Response:
        user = _get_customer_or_404(user_id)
        if user is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        from apps.orders.models import Order
        orders = Order.objects.filter(customer=user).prefetch_related("items__product").order_by("-created_at")

        paginator = StandardPagination()
        page = paginator.paginate_queryset(orders, request)

        data = []
        for order in page:
            first_item = order.items.first()
            data.append({
                "id": str(order.id),
                "state": order.state,
                "total_amount_usd": str(order.total_amount_usd),
                "payment_confirmed_at": order.payment_confirmed_at.isoformat() if order.payment_confirmed_at else None,
                "created_at": order.created_at.isoformat(),
                "product_name": first_item.product.name if first_item and first_item.product else None,
                "invoice_number": order.invoice.invoice_number if hasattr(order, "invoice") else None,
            })

        return paginator.get_paginated_response(data)


class AdminCustomerBillingView(APIView):
    """Invoices and billing summary for a customer."""
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(tags=["Admin - Customers"], summary="Customer billing")
    def get(self, request: Request, user_id: str) -> Response:
        user = _get_customer_or_404(user_id)
        if user is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        from apps.billing.models import Invoice
        invoices = Invoice.objects.filter(order__customer=user).select_related("order").order_by("-issued_at")

        paginator = StandardPagination()
        page = paginator.paginate_queryset(invoices, request)

        data = []
        for inv in page:
            data.append({
                "id": str(inv.id),
                "invoice_number": inv.invoice_number,
                "order_id": str(inv.order_id),
                "amount_usd": str(inv.order.total_amount_usd),
                "order_state": inv.order.state,
                "issued_at": inv.issued_at.isoformat(),
                "pdf_url": inv.pdf_file.url if inv.pdf_file else None,
            })

        return paginator.get_paginated_response(data)


class AdminCustomerSubscriptionsView(APIView):
    """Cloud subscriptions for a customer."""
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(tags=["Admin - Customers"], summary="Customer cloud subscriptions")
    def get(self, request: Request, user_id: str) -> Response:
        user = _get_customer_or_404(user_id)
        if user is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        from apps.cloud_instances.models import CustomerCloudSubscription
        subs = CustomerCloudSubscription.objects.filter(customer=user).select_related("plan").order_by("-created_at")

        paginator = StandardPagination()
        page = paginator.paginate_queryset(subs, request)

        data = []
        for sub in page:
            data.append({
                "id": str(sub.id),
                "plan_name": sub.plan.name if sub.plan else None,
                "status": sub.status,
                "billing_period_start": sub.billing_period_start.isoformat() if sub.billing_period_start else None,
                "billing_period_end": sub.billing_period_end.isoformat() if sub.billing_period_end else None,
                "expires_at": sub.expires_at.isoformat() if sub.expires_at else None,
                "created_at": sub.created_at.isoformat(),
            })

        return paginator.get_paginated_response(data)


class AdminCustomerTicketsView(APIView):
    """Support tickets for a customer."""
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(tags=["Admin - Customers"], summary="Customer support tickets")
    def get(self, request: Request, user_id: str) -> Response:
        user = _get_customer_or_404(user_id)
        if user is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        from apps.support.models import SupportTicket
        tickets = SupportTicket.objects.filter(customer=user).select_related("assigned_to").order_by("-created_at")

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
                "category": t.category,
                "priority": t.priority,
                "status": t.status,
                "assigned_to": t.assigned_to.email if t.assigned_to else None,
                "sla_breached": t.sla_breached,
                "csat": csat,
                "created_at": t.created_at.isoformat(),
                "updated_at": t.updated_at.isoformat(),
            })

        return paginator.get_paginated_response(data)


class AdminCustomerFeedbackView(APIView):
    """Product and support feedback for a customer."""
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(tags=["Admin - Customers"], summary="Customer feedback")
    def get(self, request: Request, user_id: str) -> Response:
        user = _get_customer_or_404(user_id)
        if user is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        from apps.feedback.models import ProductFeedback, SupportExperienceFeedback

        product_fb = ProductFeedback.objects.filter(submitted_by=user).order_by("-created_at")[:10]
        support_fb = SupportExperienceFeedback.objects.filter(submitted_by=user).order_by("-created_at")[:10]

        return Response({
            "product_feedback": [
                {
                    "id": str(f.id),
                    "category": f.category,
                    "status": f.status,
                    "created_at": f.created_at.isoformat(),
                }
                for f in product_fb
            ],
            "support_feedback": [
                {
                    "id": str(f.id),
                    "rating": f.rating if hasattr(f, "rating") else None,
                    "created_at": f.created_at.isoformat(),
                }
                for f in support_fb
            ],
        })


class AdminCustomerAuditView(APIView):
    """Audit log events for a customer."""
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(tags=["Admin - Customers"], summary="Customer audit trail")
    def get(self, request: Request, user_id: str) -> Response:
        user = _get_customer_or_404(user_id)
        if user is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        from apps.audit.models import AuditLog

        # Events where customer is actor OR events on their orders
        logs = AuditLog.objects.filter(
            Q(actor=user) | Q(order__customer=user)
        ).select_related("actor", "order").order_by("-created_at")

        paginator = StandardPagination()
        page = paginator.paginate_queryset(logs, request)

        data = []
        for log in page:
            data.append({
                "id": str(log.id),
                "event_type": log.event_type,
                "triggered_by": log.triggered_by,
                "actor_email": log.actor.email if log.actor else None,
                "order_id": str(log.order_id) if log.order_id else None,
                "before_state": log.before_state,
                "after_state": log.after_state,
                "metadata": log.metadata,
                "created_at": log.created_at.isoformat(),
            })

        return paginator.get_paginated_response(data)


class AdminCustomerTimelineView(APIView):
    """Unified timeline of all events for a customer."""
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(tags=["Admin - Customers"], summary="Customer unified timeline")
    def get(self, request: Request, user_id: str) -> Response:
        user = _get_customer_or_404(user_id)
        if user is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        from apps.audit.models import AuditLog
        from apps.orders.models import Order
        from apps.support.models import SupportTicket

        events = []

        # Signup
        events.append({"type": "signup", "label": "Account created", "date": user.created_at.isoformat(), "meta": {}})

        # Orders
        for order in Order.objects.filter(customer=user).order_by("-created_at")[:20]:
            events.append({
                "type": "order",
                "label": f"Order placed — {order.state}",
                "date": order.created_at.isoformat(),
                "meta": {"order_id": str(order.id), "amount": str(order.total_amount_usd), "state": order.state},
            })

        # Support tickets
        for t in SupportTicket.objects.filter(customer=user).order_by("-created_at")[:20]:
            events.append({
                "type": "ticket",
                "label": f"Support ticket — {t.subject}",
                "date": t.created_at.isoformat(),
                "meta": {"ticket_id": str(t.id), "priority": t.priority, "status": t.status},
            })

        # Audit events (limit to most recent 30)
        for log in AuditLog.objects.filter(Q(actor=user) | Q(order__customer=user)).order_by("-created_at")[:30]:
            events.append({
                "type": "audit",
                "label": log.event_type,
                "date": log.created_at.isoformat(),
                "meta": {"triggered_by": log.triggered_by, "before": log.before_state, "after": log.after_state},
            })

        events.sort(key=lambda e: e["date"], reverse=True)
        return Response({"results": events[:50]})


class AdminCustomerActionsView(APIView):
    """Quick actions: suspend, reactivate, reset-password-random, reset-password-manual."""
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    @extend_schema(
        tags=["Admin - Customers"],
        summary="Perform customer action",
        description=(
            "action values:\n"
            "- suspend: deactivate account\n"
            "- reactivate: restore account\n"
            "- reset-password-random: generate random password, email customer, invalidate sessions\n"
            "- reset-password-manual: set provided `new_password`, email customer, invalidate sessions"
        ),
        responses={200: {}},
    )
    def post(self, request: Request, user_id: str) -> Response:
        user = _get_customer_or_404(user_id)
        if user is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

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
            return Response({"detail": "Password reset and emailed to the customer. Their active sessions have been invalidated."})

        elif action == "reset-password-manual":
            new_password = request.data.get("new_password", "").strip()
            if not new_password or len(new_password) < 8:
                return Response({"detail": "new_password must be at least 8 characters."}, status=status.HTTP_400_BAD_REQUEST)
            try:
                auth_service.admin_set_password(user=user, new_password=new_password)
            except Exception as exc:
                return Response({"detail": f"Failed to set password: {exc}"}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
            return Response({"detail": "Password updated and emailed to the customer. Their active sessions have been invalidated."})

        return Response(
            {"detail": "Unknown action. Use: suspend, reactivate, reset-password-random, reset-password-manual."},
            status=status.HTTP_400_BAD_REQUEST,
        )


# ---------------------------------------------------------------------------
# Admin Dashboard Summary
# ---------------------------------------------------------------------------

class AdminDashboardSummaryView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    def get(self, request: Request) -> Response:
        from django.utils import timezone
        from apps.orders.models import Order, OrderState
        from apps.support.models import SupportTicket, SupportTicketStatus, SupportTicketPriority
        from apps.cloud_instances.models import CustomerCloudSubscription
        from apps.cloud_instances.constants import CloudInstanceStatus

        now = timezone.now()
        today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)

        active_order_states = [
            OrderState.ACTIVE,
            OrderState.EXTENDED,
            OrderState.READY_FOR_DELIVERY,
            OrderState.SUPPORT_QA,
        ]

        # Orders
        orders_today = Order.objects.filter(created_at__gte=today_start).count()
        orders_this_month = Order.objects.filter(created_at__gte=month_start).count()
        orders_pending = Order.objects.filter(state__in=[OrderState.PENDING_PAYMENT, OrderState.PAYMENT_CONFIRMED, OrderState.PROVISIONING_SCHEDULED, OrderState.PROVISIONING]).count()
        revenue_today = Order.objects.filter(
            created_at__gte=today_start, state__in=[OrderState.ACTIVE, OrderState.EXTENDED]
        ).aggregate(total=Sum("total_amount_usd"))["total"] or Decimal("0")
        revenue_month = Order.objects.filter(
            created_at__gte=month_start, state__in=[OrderState.ACTIVE, OrderState.EXTENDED]
        ).aggregate(total=Sum("total_amount_usd"))["total"] or Decimal("0")

        # Customers
        from apps.accounts.models import UserRole
        total_customers = User.objects.filter(role=UserRole.CUSTOMER).count()
        new_today = User.objects.filter(role=UserRole.CUSTOMER, created_at__gte=today_start).count()
        new_month = User.objects.filter(role=UserRole.CUSTOMER, created_at__gte=month_start).count()
        active_customers = User.objects.filter(role=UserRole.CUSTOMER, is_active=True).count()

        # Support
        active_support_statuses = [SupportTicketStatus.OPEN, SupportTicketStatus.IN_PROGRESS, SupportTicketStatus.SUPPORT_PENDING]
        support_open = SupportTicket.objects.filter(status=SupportTicketStatus.OPEN).count()
        support_pending = SupportTicket.objects.filter(status__in=[SupportTicketStatus.IN_PROGRESS, SupportTicketStatus.SUPPORT_PENDING]).count()
        support_urgent = SupportTicket.objects.filter(status__in=active_support_statuses, priority=SupportTicketPriority.URGENT).count()

        # Labs
        active_subs = CustomerCloudSubscription.objects.filter(status=CloudInstanceStatus.READY).count()
        provisioning = CustomerCloudSubscription.objects.filter(status=CloudInstanceStatus.PROVISIONING).count()

        return Response({
            "orders": {
                "total_today": orders_today,
                "total_this_month": orders_this_month,
                "pending": orders_pending,
                "revenue_today_usd": float(revenue_today),
                "revenue_this_month_usd": float(revenue_month),
            },
            "customers": {
                "total": total_customers,
                "new_today": new_today,
                "new_this_month": new_month,
                "active": active_customers,
            },
            "support": {
                "open": support_open,
                "pending": support_pending,
                "urgent": support_urgent,
            },
            "labs": {
                "active_subscriptions": active_subs,
                "provisioning_in_progress": provisioning,
            },
        })
