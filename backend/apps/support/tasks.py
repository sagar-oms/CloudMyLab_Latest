from celery import shared_task


@shared_task
def check_sla_breaches():
    """Check for SLA breaches and mark tickets accordingly"""
    from apps.support.models import SupportTicket, SupportTicketStatus

    tickets = SupportTicket.objects.filter(
        status__in=[
            SupportTicketStatus.OPEN,
            SupportTicketStatus.IN_PROGRESS,
            SupportTicketStatus.SUPPORT_PENDING,
        ]
    )

    breached = []
    for ticket in tickets:
        if ticket.is_sla_breached and not ticket.sla_breached:
            ticket.sla_breached = True
            ticket.save(update_fields=["sla_breached"])
            breached.append(str(ticket.id))

    return {"breached_count": len(breached), "tickets": breached}


@shared_task
def send_sla_breach_notifications():
    """Send notifications for SLA breaches"""
    from apps.support.models import SupportTicket

    tickets = SupportTicket.objects.filter(
        sla_breached=True,
        sla_breach_notified=False,
    )

    for ticket in tickets:
        ticket.sla_breach_notified = True
        ticket.save(update_fields=["sla_breach_notified"])

    return {"notified_count": tickets.count()}
