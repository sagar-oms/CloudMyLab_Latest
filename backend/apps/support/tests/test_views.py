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


