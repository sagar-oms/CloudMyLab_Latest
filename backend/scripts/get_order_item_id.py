import os
import sys
import django

# Setup Django standalone script environment
sys.path.append('/app')
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings.development')
django.setup()

from apps.orders.models import Order

def main():
    if len(sys.argv) < 2:
        print("Usage: python scripts/get_order_item_id.py <order_id>")
        sys.exit(1)
        
    order_id_raw = sys.argv[1]
    # Normalize order id (e.g. #CML-D470F -> d470f)
    order_id_part = order_id_raw.replace('#', '').replace('CML-', '').replace('cml-', '').lower().strip()
    
    try:
        # We use icontains because the input might be a partial UUID or the CML-ID
        order = Order.objects.get(id__icontains=order_id_part)
        print(f"Order: {order.id}")
        
        items = order.items.all()
        if not items.exists():
            print("Error: Order has no items.")
            return

        for item in items:
            print(f"Product: {item.product.name}")
            print(f"OrderItem ID: {item.id}")
            print("-" * 20)
            
    except Order.DoesNotExist:
        print(f"Error: Could not find order matching ID '{order_id_part}' (from input '{order_id_raw}').")
    except Order.MultipleObjectsReturned:
        print(f"Error: Multiple orders matched '{order_id_part}'. Please provide a more specific ID.")
    except Exception as e:
        print(f"Unexpected Error: {e}")

if __name__ == "__main__":
    main()
