import sys
import os
import django

sys.path.append('/app')
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings.development')
django.setup()

from django.contrib.auth import get_user_model

def main():
    if len(sys.argv) < 2:
        print("Usage: python scripts/delete_user.py <email>")
        sys.exit(1)
        
    email = sys.argv[1].strip()
    User = get_user_model()
    
    try:
        user = User.objects.get(email=email)
        print(f"Warning: You are about to delete user {user.email} (ID: {user.id})")
        print("This action is irreversible and might fail if they have protected related data (like Orders).")
        
        user.delete()
        print(f"Successfully deleted user {email}.")
    except User.DoesNotExist:
        print(f"Error: User with email '{email}' not found.")
    except Exception as e:
        print(f"Failed to delete user: {e}")

if __name__ == "__main__":
    main()
