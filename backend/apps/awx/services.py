from __future__ import annotations

import os
import secrets
from datetime import datetime
from uuid import uuid4

import requests
from celery import current_app
from django.conf import settings
from django.utils import timezone

from apps.awx.models import AWXJob, AWXJobStatus, AWXJobType
from apps.core.storage import generate_presigned_url
from apps.orders.models import OrderState


class AWXLaunchError(Exception):
    pass


class AWXService:
    timeout_seconds = 15

    def launch_provision_job(self, order_item) -> AWXJob:
        payload = self._build_provision_extra_vars(order_item)
        awx_job_id = self._launch_template(
            order_item.product.awx_provision_template_id,
            payload,
            AWXJobType.PROVISION,
        )
        payload = {**payload, "awx_job_id": awx_job_id, "tower_job_id": awx_job_id}

        awx_job = AWXJob.objects.create(
            order_item=order_item,
            awx_job_id=awx_job_id,
            job_type=AWXJobType.PROVISION,
            status=AWXJobStatus.RUNNING,
            launch_payload=payload,
        )
        order_item.current_awx_job_id = awx_job.id
        order_item.state = OrderState.PROVISIONING
        order_item.save(update_fields=["current_awx_job_id", "state", "updated_at"])
        if self._provisioner_backend() == "ansible":
            try:
                self._dispatch_ansible_job(awx_job)
            except AWXLaunchError as exc:
                awx_job.status = AWXJobStatus.FAILURE
                awx_job.error_message = str(exc)
                awx_job.completed_at = timezone.now()
                awx_job.save(
                    update_fields=["status", "error_message", "completed_at", "updated_at"]
                )
                raise
        return awx_job

    def launch_destroy_job(self, order_item) -> AWXJob:
        payload = self._build_destroy_extra_vars(order_item)
        awx_job_id = self._launch_template(
            order_item.product.awx_destroy_template_id,
            payload,
            AWXJobType.DESTROY,
        )
        payload = {**payload, "awx_job_id": awx_job_id, "tower_job_id": awx_job_id}

        awx_job = AWXJob.objects.create(
            order_item=order_item,
            awx_job_id=awx_job_id,
            job_type=AWXJobType.DESTROY,
            status=AWXJobStatus.RUNNING,
            launch_payload=payload,
        )
        order_item.current_awx_job_id = awx_job.id
        order_item.save(update_fields=["current_awx_job_id", "updated_at"])
        if self._provisioner_backend() == "ansible":
            try:
                self._dispatch_ansible_job(awx_job)
            except AWXLaunchError as exc:
                awx_job.status = AWXJobStatus.FAILURE
                awx_job.error_message = str(exc)
                awx_job.completed_at = timezone.now()
                awx_job.save(
                    update_fields=["status", "error_message", "completed_at", "updated_at"]
                )
                raise
        return awx_job

    def cancel_job(self, awx_job: AWXJob) -> bool:
        if awx_job.status in {AWXJobStatus.SUCCESS, AWXJobStatus.FAILURE, AWXJobStatus.CANCELLED}:
            return False

        backend = self._provisioner_backend()
        if backend == "ansible":
            task_id = str((awx_job.callback_payload or {}).get("celery_task_id", "")).strip()
            if task_id:
                current_app.control.revoke(task_id, terminate=True, signal="SIGTERM")
            awx_job.status = AWXJobStatus.CANCELLED
            awx_job.completed_at = timezone.now()
            awx_job.save(update_fields=["status", "completed_at", "updated_at"])
            return True

        if settings.AWX_MOCK_MODE:
            awx_job.status = AWXJobStatus.CANCELLED
            awx_job.completed_at = timezone.now()
            awx_job.save(update_fields=["status", "completed_at", "updated_at"])
            return True

        response = requests.post(
            f"{settings.AWX_BASE_URL}/api/v2/jobs/{awx_job.awx_job_id}/cancel/",
            headers=self._headers(),
            timeout=self.timeout_seconds,
            verify=settings.AWX_VERIFY_TLS,
        )
        if response.status_code not in {202, 204}:
            return False

        awx_job.status = AWXJobStatus.CANCELLED
        awx_job.completed_at = timezone.now()
        awx_job.save(update_fields=["status", "completed_at", "updated_at"])
        return True

    def get_job_templates(self) -> list[dict]:
        backend = self._provisioner_backend()
        if backend == "ansible":
            return [
                {
                    "id": settings.AWX_DEFAULT_PROVISION_TEMPLATE_ID,
                    "name": "Local Provision Playbook",
                },
                {"id": settings.AWX_DEFAULT_DESTROY_TEMPLATE_ID, "name": "Local Destroy Playbook"},
            ]

        if settings.AWX_MOCK_MODE:
            return [
                {
                    "id": settings.AWX_DEFAULT_PROVISION_TEMPLATE_ID,
                    "name": "Mock Provision Template",
                },
                {"id": settings.AWX_DEFAULT_DESTROY_TEMPLATE_ID, "name": "Mock Destroy Template"},
            ]

        response = requests.get(
            f"{settings.AWX_BASE_URL}/api/v2/job_templates/",
            headers=self._headers(),
            timeout=self.timeout_seconds,
            verify=settings.AWX_VERIFY_TLS,
        )
        response.raise_for_status()
        data = response.json()
        return data.get("results", [])

    def _launch_template(self, template_id: int, extra_vars: dict, job_type: AWXJobType) -> int:
        backend = self._provisioner_backend()
        if backend == "ansible":
            return int(datetime.now().timestamp()) + (uuid4().int % 1000)

        if settings.AWX_MOCK_MODE:
            return int(datetime.now().timestamp()) + (uuid4().int % 1000)

        launch_data = {"extra_vars": extra_vars}
        verbosity = getattr(settings, "ANSIBLE_VERBOSITY", 0)
        if verbosity > 0:
            launch_data["verbosity"] = verbosity

        response = requests.post(
            f"{settings.AWX_BASE_URL}/api/v2/job_templates/{template_id}/launch/",
            json=launch_data,
            headers=self._headers(),
            timeout=self.timeout_seconds,
            verify=settings.AWX_VERIFY_TLS,
        )
        if response.status_code not in {200, 201, 202}:
            raise AWXLaunchError(f"AWX launch failed with status {response.status_code}")

        data = response.json()
        awx_job_id = data.get("job")
        if not awx_job_id:
            raise AWXLaunchError("AWX launch response missing job id")
        return int(awx_job_id)

    @staticmethod
    def _headers() -> dict[str, str]:
        return {
            "Authorization": f"Bearer {settings.AWX_TOKEN}",
            "Content-Type": "application/json",
        }

    @staticmethod
    def _provisioner_backend() -> str:
        backend = str(getattr(settings, "PROVISIONER_BACKEND", "awx")).strip().lower()
        if backend == "runner":
            return "ansible"
        if backend not in {"awx", "ansible"}:
            return "awx"
        return backend

    @staticmethod
    def _dispatch_ansible_job(awx_job: AWXJob) -> None:
        from apps.awx.tasks import run_ansible_job

        try:
            async_result = run_ansible_job.apply_async(
                args=[str(awx_job.id)], queue=settings.ANSIBLE_QUEUE_NAME
            )
        except Exception as exc:
            raise AWXLaunchError(f"Failed to enqueue ansible job: {exc}") from exc

        callback_payload = awx_job.callback_payload or {}
        callback_payload["celery_task_id"] = async_result.id
        awx_job.callback_payload = callback_payload
        awx_job.save(update_fields=["callback_payload", "updated_at"])

    @staticmethod
    def _build_provision_extra_vars(order_item) -> dict:
        import re

        customer = order_item.order.customer
        raw_username = customer.email.split("@")[0]
        username = re.sub(r"[^A-Za-z0-9_.\-]", "", raw_username)

        product = order_item.product
        unl_file_presigned_url = ""
        if product.unl_file:
            try:
                object_key = product.unl_file.name
                unl_file_presigned_url = generate_presigned_url(
                    settings.MINIO_EVENG_BUCKET,
                    object_key,
                    expires_in=3600,
                )
            except Exception:
                pass

        payload = {
            "order_item_id": str(order_item.id),
            "username": username,
            "email": customer.email,
            "lab_name": product.lab_name,
            "new_password": secrets.token_urlsafe(12),
            "duration_days": order_item.duration_days,
            "start_time": order_item.start_time.isoformat().replace("+00:00", "Z"),
            "end_time": order_item.end_time.isoformat().replace("+00:00", "Z"),
            "callback_url": settings.AWX_CALLBACK_URL,
            "callback_secret": settings.AWX_CALLBACK_SECRET,
            "unl_file_presigned_url": unl_file_presigned_url,
        }
        
        from apps.awx.openstack_helper import get_best_openstack_project
        best_project = get_best_openstack_project(os.getenv("OPENSTACK_FLAVOR_NAME", ""))
        
        # 1. Start with runtime vars
        payload.update(AWXService._runtime_credential_vars())
        
        # 2. Override with best project credentials if we found one
        if best_project:
            app_cred_id = best_project.get("app_cred_id")
            app_cred_secret = best_project.get("app_cred_secret")
            project_name = best_project.get("name")
            
            payload.update({
                "OPENSTACK_APP_CRED_ID": app_cred_id,
                "OPENSTACK_APP_CRED_SECRET": app_cred_secret,
                "OPENSTACK_PROJECT_NAME": project_name
            })
            
            # Save into OrderItem so we know which project was used during destroy!
            creds = order_item.lab_credentials or {}
            creds.update({
                "OPENSTACK_APP_CRED_ID": app_cred_id,
                "OPENSTACK_APP_CRED_SECRET": app_cred_secret,
                "OPENSTACK_PROJECT_NAME": project_name
            })
            order_item.lab_credentials = creds
            order_item.save(update_fields=["lab_credentials", "updated_at"])
            
        payload.update(product.resource_metadata or {})
        return payload

    @staticmethod
    def _build_destroy_extra_vars(order_item) -> dict:
        import re

        customer = order_item.order.customer
        # Username: allow alphanumeric, underscore, hyphen, and periods (for Inuvika compatibility)
        raw_username = customer.email.split("@")[0]
        username = re.sub(r"[^A-Za-z0-9_.\-]", "", raw_username)
        creds = order_item.lab_credentials or {}
        payload = {
            "order_item_id": str(order_item.id),
            "username": username,
            "eveng_password": creds.get("eveng_password", ""),
            "lab_name": order_item.product.lab_name,
            "vm_id": order_item.vm_id,
            "network_id": order_item.network_id,
            "router_id": order_item.router_id,
            "callback_url": settings.AWX_CALLBACK_URL,
            "callback_secret": settings.AWX_CALLBACK_SECRET,
        }
        
        payload.update(AWXService._runtime_credential_vars())
        
        # Override with the project credentials used during provisioning (if available)
        if creds.get("OPENSTACK_APP_CRED_ID"):
            payload.update({
                "OPENSTACK_APP_CRED_ID": creds.get("OPENSTACK_APP_CRED_ID"),
                "OPENSTACK_APP_CRED_SECRET": creds.get("OPENSTACK_APP_CRED_SECRET"),
                "OPENSTACK_PROJECT_NAME": creds.get("OPENSTACK_PROJECT_NAME")
            })
        else:
            # Fallback to dynamic selection if not found on the order
            from apps.awx.openstack_helper import get_best_openstack_project
            best_project = get_best_openstack_project(os.getenv("OPENSTACK_FLAVOR_NAME", ""))
            
            if best_project:
                payload.update({
                    "OPENSTACK_APP_CRED_ID": best_project.get("app_cred_id"),
                    "OPENSTACK_APP_CRED_SECRET": best_project.get("app_cred_secret"),
                    "OPENSTACK_PROJECT_NAME": best_project.get("name")
                })
            
        payload.update(order_item.product.resource_metadata or {})
        return payload

    @staticmethod
    def _runtime_credential_vars() -> dict[str, str]:
        keys = [
            "EVENG_HOST",
            "EVENG_USERNAME",
            "EVENG_PASSWORD",
            "EVENG_BASE_URL",
            "EVENG_CERT_VERIFY",
            "EVENG_SKIP_NODE_START",
            "INUVIKA_HOST",
            "INUVIKA_ADMIN_USER",
            "INUVIKA_ADMIN_PASSWORD",
            "INUVIKA_BASE_API",
            "INUVIKA_CLIENT_BASE_URL",
            "INUVIKA_CERT_VERIFY",
            "INUVIKA_TENANT_DOMAIN",
            "INUVIKA_SERVER_ESG_ID",
            "INUVIKA_SERVER_WAS_ID",
            "INUVIKA_SERVER_FS_ID",
            "OPENSTACK_AUTH_URL",
            "OPENSTACK_APP_CRED_ID",
            "OPENSTACK_APP_CRED_SECRET",
            "OPENSTACK_PROJECT_NAME",
            "OPENSTACK_PROJECT_DOMAIN_NAME",
            "OPENSTACK_REGION_NAME",
            "OPENSTACK_EXTERNAL_NETWORK_ID",
            "OPENSTACK_EXTERNAL_NETWORK_NAME",
            "OPENSTACK_IMAGE_NAME",
            "OPENSTACK_FLAVOR_NAME",
            "OPENSTACK_FIND_NETWORK",
            "OPENSTACK_SUBNET_CIDR",
            "OPENSTACK_GATEWAY_IP",
            "OPENSTACK_IS_DHCP_ENABLED",
            "OPENSTACK_ALLOCATION_POOL_START",
            "OPENSTACK_ALLOCATION_POOL_END",
            "OPENSTACK_DNS_NAMESERVERS",
            "PROVISION_SKIP_OPENSTACK",
            "PROVISION_SKIP_INUVIKA",
        ]
        values: dict[str, str] = {}
        for key in keys:
            value = os.getenv(key)
            if value is None:
                continue
            cleaned = str(value).strip()
            if not cleaned:
                continue
            values[key] = cleaned
        return values
