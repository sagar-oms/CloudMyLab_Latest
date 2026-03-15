from __future__ import annotations

from datetime import timedelta
from pathlib import Path

import dj_database_url
from decouple import config

BASE_DIR = Path(__file__).resolve().parents[2]

SECRET_KEY = config("SECRET_KEY", default="unsafe-dev-secret")
DEBUG = config("DEBUG", default=False, cast=bool)
ALLOWED_HOSTS = [host.strip() for host in config("ALLOWED_HOSTS", default="*").split(",") if host]

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "storages",
    "corsheaders",
    "rest_framework",
    "drf_spectacular",
    "django_celery_beat",
    "apps.core",
    "apps.accounts",
    "apps.products",
    "apps.orders",
    "apps.billing",
    "apps.cloud_instances",
    "apps.qa",
    "apps.awx",
    "apps.notifications",
    "apps.audit",
    "apps.support",
    "apps.feedback",
]

AUTH_USER_MODEL = "accounts.User"

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

DATABASES = {
    "default": dj_database_url.parse(
        config("DATABASE_URL", default=f"sqlite:///{BASE_DIR / 'db.sqlite3'}"),
        conn_max_age=600,
    )
}

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
MEDIA_URL = "/media/"
MEDIA_ROOT = BASE_DIR / "media"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

REST_FRAMEWORK = {
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.AllowAny"],
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ],
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(
        minutes=config("JWT_ACCESS_TOKEN_EXPIRY_MINUTES", default=15, cast=int)
    ),
    "REFRESH_TOKEN_LIFETIME": timedelta(
        days=config("JWT_REFRESH_TOKEN_EXPIRY_DAYS", default=7, cast=int)
    ),
}

CORS_ALLOW_ALL_ORIGINS = False

CELERY_BROKER_URL = config("REDIS_URL", default="redis://localhost:6379/0")
CELERY_RESULT_BACKEND = CELERY_BROKER_URL
CELERY_ACCEPT_CONTENT = ["json"]
CELERY_TASK_SERIALIZER = "json"
CELERY_RESULT_SERIALIZER = "json"
CELERY_TIMEZONE = TIME_ZONE

REDIS_URL = config("REDIS_URL", default="redis://localhost:6379/0")
PROVISIONING_LEAD_TIME_MINUTES = config("PROVISIONING_LEAD_TIME_MINUTES", default=120, cast=int)
BOOKING_HORIZON_DAYS = config("BOOKING_HORIZON_DAYS", default=14, cast=int)
DESTROY_MAX_ATTEMPTS = config("DESTROY_MAX_ATTEMPTS", default=3, cast=int)
DESTROY_RETRY_INTERVAL_MINUTES = config("DESTROY_RETRY_INTERVAL_MINUTES", default=10, cast=int)

STRIPE_MOCK_MODE = config("STRIPE_MOCK_MODE", default=True, cast=bool)
STRIPE_SECRET_KEY = config("STRIPE_SECRET_KEY", default="")
STRIPE_WEBHOOK_SECRET = config("STRIPE_WEBHOOK_SECRET", default="")
PROVISIONER_BACKEND = config("PROVISIONER_BACKEND", default="awx")
AWX_MOCK_MODE = config("AWX_MOCK_MODE", default=True, cast=bool)
AWX_BASE_URL = config("AWX_BASE_URL", default="")
AWX_TOKEN = config("AWX_TOKEN", default="")
AWX_VERIFY_TLS = config("AWX_VERIFY_TLS", default=True, cast=bool)
AWX_CALLBACK_URL = config("AWX_CALLBACK_URL", default="")
AWX_CALLBACK_SECRET = config("AWX_CALLBACK_SECRET", default="")
AWX_DEFAULT_PROVISION_TEMPLATE_ID = config(
    "AWX_DEFAULT_PROVISION_TEMPLATE_ID", default=1, cast=int
)
AWX_DEFAULT_DESTROY_TEMPLATE_ID = config(
    "AWX_DEFAULT_DESTROY_TEMPLATE_ID", default=2, cast=int
)
ANSIBLE_QUEUE_NAME = config("ANSIBLE_QUEUE_NAME", default="ansible")
ANSIBLE_PROJECTS_ROOT = config("ANSIBLE_PROJECTS_ROOT", default="/playbooks/projects")
ANSIBLE_DEFAULT_PROJECT = config("ANSIBLE_DEFAULT_PROJECT", default="virtual-labs")
ANSIBLE_DEFAULT_PROVISION_PLAYBOOK = config("ANSIBLE_DEFAULT_PROVISION_PLAYBOOK", default="provision.yml")
ANSIBLE_DEFAULT_DESTROY_PLAYBOOK = config("ANSIBLE_DEFAULT_DESTROY_PLAYBOOK", default="destroy.yml")
ANSIBLE_DEFAULT_INVENTORY = config("ANSIBLE_DEFAULT_INVENTORY", default="")
ANSIBLE_PRIVATE_KEY_PATH = config("ANSIBLE_PRIVATE_KEY_PATH", default="")
ANSIBLE_VAULT_PASSWORD_FILE = config("ANSIBLE_VAULT_PASSWORD_FILE", default="")
ANSIBLE_VERBOSITY = config("ANSIBLE_VERBOSITY", default=0, cast=int)
ANSIBLE_EXTRA_ARGS = config("ANSIBLE_EXTRA_ARGS", default="")
ANSIBLE_JOB_TIMEOUT_SECONDS = config("ANSIBLE_JOB_TIMEOUT_SECONDS", default=5400, cast=int)
ANSIBLE_LOG_DIR = config("ANSIBLE_LOG_DIR", default="/tmp/ansible-job-logs")
ENABLE_ADMIN_DEV_ENDPOINTS = config("ENABLE_ADMIN_DEV_ENDPOINTS", default=False, cast=bool)
DEFAULT_FROM_EMAIL = config("DEFAULT_FROM_EMAIL", default="noreply@cloudmylab.local")
FRONTEND_URL = config("FRONTEND_URL", default="http://localhost:3000")
EMAIL_BACKEND = config("EMAIL_BACKEND", default="django.core.mail.backends.console.EmailBackend")
EMAIL_HOST = config("EMAIL_HOST", default="")
EMAIL_PORT = config("EMAIL_PORT", default=587, cast=int)
EMAIL_HOST_USER = config("EMAIL_HOST_USER", default="")
EMAIL_HOST_PASSWORD = config("EMAIL_HOST_PASSWORD", default="")
EMAIL_USE_TLS = config("EMAIL_USE_TLS", default=True, cast=bool)
UNSPLASH_APP_ID = config("UNSPLASH_APP_ID", default="")
UNSPLASH_ACCESS_KEY = config("UNSPLASH_ACCESS_KEY", default="")
# Allow typo fallback from existing envs to avoid breaking current setups.
UNSPLASH_SECRET_KEY = config("UNSPLASH_SECRET_KEY", default=config("UNPSLASH_SECRET_KEY", default=""))
UNSPLASH_BASE_URL = config("UNSPLASH_BASE_URL", default="https://api.unsplash.com")
UNSPLASH_TIMEOUT_SECONDS = config("UNSPLASH_TIMEOUT_SECONDS", default=30, cast=int)

