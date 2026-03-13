from storages.backends.s3boto3 import S3Boto3Storage
from django.conf import settings


class MediaStorage(S3Boto3Storage):
    """Public bucket — product thumbnails."""
    bucket_name = settings.MINIO_MEDIA_BUCKET
    querystring_auth = False
    default_acl = "public-read"
    file_overwrite = False


class EVENGStorage(S3Boto3Storage):
    """Private bucket — EVE-NG UNL topology files."""
    bucket_name = settings.MINIO_EVENG_BUCKET
    querystring_auth = True
    default_acl = "private"
    file_overwrite = False


class InvoiceStorage(S3Boto3Storage):
    """Private bucket — invoice PDFs (presigned URLs)."""
    bucket_name = settings.MINIO_INVOICES_BUCKET
    querystring_auth = True
    default_acl = "private"
    file_overwrite = False


class AnsibleLogStorage(S3Boto3Storage):
    """Private bucket — Ansible job logs (presigned URLs)."""
    bucket_name = settings.MINIO_ANSIBLE_LOGS_BUCKET
    querystring_auth = True
    default_acl = "private"
    file_overwrite = False
