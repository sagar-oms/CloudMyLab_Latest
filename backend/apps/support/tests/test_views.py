from __future__ import annotations

import re
from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User, UserRole
from apps.orders.models import Order, OrderItem, OrderState
from apps.products.models import Product
from apps.support.models import (
    SupportEngineerProfile,
    SupportRosterPresenceStatus,
    SupportRosterAssignment,
    SupportShiftConfig,
    SupportShiftStatus,
    SupportSwapRequest,
    SupportSwapRequestStatus,
    SupportTicket,
    SupportTicketMessage,
    SupportTicketStatus,
)

pytestmark = pytest.mark.django_db


@pytest.fixture
def product() -> Product:
    return Product.objects.create(
        name="Support Product",
        description="",
        product_type="network_lab",
        lab_name="support-lab",
        per_day_cost_usd=Decimal("100.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_active=True,
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )


@pytest.fixture
def customer_a() -> User:
    return User.objects.create_user(
        email="support-customer-a@example.com",
        password="Customer123!",
        first_name="Customer",
        last_name="A",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def customer_b() -> User:
    return User.objects.create_user(
        email="support-customer-b@example.com",
        password="Customer123!",
        first_name="Customer",
        last_name="B",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def staff_user() -> User:
    return User.objects.create_user(
        email="support-staff@example.com",
        password="Staff123!",
        first_name="Staff",
        last_name="Ops",
        role=UserRole.L1_SUPPORT,
        email_verified=True,
    )


@pytest.fixture
def staff_user_two() -> User:
    return User.objects.create_user(
        email="support-staff-two@example.com",
        password="Staff123!",
        first_name="Taylor",
        last_name="Ops",
        role=UserRole.L2_SUPPORT,
        email_verified=True,
    )


@pytest.fixture
def customer_a_order(customer_a: User, product: Product) -> Order:
    order = Order.objects.create(
        customer=customer_a,
        state=OrderState.ACTIVE,
        total_amount_usd=Decimal("100.00"),
    )
    OrderItem.objects.create(
        order=order,
        product=product,
        start_time=timezone.now() - timedelta(hours=2),
        end_time=timezone.now() + timedelta(hours=22),
        duration_days=1,
        provision_trigger_time=timezone.now() - timedelta(days=1),
        unit_price_usd=Decimal("100.00"),
        state=OrderState.ACTIVE,
    )
    return order


@pytest.fixture
def client_customer_a(customer_a: User) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=customer_a)
    return client


@pytest.fixture
def client_customer_b(customer_b: User) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=customer_b)
    return client


@pytest.fixture
def client_staff(staff_user: User) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=staff_user)
    return client


@pytest.fixture
def client_staff_two(staff_user_two: User) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=staff_user_two)
    return client


@pytest.fixture
def admin_user() -> User:
    return User.objects.create_user(
        email="support-admin@example.com",
        password="Admin123!",
        first_name="Admin",
        last_name="Ops",
        role=UserRole.ADMIN,
        email_verified=True,
    )


@pytest.fixture
def client_admin(admin_user: User) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=admin_user)
    return client


def test_customer_can_create_ticket_and_list_own(
    client_customer_a: APIClient,
    customer_a_order: Order,
):
    create_response = client_customer_a.post(
        "/api/v1/support/tickets",
        {
            "order_id": str(customer_a_order.id),
            "subject": "Unable to access console",
            "category": "connectivity",
            "priority": "HIGH",
            "message": "Console URL times out for node-01.",
        },
        format="json",
    )
    assert create_response.status_code == 201
    payload = create_response.json()
    assert payload["subject"] == "Unable to access console"
    assert payload["status"] == "OPEN"
    assert len(payload["messages"]) == 1

    list_response = client_customer_a.get("/api/v1/support/tickets")
    assert list_response.status_code == 200
    list_payload = list_response.json()["results"]
    assert len(list_payload) == 1
    assert list_payload[0]["subject"] == "Unable to access console"


def test_customer_cannot_read_other_customer_ticket(
    client_customer_a: APIClient,
    client_customer_b: APIClient,
):
    created = client_customer_a.post(
        "/api/v1/support/tickets",
        {
            "subject": "Lab not loading",
            "message": "Facing issue on launch.",
        },
        format="json",
    )
    ticket_id = created.json()["id"]
    other_response = client_customer_b.get(f"/api/v1/support/tickets/{ticket_id}")
    assert other_response.status_code == 404


