import os
import sys
import django


sys.path.append('/app')
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings.development')
django.setup()

from apps.orders.models import Order

def main():
    orders = Order.objects.select_related('customer').all().order_by('-created_at')
    print(f"{'Order ID':<38} | {'Display ID':<15} | {'Customer Email':<30} | {'State':<25} | {'Amount (USD)':<15} | {'Created At':<16}")
    print("-" * 153)
    
    for o in orders:
        display_id = f"CML-{str(o.id)[:8].upper()}"
        created = o.created_at.strftime('%Y-%m-%d %H:%M') if o.created_at else "N/A"
        print(f"{str(o.id):<38} | {display_id:<15} | {o.customer.email:<30} | {o.state:<25} | {'$'+str(o.total_amount_usd):<15} | {created:<16}")
    
    print(f"\nTotal Orders: {orders.count()}")

if __name__ == "__main__":
    main()
