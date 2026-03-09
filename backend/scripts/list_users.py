import os
import sys
import django


sys.path.append('/app')
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings.development')
django.setup()

from django.contrib.auth import get_user_model

def main():
    User = get_user_model()
    users = User.objects.all().order_by('-created_at')
    print(f"{'ID':<12} | {'Email':<30} | {'First Name':<15} | {'Last Name':<15} | {'Active':<6} | {'Staff':<6} | {'Joined':<16}")
    print("-" * 115)
    
    for u in users:
        joined = u.created_at.strftime('%Y-%m-%d %H:%M') if getattr(u, 'created_at', None) else "N/A"
        print(f"{str(u.id)[:8] + '...':<12} | {u.email:<30} | {str(u.first_name)[:15]:<15} | {str(u.last_name)[:15]:<15} | {str(u.is_active):<6} | {str(u.is_staff):<6} | {joined:<16}")
    
    print(f"\nTotal Users: {users.count()}")

if __name__ == "__main__":
    main()
