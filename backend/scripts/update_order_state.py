import os
import sys
import django

# Setup Django standalone script environment
sys.path.append('/app')
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings.development')
django.setup()

from apps.orders.models import Order
from apps.orders.services.state_machine import OrderStateMachine
from django.contrib.auth import get_user_model

def main():
    User = get_user_model()
    admin = User.objects.filter(is_superuser=True).first()
    if not admin:
        print("No superuser found. Create one using createsuperuser.")
    else:
        admin.set_password('admin123')
        admin.save()
        print(f"Admin User ID: {admin.id}")
        print(f"Admin Username/Email: {admin.email}")
        print("Admin Password: admin123")
        
    order_id_part = "d470f"
    try:
        order = Order.objects.get(id__icontains=order_id_part)
        print(f"Found Order: {order.id}")
        print(f"Current State: {order.state}")
        
        if order.state == 'PROVISIONING_SCHEDULED':
            machine = OrderStateMachine(order)
            machine.transition('PROVISIONING', triggered_by='staff', notes='Manual transition via python script')
            print("Order successfully transitioned to PROVISIONING.")
        else:
            print(f"Order is already in {order.state}, not PROVISIONING_SCHEDULED.")
    except Exception as e:
        print(f"Error finding/updating order: {e}")

if __name__ == "__main__":
    main()
