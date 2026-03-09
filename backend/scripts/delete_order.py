import sys
import os
import django

sys.path.append('/app')
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings.development')
django.setup()

from apps.orders.models import Order

def main():
    if len(sys.argv) < 2:
        print("Usage: python scripts/delete_order.py <order_id>")
        sys.exit(1)
        
    order_id_raw = sys.argv[1].strip()
    order_id_part = order_id_raw.replace('#', '').replace('CML-', '').replace('cml-', '').lower()
    
    try:
        order = Order.objects.get(id__icontains=order_id_part)
        print(f"Warning: You are about to completely delete Order {order.id} (Display ID: CML-{str(order.id)[:8].upper()}).")
        print("This action is irreversible and drops all associated items, history, and records.")
        
        order.delete()
        print(f"Successfully deleted order matching '{order_id_raw}'.")
    except Order.DoesNotExist:
        print(f"Error: Order matching '{order_id_part}' not found.")
    except Order.MultipleObjectsReturned:
        print(f"Error: Multiple orders matched '{order_id_part}'. Please provide a more specific ID.")
    except Exception as e:
        print(f"Failed to delete order: {e}")

if __name__ == "__main__":
    main()
