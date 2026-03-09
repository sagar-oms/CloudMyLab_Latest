import os
import sys
import django

# Setup Django standalone script environment
sys.path.append('/app')
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings.development')
django.setup()

from apps.orders.models import Order, OrderState
from apps.orders.services.state_machine import OrderStateMachine, InvalidStateTransitionError

def main():
    if len(sys.argv) < 2:
        print("Usage: python scripts/set_order_scheduled.py <order_id>")
        sys.exit(1)
        
    order_id_raw = sys.argv[1]
    # Normalize order id (e.g. #CML-D470F -> d470f)
    order_id_part = order_id_raw.replace('#', '').replace('CML-', '').replace('cml-', '').lower().strip()
    
    try:
        # We use icontains because the input might be a partial UUID or the CML-ID
        order = Order.objects.get(id__icontains=order_id_part)
        print(f"Found Order: {order.id} (Current State: {order.state})")
        
        if order.state == OrderState.PROVISIONING_SCHEDULED:
            print("Order is already in PROVISIONING_SCHEDULED state.")
            return

        print(f"Transitioning order to PROVISIONING_SCHEDULED...")
        
        # Try via state machine first
        try:
            machine = OrderStateMachine(order)
            machine.transition(
                OrderState.PROVISIONING_SCHEDULED, 
                triggered_by='staff', 
                notes='Manual transition via python script'
            )
            print(f"Successfully transitioned to PROVISIONING_SCHEDULED via StateMachine.")
        except InvalidStateTransitionError as e:
            print(f"State machine blocked transition: {e}")
            print("Forcing state change anyway (manual override)...")
            order.state = OrderState.PROVISIONING_SCHEDULED
            order.save(update_fields=['state', 'updated_at'])
            print(f"Successfully forced state to PROVISIONING_SCHEDULED.")
            
    except Order.DoesNotExist:
        print(f"Error: Could not find order matching ID '{order_id_part}' (from input '{order_id_raw}').")
    except Order.MultipleObjectsReturned:
        print(f"Error: Multiple orders matched '{order_id_part}'. Please provide a more specific ID.")
    except Exception as e:
        print(f"Unexpected Error: {e}")

if __name__ == "__main__":
    main()