# ── MinIO / S3 Object Storage ─────────────────────────────────
USE_MINIO = config("USE_MINIO", default=False, cast=bool)
MINIO_ENDPOINT_URL = config("MINIO_ENDPOINT_URL", default="http://minio:9000")
MINIO_PUBLIC_URL = config("MINIO_PUBLIC_URL", default="http://localhost:9000")
AWS_S3_ENDPOINT_URL = MINIO_ENDPOINT_URL
AWS_ACCESS_KEY_ID = config("MINIO_ROOT_USER", default="minioadmin")
AWS_SECRET_ACCESS_KEY = config("MINIO_ROOT_PASSWORD", default="minioadmin")
AWS_S3_REGION_NAME = config("MINIO_REGION", default="us-east-1")
AWS_S3_ADDRESSING_STYLE = "path"  # required for MinIO path-style URLs
AWS_S3_FILE_OVERWRITE = False
AWS_QUERYSTRING_AUTH = True

MINIO_MEDIA_BUCKET = config("MINIO_MEDIA_BUCKET", default="cloudmylab-media")
MINIO_EVENG_BUCKET = config("MINIO_EVENG_BUCKET", default="cloudmylab-eveng")
MINIO_INVOICES_BUCKET = config("MINIO_INVOICES_BUCKET", default="cloudmylab-invoices")
MINIO_ANSIBLE_LOGS_BUCKET = config("MINIO_ANSIBLE_LOGS_BUCKET", default="cloudmylab-ansible-logs")
MINIO_FEEDBACK_BUCKET = config("MINIO_FEEDBACK_BUCKET", default="cloudmylab-feedback-attachments")

if USE_MINIO:
    STORAGES = {
        "default": {"BACKEND": "apps.core.storage.MediaStorage"},
        "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
    }

SPECTACULAR_SETTINGS = {
    "TITLE": "CloudMyLab API",
    "DESCRIPTION": (
        "CloudMyLab backend API for customer ordering, billing, provisioning orchestration, "
        "support QA operations, and admin observability."
    ),
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
    "SCHEMA_PATH_PREFIX": r"/api/v1",
    "COMPONENT_SPLIT_REQUEST": True,
    "TAGS": [
        {"name": "System", "description": "Health and integration status endpoints."},
        {"name": "Auth", "description": "Authentication and profile endpoints."},
        {"name": "Products", "description": "Product catalog and scheduling endpoints."},
        {"name": "Orders", "description": "Customer order and extension endpoints."},
        {"name": "Billing", "description": "Stripe checkout and webhook endpoints."},
        {"name": "Support", "description": "Customer support ticketing and conversations."},
        {"name": "AWX", "description": "AWX webhook integration endpoints."},
        {"name": "Notifications", "description": "Customer notification endpoints."},
        {"name": "Admin", "description": "Support/admin operations and observability endpoints."},
        {"name": "Admin Dev", "description": "Admin development endpoints behind feature flag."},
    ],
}