def test_staff_can_list_and_read_tickets(
    client_customer_a: APIClient,
    client_staff: APIClient,
):
    client_customer_a.post(
        "/api/v1/support/tickets",
        {
            "subject": "Need billing clarification",
            "message": "Invoice line item seems incorrect.",
        },
        format="json",
    )

    list_response = client_staff.get("/api/v1/admin/support/tickets")
    assert list_response.status_code == 200
    assert len(list_response.json()["results"]) == 1

    ticket_id = list_response.json()["results"][0]["id"]
    detail_response = client_staff.get(f"/api/v1/admin/support/tickets/{ticket_id}")
    assert detail_response.status_code == 200
    assert detail_response.json()["subject"] == "Need billing clarification"


def test_staff_reply_visible_to_customer_and_sets_pending_customer(
    client_customer_a: APIClient,
    client_staff: APIClient,
):
    created = client_customer_a.post(
        "/api/v1/support/tickets",
        {
            "subject": "Packet loss in lab",
            "message": "Seeing 20 percent packet loss.",
        },
        format="json",
    )
    ticket_id = created.json()["id"]

    response = client_staff.post(
        f"/api/v1/admin/support/tickets/{ticket_id}/messages",
        {"message": "We are checking switch telemetry now."},
        format="json",
    )
    assert response.status_code == 201

    customer_detail = client_customer_a.get(f"/api/v1/support/tickets/{ticket_id}")
    assert customer_detail.status_code == 200
    detail_payload = customer_detail.json()
    assert detail_payload["status"] == "PENDING_CUSTOMER"
    assert len(detail_payload["messages"]) == 3
    assert detail_payload["messages"][-2]["body"] == "We are checking switch telemetry now."
    assert detail_payload["messages"][-1]["body"].startswith("[STATUS_UPDATE] OPEN -> PENDING CUSTOMER at ")


def test_staff_can_update_ticket_status_priority_and_assignment(
    client_customer_a: APIClient,
    client_staff: APIClient,
    staff_user: User,
):
    created = client_customer_a.post(
        "/api/v1/support/tickets",
        {
            "subject": "Need extension support",
            "message": "Please help extend active lab.",
        },
        format="json",
    )
    ticket_id = created.json()["id"]

    update_response = client_staff.patch(
        f"/api/v1/admin/support/tickets/{ticket_id}/update",
        {
            "status": "IN_PROGRESS",
            "priority": "URGENT",
            "assigned_to_self": True,
            "category": "extension",
        },
        format="json",
    )
    assert update_response.status_code == 200
    payload = update_response.json()
    assert payload["status"] == SupportTicketStatus.IN_PROGRESS
    assert payload["priority"] == "URGENT"
    assert payload["category"] == "extension"
    assert payload["assigned_to_id"] == str(staff_user.id)

    ticket = SupportTicket.objects.get(id=ticket_id)
    assert ticket.assigned_to_id == staff_user.id
    assert SupportTicketMessage.objects.filter(ticket=ticket).count() == 2


def test_customer_reply_sets_support_pending(
    client_customer_a: APIClient,
    client_staff: APIClient,
):
    created = client_customer_a.post(
        "/api/v1/support/tickets",
        {
            "subject": "Need investigation",
            "message": "Initial note from customer",
        },
        format="json",
    )
    ticket_id = created.json()["id"]

    client_staff.post(
        f"/api/v1/admin/support/tickets/{ticket_id}/messages",
        {"message": "Please share more logs."},
        format="json",
    )

    response = client_customer_a.post(
        f"/api/v1/support/tickets/{ticket_id}/messages",
        {"message": "Attached logs from the lab."},
        format="json",
    )
    assert response.status_code == 201

    detail = client_customer_a.get(f"/api/v1/support/tickets/{ticket_id}")
    assert detail.status_code == 200
    assert detail.json()["status"] == "SUPPORT_PENDING"


