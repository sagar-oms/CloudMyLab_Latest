import boto3
from botocore.config import Config
from storages.backends.s3boto3 import S3Boto3Storage
from django.conf import settings
import datetime


def get_minio_client():
    """Create a boto3 client for MinIO with proper configuration."""
    return boto3.client(
        "s3",
        endpoint_url=settings.MINIO_ENDPOINT_URL,
        aws_access_key_id=settings.AWS_ACCESS_KEY_ID,
        aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
        region_name=settings.AWS_S3_REGION_NAME,
        config=Config(signature_version="s3v4"),
    )


def tag_minio_object(bucket_name: str, object_key: str, tags: dict) -> None:
    """Apply S3 tags to an object already stored in MinIO. Tags appear in the MinIO UI."""
    if not getattr(settings, "USE_MINIO", False):
        return
    tag_set = [{"Key": k, "Value": str(v)[:256]} for k, v in tags.items() if v]
    client = get_minio_client()
    client.put_object_tagging(
        Bucket=bucket_name,
        Key=object_key,
        Tagging={"TagSet": tag_set},
    )


def get_minio_public_url() -> str:
    """Get the public URL for MinIO from settings."""
    return getattr(settings, "MINIO_PUBLIC_URL", None) or getattr(settings, "MINIO_ENDPOINT_URL", "http://localhost:9000")


def generate_presigned_url(bucket_name: str, object_key: str, expires_in: int = 3600) -> str:
    """Generate a presigned URL for accessing a private object."""
    client = get_minio_client()
    public_url = get_minio_public_url()
    
    # Generate presigned URL
    presigned_url = client.generate_presigned_url(
        "get_object",
        Params={"Bucket": bucket_name, "Key": object_key},
        ExpiresIn=expires_in,
    )
    
    # Replace internal endpoint with public URL
    internal_endpoint = settings.MINIO_ENDPOINT_URL
    if internal_endpoint in presigned_url:
        presigned_url = presigned_url.replace(internal_endpoint, public_url)
    
    return presigned_url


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

    def url(self, name, parameters=None, force_http=False):
        """Generate a fresh presigned URL with longer expiry."""
        # Get the object key from the name
        object_key = name
        # Generate a fresh presigned URL
        return generate_presigned_url(self.bucket_name, object_key, expires_in=3600)


class AnsibleLogStorage(S3Boto3Storage):
    """Private bucket — Ansible job logs (presigned URLs)."""
    bucket_name = settings.MINIO_ANSIBLE_LOGS_BUCKET
    querystring_auth = True
    default_acl = "private"
    file_overwrite = False

    def url(self, name, parameters=None, force_http=False):
        """Generate a fresh presigned URL with longer expiry."""
        object_key = name
        return generate_presigned_url(self.bucket_name, object_key, expires_in=3600)


class FeedbackAttachmentStorage(S3Boto3Storage):
    """Public bucket — Feedback attachments (downloadable)."""
    bucket_name = settings.MINIO_FEEDBACK_BUCKET
    querystring_auth = True
    default_acl = "private"
    file_overwrite = False
