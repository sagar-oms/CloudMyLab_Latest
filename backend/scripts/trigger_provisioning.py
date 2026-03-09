import os
import sys
import django

# Setup Django standalone script environment
sys.path.append('/app')
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings.development')
django.setup()

from apps.orders.models import Order
from apps.orders.services.state_machine import OrderStateMachine
from apps.awx.services import AWXService
from django.contrib.auth import get_user_model

def main():
    if len(sys.argv) < 2:
        print("Usage: python scripts/trigger_provisioning.py <order_id>")
        sys.exit(1)
        
    order_id_raw = sys.argv[1]
    # Normalize order id (e.g. #CML-D470F -> d470f)
    order_id_part = order_id_raw.replace('#', '').replace('CML-', '').replace('cml-', '').lower().strip()
    
    try:
        # We use icontains because the input might be a partial UUID or the CML-ID
        order = Order.objects.get(id__icontains=order_id_part)
        print(f"Found Order: {order.id}")
        print(f"Current State: {order.state}")
        
        if order.state == 'PROVISIONING_SCHEDULED':
            machine = OrderStateMachine(order)
            machine.transition('PROVISIONING', triggered_by='staff', notes='Manual transition via python script')
            print("Order successfully transitioned to PROVISIONING.")
            
            # Launch the underlying AWX job for the first item
            item = order.items.first()
            if not item:
                print("Error: Order has no items.")
                return
            
            awx = AWXService()
            try:
                awx.launch_provision_job(item)
                print(f"Successfully launched AWX job for item: {item.id}. Job ID: {item.current_awx_job_id}")
            except Exception as e:
                print(f"Failed to launch AWX job for item {item.id}: {e}")
        else:
            print(f"Order is already in {order.state}, not PROVISIONING_SCHEDULED. Will not trigger provisioning.")
            print("If you really need to force launch, adjust the script.")
            
    except Order.DoesNotExist:
        print(f"Error: Could not find order matching ID '{order_id_part}' (from input '{order_id_raw}').")
    except Order.MultipleObjectsReturned:
        print(f"Error: Multiple orders matched '{order_id_part}'. Please provide a more specific ID.")
    except Exception as e:
        print(f"Unexpected Error: {e}")

if __name__ == "__main__":
    main()