def test_staff_can_close_ticket_with_closure_summary(
    client_customer_a: APIClient,
    client_staff: APIClient,
):
    created = client_customer_a.post(
        "/api/v1/support/tickets",
        {
            "subject": "Cannot access console",
            "message": "Session fails at login.",
        },
        format="json",
    )
    ticket_id = created.json()["id"]

    response = client_staff.patch(
        f"/api/v1/admin/support/tickets/{ticket_id}/update",
        {
            "status": "CLOSED",
            "problem_description": "Console auth token was expired.",
            "troubleshooting_done": "Validated account, recreated session token, reran access sync.",
            "resolution_summary": "Customer can now access console successfully.",
        },
        format="json",
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "CLOSED"
    assert payload["problem_description"] == "Console auth token was expired."
    assert payload["resolution_summary"] == "Customer can now access console successfully."


def test_staff_cannot_close_ticket_without_required_closure_fields(
    client_customer_a: APIClient,
    client_staff: APIClient,
):
    created = client_customer_a.post(
        "/api/v1/support/tickets",
        {
            "subject": "API timeout",
            "message": "Timeout in provisioning callback.",
        },
        format="json",
    )
    ticket_id = created.json()["id"]

    response = client_staff.patch(
        f"/api/v1/admin/support/tickets/{ticket_id}/update",
        {"status": "CLOSED"},
        format="json",
    )
    assert response.status_code == 400
    payload = response.json()
    assert "missing_fields" in payload


def test_closed_ticket_requires_reopen_before_customer_can_message(
    client_customer_a: APIClient,
    client_staff: APIClient,
):
    created = client_customer_a.post(
        "/api/v1/support/tickets",
        {
            "subject": "Need final confirmation",
            "message": "Please close once resolved.",
        },
        format="json",
    )
    ticket_id = created.json()["id"]
    client_staff.patch(
        f"/api/v1/admin/support/tickets/{ticket_id}/update",
        {
            "status": "CLOSED",
            "problem_description": "Issue isolated to stale cache.",
            "troubleshooting_done": "Cache reset and health checks completed.",
            "resolution_summary": "Service restored and validated.",
        },
        format="json",
    )

    blocked = client_customer_a.post(
        f"/api/v1/support/tickets/{ticket_id}/messages",
        {"message": "I still have an issue."},
        format="json",
    )
    assert blocked.status_code == 409
    assert "Reopen" in blocked.json()["detail"]

    reopened = client_staff.patch(
        f"/api/v1/admin/support/tickets/{ticket_id}/update",
        {"status": "SUPPORT_PENDING"},
        format="json",
    )
    assert reopened.status_code == 200

    allowed = client_customer_a.post(
        f"/api/v1/support/tickets/{ticket_id}/messages",
        {"message": "Issue persists after closure."},
        format="json",
    )
    assert allowed.status_code == 201


def test_closed_ticket_requires_reopen_before_staff_can_message(
    client_customer_a: APIClient,
    client_staff: APIClient,
):
    created = client_customer_a.post(
        "/api/v1/support/tickets",
        {
            "subject": "Close and reopen flow",
            "message": "Testing closure behavior.",
        },
        format="json",
    )
    ticket_id = created.json()["id"]
    client_staff.patch(
        f"/api/v1/admin/support/tickets/{ticket_id}/update",
        {
            "status": "CLOSED",
            "problem_description": "Issue reproduced and root cause found.",
            "troubleshooting_done": "Applied mitigation and verified alerts.",
            "resolution_summary": "Incident closed after validation.",
        },
        format="json",
    )

    blocked = client_staff.post(
        f"/api/v1/admin/support/tickets/{ticket_id}/messages",
        {"message": "Posting after closed without reopen."},
        format="json",
    )
    assert blocked.status_code == 409
    assert "Reopen" in blocked.json()["detail"]


def test_status_change_is_auto_logged_as_audit_message(
    client_customer_a: APIClient,
    client_staff: APIClient,
):
    created = client_customer_a.post(
        "/api/v1/support/tickets",
        {
            "subject": "Audit trail check",
            "message": "Initial customer message.",
        },
        format="json",
    )
    ticket_id = created.json()["id"]

    response = client_staff.post(
        f"/api/v1/admin/support/tickets/{ticket_id}/messages",
        {"message": "Support response with status transition."},
        format="json",
    )
    assert response.status_code == 201

    detail = client_customer_a.get(f"/api/v1/support/tickets/{ticket_id}")
    assert detail.status_code == 200
    messages = detail.json()["messages"]
    assert len(messages) == 3

    audit_message = messages[-1]["body"]
    assert re.match(
        r"^\[STATUS_UPDATE\] OPEN -> PENDING CUSTOMER at \d{4}-\d{2}-\d{2} "
        r"\d{2}:\d{2}:\d{2} .+$",
        audit_message,
    )


def test_customer_support_summary_tracks_unread_from_staff(
    client_customer_a: APIClient,
    client_staff: APIClient,
):
    created = client_customer_a.post(
        "/api/v1/support/tickets",
        {
            "subject": "Need support response",
            "message": "Initial customer note.",
        },
        format="json",
    )
    ticket_id = created.json()["id"]

    client_staff.post(
        f"/api/v1/admin/support/tickets/{ticket_id}/messages",
        {"message": "Support reply for follow-up."},
        format="json",
    )

    summary_response = client_customer_a.get("/api/v1/support/summary")
    assert summary_response.status_code == 200
    payload = summary_response.json()
    assert payload["open_count"] == 1
    assert payload["pending_customer_count"] == 1
    assert payload["unread_from_staff_count"] == 1


def test_staff_support_summary_tracks_unread_from_customer(
    client_customer_a: APIClient,
    client_staff: APIClient,
):
    client_customer_a.post(
        "/api/v1/support/tickets",
        {
            "subject": "Customer waiting",
            "message": "Please investigate this issue.",
        },
        format="json",
    )

    summary_response = client_staff.get("/api/v1/admin/support/summary")
    assert summary_response.status_code == 200
    payload = summary_response.json()
    assert payload["open_count"] == 1
    assert payload["unassigned_count"] == 1
    assert payload["unread_from_customer_count"] == 1


def test_staff_can_fetch_support_roster_summary(
    client_customer_a: APIClient,
    client_staff: APIClient,
):
    client_customer_a.post(
        "/api/v1/support/tickets",
        {
            "subject": "Urgent outage",
            "priority": "URGENT",
            "message": "Lab is unreachable.",
        },
        format="json",
    )

    response = client_staff.get("/api/v1/admin/support/roster")

    assert response.status_code == 200
    payload = response.json()
    assert "coverage_percent" in payload
    assert "on_shift_now" in payload
    assert "standby_engineers" in payload
    assert "team_load" in payload
    assert len(payload["alerts"]) >= 1


def test_customer_cannot_fetch_support_roster_summary(
    client_customer_a: APIClient,
):
    response = client_customer_a.get("/api/v1/admin/support/roster")
    assert response.status_code == 403


def test_customer_can_submit_custom_lab_request_and_staff_can_see_details(
    client_customer_a: APIClient,
    client_staff: APIClient,
):
    response = client_customer_a.post(
        "/api/v1/support/custom-lab-requests",
        {
            "lab_objective": "Certification Prep (CCIE Enterprise)",
            "estimated_node_count": 18,
            "specific_technologies": ["Cisco", "Juniper", "Fortinet"],
            "team_size": 4,
            "estimated_duration": "1 month",
            "additional_requirements": "Need dual-ISP edge, BGP, MPLS, and firewall failover scenarios.",
            "attachment_files": [
                {
                    "name": "topology-v3.png",
                    "size_bytes": 842321,
                    "mime_type": "image/png",
                }
            ],
        },
        format="json",
    )
    assert response.status_code == 201
    payload = response.json()
    assert payload["category"] == "CUSTOM_LAB_REQUEST"
    assert payload["subject"] == "Custom Lab Request: Certification Prep (CCIE Enterprise)"
    assert payload["status"] == "OPEN"
    assert len(payload["messages"]) == 1
    assert "Requested technologies: Cisco, Juniper, Fortinet" in payload["messages"][0]["body"]
    assert "Customer contact:" in payload["messages"][0]["body"]

    staff_list = client_staff.get("/api/v1/admin/support/tickets")
    assert staff_list.status_code == 200
    tickets = staff_list.json()["results"]
    assert len(tickets) == 1
    assert tickets[0]["category"] == "CUSTOM_LAB_REQUEST"
    assert tickets[0]["subject"] == "Custom Lab Request: Certification Prep (CCIE Enterprise)"


def test_custom_lab_request_validates_required_fields(client_customer_a: APIClient):
    response = client_customer_a.post(
        "/api/v1/support/custom-lab-requests",
        {
            "lab_objective": "",
            "estimated_node_count": 0,
            "specific_technologies": [],
            "estimated_duration": "",
        },
        format="json",
    )
    assert response.status_code == 400
    payload = response.json()
    assert "lab_objective" in payload
    assert "estimated_node_count" in payload
    assert "specific_technologies" in payload
    assert "estimated_duration" in payload


def test_staff_can_fetch_live_roster_schedule(client_staff: APIClient):
    response = client_staff.get("/api/v1/admin/support/roster/schedule")
    assert response.status_code == 200
    payload = response.json()
    assert "week_start" in payload
    assert "week_end" in payload
    assert len(payload["assignments"]) == 21
    assert len(payload["shift_rows"]) == 3
    assert "coverage_percent" in payload
    assert "team_load" in payload


def test_staff_can_create_and_list_swap_request(
    client_staff: APIClient,
    staff_user: User,
    staff_user_two: User,
):
    schedule = client_staff.get("/api/v1/admin/support/roster/schedule").json()
    assignment = next(
        entry
        for entry in schedule["assignments"]
        if entry["engineer_id"] == str(staff_user.id)
    )

    create_response = client_staff.post(
        "/api/v1/admin/support/roster/swap-requests",
        {
            "assignment_id": assignment["id"],
            "target_engineer_id": str(staff_user_two.id),
            "target_day_index": 4,
            "target_shift_key": "AFTERNOON",
            "reason": "Medical appointment overlap.",
        },
        format="json",
    )
    assert create_response.status_code == 201
    created = create_response.json()
    assert created["status"] == SupportSwapRequestStatus.NEW
    assert created["target_engineer_id"] == str(staff_user_two.id)

    assignment_row = SupportRosterAssignment.objects.get(id=assignment["id"])
    assert assignment_row.status == SupportShiftStatus.PENDING

    list_response = client_staff.get("/api/v1/admin/support/roster/swap-requests")
    assert list_response.status_code == 200
    rows = list_response.json()["results"]
    assert len(rows) >= 1
    assert rows[0]["id"] == created["id"]


def test_staff_can_review_approve_and_decline_swap_request(
    client_staff: APIClient,
    staff_user: User,
    staff_user_two: User,
):
    schedule = client_staff.get("/api/v1/admin/support/roster/schedule").json()
    assignment = next(
        entry
        for entry in schedule["assignments"]
        if entry["engineer_id"] == str(staff_user.id)
    )
    created = client_staff.post(
        "/api/v1/admin/support/roster/swap-requests",
        {
            "assignment_id": assignment["id"],
            "target_engineer_id": str(staff_user_two.id),
            "reason": "Shift conflict",
        },
        format="json",
    ).json()

    review = client_staff.patch(
        f"/api/v1/admin/support/roster/swap-requests/{created['id']}",
        {"action": "REVIEW", "review_notes": "Reviewing coverage impact."},
        format="json",
    )
    assert review.status_code == 200
    assert review.json()["status"] == SupportSwapRequestStatus.REVIEW

    approve = client_staff.patch(
        f"/api/v1/admin/support/roster/swap-requests/{created['id']}",
        {"action": "APPROVE", "review_notes": "Approved."},
        format="json",
    )
    assert approve.status_code == 200
    assert approve.json()["status"] == SupportSwapRequestStatus.APPROVED
    assignment_row = SupportRosterAssignment.objects.get(id=assignment["id"])
    assert assignment_row.engineer_id == staff_user_two.id
    assert assignment_row.status == SupportShiftStatus.CONFIRMED

    refreshed_schedule = client_staff.get("/api/v1/admin/support/roster/schedule").json()
    assignment_for_decline = next(
        entry
        for entry in refreshed_schedule["assignments"]
        if entry["engineer_id"] == str(staff_user.id)
    )
    created_decline = client_staff.post(
        "/api/v1/admin/support/roster/swap-requests",
        {
            "assignment_id": assignment_for_decline["id"],
            "reason": "Another conflict",
        },
        format="json",
    ).json()
    decline = client_staff.patch(
        f"/api/v1/admin/support/roster/swap-requests/{created_decline['id']}",
        {"action": "DECLINE", "review_notes": "Insufficient backup."},
        format="json",
    )
    assert decline.status_code == 200
    assert decline.json()["status"] == SupportSwapRequestStatus.DECLINED


def test_staff_can_cancel_swap_request_and_restore_assignment_status(
    client_staff: APIClient,
    staff_user: User,
):
    schedule = client_staff.get("/api/v1/admin/support/roster/schedule").json()
    assignment = next(
        entry
        for entry in schedule["assignments"]
        if entry["engineer_id"] == str(staff_user.id)
    )
    created = client_staff.post(
        "/api/v1/admin/support/roster/swap-requests",
        {
            "assignment_id": assignment["id"],
            "reason": "Need personal leave.",
        },
        format="json",
    )
    assert created.status_code == 201

    assignment_row = SupportRosterAssignment.objects.get(id=assignment["id"])
    assert assignment_row.status == SupportShiftStatus.PENDING

    cancelled = client_staff.patch(
        f"/api/v1/admin/support/roster/swap-requests/{created.json()['id']}",
        {"action": "CANCEL"},
        format="json",
    )
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == SupportSwapRequestStatus.CANCELLED

    assignment_row.refresh_from_db()
    assert assignment_row.status == SupportShiftStatus.CONFIRMED


def test_staff_can_transfer_assignment_directly(
    client_staff: APIClient,
    staff_user_two: User,
):
    schedule = client_staff.get("/api/v1/admin/support/roster/schedule").json()
    assignment = next(entry for entry in schedule["assignments"] if entry["engineer_id"] is not None)
    response = client_staff.post(
        "/api/v1/admin/support/roster/transfer",
        {
            "assignment_id": assignment["id"],
            "to_engineer_id": str(staff_user_two.id),
            "set_pending": True,
        },
        format="json",
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["engineer_id"] == str(staff_user_two.id)
    assert payload["status"] == SupportShiftStatus.PENDING


def test_customer_cannot_access_live_roster_endpoints(client_customer_a: APIClient):
    schedule = client_customer_a.get("/api/v1/admin/support/roster/schedule")
    assert schedule.status_code == 403
    swaps = client_customer_a.get("/api/v1/admin/support/roster/swap-requests")
    assert swaps.status_code == 403


def test_staff_can_check_in_and_check_out_presence_for_own_shift(
    client_staff: APIClient,
    staff_user: User,
):
    schedule = client_staff.get("/api/v1/admin/support/roster/schedule").json()
    assignment = next(entry for entry in schedule["assignments"] if entry["engineer_id"] == str(staff_user.id))

    check_in = client_staff.post(
        "/api/v1/admin/support/roster/presence/check-in",
        {"assignment_id": assignment["id"], "note": "Starting shift now."},
        format="json",
    )
    assert check_in.status_code == 200
    assert check_in.json()["is_online"] is True
    assert check_in.json()["assignment_id"] == assignment["id"]

    week_start = schedule["week_start"]
    live = client_staff.get("/api/v1/admin/support/roster/presence", {"week_start": week_start})
    assert live.status_code == 200
    payload = live.json()
    assert payload["online_count"] >= 1
    assert any(row["assignment_id"] == assignment["id"] for row in payload["online_now"])

    check_out = client_staff.post(
        "/api/v1/admin/support/roster/presence/check-out",
        {"assignment_id": assignment["id"], "note": "Shift ended."},
        format="json",
    )
    assert check_out.status_code == 200
    assert check_out.json()["is_online"] is False

    status_row = SupportRosterPresenceStatus.objects.get(assignment_id=assignment["id"])
    assert status_row.is_online is False
    assert status_row.last_check_in_at is not None
    assert status_row.last_check_out_at is not None


def test_only_owner_or_roster_manager_can_update_presence(
    client_staff: APIClient,
    client_staff_two: APIClient,
    staff_user: User,
    staff_user_two: User,
):
    schedule = client_staff.get("/api/v1/admin/support/roster/schedule").json()
    assignment = next(entry for entry in schedule["assignments"] if entry["engineer_id"] == str(staff_user.id))

    forbidden = client_staff_two.post(
        "/api/v1/admin/support/roster/presence/check-in",
        {"assignment_id": assignment["id"], "note": "Attempting override"},
        format="json",
    )
    assert forbidden.status_code == 403

    SupportEngineerProfile.objects.update_or_create(
        user=staff_user_two,
        defaults={
            "title": "Roster Lead",
            "location": "Remote",
            "timezone": "UTC",
            "hours_per_week": 40,
            "can_manage_roster": True,
            "is_roster_active": True,
        },
    )
    allowed = client_staff_two.post(
        "/api/v1/admin/support/roster/presence/check-in",
        {"assignment_id": assignment["id"], "note": "Manager override."},
        format="json",
    )
    assert allowed.status_code == 200
    assert allowed.json()["is_online"] is True


def test_roster_summary_reports_active_shift_presence_mismatch(
    client_staff: APIClient,
    staff_user: User,
):
    schedule = client_staff.get("/api/v1/admin/support/roster/schedule").json()
    active_assignment = next((entry for entry in schedule["assignments"] if entry["status"] == "ACTIVE"), None)
    if active_assignment is None:
        active_assignment = next(entry for entry in schedule["assignments"] if entry["engineer_id"] == str(staff_user.id))

    client_staff.post(
        "/api/v1/admin/support/roster/presence/check-out",
        {"assignment_id": active_assignment["id"], "note": "Unavailable due to emergency."},
        format="json",
    )

    summary = client_staff.get("/api/v1/admin/support/roster")
    assert summary.status_code == 200
    payload = summary.json()
    assert payload["online_count"] >= 0
    assert "active_shift_covered_live" in payload


def test_admin_can_create_and_update_support_engineer_profiles(
    client_admin: APIClient,
    client_staff: APIClient,
):
    forbidden = client_staff.post(
        "/api/v1/admin/support/roster/engineers",
        {
            "email": "jordan.potter@example.com",
            "first_name": "Jordan",
            "last_name": "Potter",
            "role": UserRole.L1_SUPPORT,
            "title": "Network Support Engineer",
            "timezone": "UTC",
            "can_manage_roster": False,
        },
        format="json",
    )
    assert forbidden.status_code == 403

    created = client_admin.post(
        "/api/v1/admin/support/roster/engineers",
        {
            "email": "jordan.potter@example.com",
            "first_name": "Jordan",
            "last_name": "Potter",
            "role": UserRole.L1_SUPPORT,
            "title": "Network Support Engineer",
            "timezone": "UTC",
            "can_manage_roster": True,
            "hours_per_week": 40,
            "is_roster_active": True,
        },
        format="json",
    )
    assert created.status_code == 201
    payload = created.json()
    assert payload["email"] == "jordan.potter@example.com"
    assert payload["profile"]["can_manage_roster"] is True

    roster_manager_id = payload["id"]
    patch_response = client_admin.patch(
        f"/api/v1/admin/support/roster/engineers/{roster_manager_id}",
        {"title": "Senior Network Support Engineer", "hours_per_week": 36},
        format="json",
    )
    assert patch_response.status_code == 200
    updated = patch_response.json()
    assert updated["profile"]["title"] == "Senior Network Support Engineer"
    assert updated["profile"]["hours_per_week"] == 36

    listing = client_staff.get("/api/v1/admin/support/roster/engineers")
    assert listing.status_code == 200
    assert len(listing.json()["results"]) >= 1


def test_designated_roster_manager_can_update_shift_timings(
    client_admin: APIClient,
    client_staff: APIClient,
    client_staff_two: APIClient,
    staff_user_two: User,
):
    SupportEngineerProfile.objects.update_or_create(
        user=staff_user_two,
        defaults={
            "title": "Support Engineer",
            "timezone": "UTC",
            "location": "Remote",
            "hours_per_week": 40,
            "can_manage_roster": True,
            "is_roster_active": True,
        },
    )

    no_access = client_staff.put(
        "/api/v1/admin/support/roster/shifts",
        {
            "shifts": [
                {"shift_key": "MORNING", "label": "Morning", "start_time": "05:00", "end_time": "13:00"},
                {"shift_key": "AFTERNOON", "label": "Afternoon", "start_time": "13:00", "end_time": "21:00"},
                {"shift_key": "NIGHT", "label": "Night", "start_time": "21:00", "end_time": "05:00"},
            ]
        },
        format="json",
    )
    assert no_access.status_code == 403

    updated = client_staff_two.put(
        "/api/v1/admin/support/roster/shifts",
        {
            "shifts": [
                {"shift_key": "MORNING", "label": "Morning", "start_time": "05:00", "end_time": "13:00"},
                {"shift_key": "AFTERNOON", "label": "Afternoon", "start_time": "13:00", "end_time": "21:00"},
                {"shift_key": "NIGHT", "label": "Night", "start_time": "21:00", "end_time": "05:00"},
            ]
        },
        format="json",
    )
    assert updated.status_code == 200
    assert SupportShiftConfig.objects.get(shift_key="MORNING").start_time.isoformat(timespec="minutes") == "05:00"

    schedule = client_admin.get("/api/v1/admin/support/roster/schedule")
    assert schedule.status_code == 200
    morning_row = next(row for row in schedule.json()["shift_rows"] if row["key"] == "MORNING")
    assert morning_row["time_range"] == "05:00 - 13:00"


def test_admin_can_bootstrap_engineers_and_generate_full_week_coverage(
    client_admin: APIClient,
):
    bootstrap = client_admin.post(
        "/api/v1/admin/support/roster/plans/bootstrap",
        {
            "engineers": [
                "Sanskar Sanjwani",
                "Gurpreet Kochar",
                "Shubham Sharma",
                "Jordan Potter",
                "Abhishek Sharma",
                "Yogesh Anand",
            ]
        },
        format="json",
    )
    assert bootstrap.status_code == 200
    assert bootstrap.json()["created_or_updated_count"] == 6

    week_start = timezone.localdate() - timedelta(days=timezone.localdate().weekday())
    generate = client_admin.post(
        "/api/v1/admin/support/roster/plans/generate",
        {"week_start": week_start.isoformat()},
        format="json",
    )
    assert generate.status_code == 200
    payload = generate.json()
    assert payload["coverage_percent"] == 100.0
    assert payload["pending_gap_slots"] == 0
    assert len(payload["assignments"]) == 21
    assert all(row["engineer_id"] is not None for row in payload["assignments"])


def test_admin_can_bulk_assign_days_and_dates_for_week_plan(
    client_admin: APIClient,
    staff_user: User,
    staff_user_two: User,
):
    week_start = timezone.localdate() - timedelta(days=timezone.localdate().weekday())
    generate = client_admin.post(
        "/api/v1/admin/support/roster/plans/generate",
        {"week_start": week_start.isoformat()},
        format="json",
    )
    assert generate.status_code == 200

    bulk = client_admin.post(
        "/api/v1/admin/support/roster/plans/bulk-assignments",
        {
            "week_start": week_start.isoformat(),
            "assignments": [
                {
                    "day_index": 0,
                    "shift_key": "MORNING",
                    "engineer_id": str(staff_user.id),
                    "status": "CONFIRMED",
                },
                {
                    "day_index": 0,
                    "shift_key": "AFTERNOON",
                    "engineer_id": str(staff_user_two.id),
                    "status": "CONFIRMED",
                },
            ],
        },
        format="json",
    )
    assert bulk.status_code == 200

    schedule = client_admin.get("/api/v1/admin/support/roster/schedule", {"week_start": week_start.isoformat()})
    assert schedule.status_code == 200
    rows = schedule.json()["assignments"]
    monday_morning = next(row for row in rows if row["day_index"] == 0 and row["shift_key"] == "MORNING")
    monday_afternoon = next(row for row in rows if row["day_index"] == 0 and row["shift_key"] == "AFTERNOON")
    assert monday_morning["engineer_id"] == str(staff_user.id)
    assert monday_afternoon["engineer_id"] == str(staff_user_two.id)
