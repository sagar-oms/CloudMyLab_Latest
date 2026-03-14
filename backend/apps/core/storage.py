import boto3
from storages.backends.s3boto3 import S3Boto3Storage
from django.conf import settings


def tag_minio_object(bucket_name: str, object_key: str, tags: dict) -> None:
    """Apply S3 tags to an object already stored in MinIO. Tags appear in the MinIO UI."""
    if not getattr(settings, "USE_MINIO", False):
        return
    tag_set = [{"Key": k, "Value": str(v)[:256]} for k, v in tags.items() if v]
    client = boto3.client(
        "s3",
        endpoint_url=settings.MINIO_ENDPOINT_URL,
        aws_access_key_id=settings.AWS_ACCESS_KEY_ID,
        aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
        region_name=settings.AWS_S3_REGION_NAME,
        config=boto3.session.Config(signature_version="s3v4"),
    )
    client.put_object_tagging(
        Bucket=bucket_name,
        Key=object_key,
        Tagging={"TagSet": tag_set},
    )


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
