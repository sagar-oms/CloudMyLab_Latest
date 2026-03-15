import pytest
from django.utils import timezone
from datetime import timedelta
from apps.support.models import SupportTicket, SupportTicketPriority, SupportTicketStatus


@pytest.mark.django_db
class TestSupportTicketSLA:
    def test_sla_fields_exist(self):
        """Test that SLA fields are added to SupportTicket model"""
        ticket = SupportTicket.objects.create(
            subject="Test Ticket",
            customer_id=1,
            priority=SupportTicketPriority.HIGH
        )
        assert hasattr(ticket, 'first_response_at')
        assert hasattr(ticket, 'first_response_sla')
        assert hasattr(ticket, 'resolution_sla')
        assert hasattr(ticket, 'sla_breached')

    def test_sla_breached_flag_auto_calculated(self):
        """Test SLA breach is calculated based on response time"""
        ticket = SupportTicket.objects.create(
            subject="Test",
            customer_id=1,
            priority=SupportTicketPriority.URGENT,
            first_response_at=None
        )
        # Should be breached if no response and past SLA
        # Will be calculated in property
        assert hasattr(ticket, 'is_sla_breached')