from django.db.models.signals import post_save
from django.dispatch import receiver

from apps.awx.services import AWXService
from apps.orders.models import OrderItem, OrderState


@receiver(post_save, sender=OrderItem)
def trigger_provisioning_on_state_change(sender, instance, created, **kwargs):
    if instance.state == OrderState.PROVISIONING and not instance.current_awx_job_id:
        # Launch provisioning job directly
        awx = AWXService()
        try:
            awx.launch_provision_job(instance)
        except Exception as e:
            # Log error or handle
            pass