from django.db.models.signals import post_save
from django.dispatch import receiver
from apps.support.models import SupportTicket, SupportTicketStatus


@receiver(post_save, sender=SupportTicket)
def create_survey_on_resolve(sender, instance, **kwargs):
    if instance.status in [SupportTicketStatus.RESOLVED, SupportTicketStatus.CLOSED]:
        from apps.support.models import SupportTicketSurvey
        SupportTicketSurvey.objects.get_or_create(
            ticket=instance,
            defaults={}
        )
