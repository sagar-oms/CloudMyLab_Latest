import os
import sys
import django

# Setup Django standalone script environment
sys.path.append('/app')
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings.development')
django.setup()

from apps.orders.models import Order
from apps.awx.services import AWXService

def main():
    if len(sys.argv) < 2:
        print("Usage: python scripts/trigger_destruction.py <order_id>")
        sys.exit(1)
        
    order_id_raw = sys.argv[1]
    # Normalize order id (e.g. #CML-88FFD -> 88ffd)
    order_id_part = order_id_raw.replace('#', '').replace('CML-', '').replace('cml-', '').lower().strip()
    
    try:
        # We use icontains because the input might be a partial UUID or the CML-ID
        order = Order.objects.get(id__icontains=order_id_part)
        print(f"Found Order: {order.id}")
        print(f"Current State: {order.state}")
        
        items = order.items.all()
        if not items.exists():
            print("Error: Order has no items.")
            return
        
        awx = AWXService()
        for item in items:
            try:
                print(f"Triggering destruction for item: {item.id} ({item.product.lab_name})")
                awx_job = awx.launch_destroy_job(item)
                print(f"Successfully launched DESTROY job. AWX Job ID: {awx_job.awx_job_id}")
            except Exception as e:
                print(f"Failed to launch DESTROY job for item {item.id}: {e}")
                
    except Order.DoesNotExist:
        print(f"Error: Could not find order matching ID '{order_id_part}' (from input '{order_id_raw}').")
    except Order.MultipleObjectsReturned:
        print(f"Error: Multiple orders matched '{order_id_part}'. Please provide a more specific ID.")
    except Exception as e:
        print(f"Unexpected Error: {e}")

if __name__ == "__main__":
    main()
