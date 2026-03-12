from __future__ import annotations

import uuid
from datetime import UTC, datetime

from django.db import transaction

from apps.cloud_instances.constants import CloudInstanceStatus
from apps.cloud_instances.models import (
    CloudDeploymentRecord,
    CloudDeploymentStatus,
    CustomerCloudSubscription,
)


class CloudProvisioningAdapter:
    """
    Integration boundary for AWX/Ansible + OpenStack provisioning.
    Phase 7 keeps this as a stub and isolates provider-specific details.
    """

    def provision(self, *, subscription: CustomerCloudSubscription, deployment: CloudDeploymentRecord) -> dict:
        request_payload = {
            "subscription_id": str(subscription.id),
            "plan_id": str(subscription.plan_id),
            "customer_id": str(subscription.customer_id),
        }
        return {
            "success": True,
            "external_request_id": f"cloud-provision-{uuid.uuid4().hex[:12]}",
            "request_payload": request_payload,
            "response_payload": {"provider": "openstack", "mode": "mock"},
        }


class CloudProvisioningService:
    def __init__(self, *, adapter: CloudProvisioningAdapter | None = None) -> None:
        self.adapter = adapter or CloudProvisioningAdapter()

    @transaction.atomic
    def trigger_provisioning(
        self,
        *,
        subscription: CustomerCloudSubscription,
        idempotency_key: str = "",
        triggered_by: str = "system",
    ) -> CloudDeploymentRecord:
        locked_subscription = (
            CustomerCloudSubscription.objects.select_for_update()
            .select_related("plan")
            .filter(id=subscription.id)
            .first()
        )
        if locked_subscription is None:
            raise ValueError("Subscription not found.")

        normalized_key = idempotency_key.strip()
        if normalized_key:
            existing_by_key = CloudDeploymentRecord.objects.filter(
                subscription=locked_subscription,
                idempotency_key=normalized_key,
            ).first()
            if existing_by_key is not None:
                return existing_by_key

        if locked_subscription.status == CloudInstanceStatus.READY:
            latest_success = CloudDeploymentRecord.objects.filter(
                subscription=locked_subscription,
                status=CloudDeploymentStatus.SUCCESS,
            ).first()
            if latest_success is not None:
                return latest_success

        if locked_subscription.status not in {
            CloudInstanceStatus.PAYMENT_CONFIRMED,
            CloudInstanceStatus.ERROR,
            CloudInstanceStatus.PROVISIONING,
        }:
            raise ValueError(f"Cannot provision subscription in status '{locked_subscription.status}'.")

        if locked_subscription.status == CloudInstanceStatus.PROVISIONING:
            running = CloudDeploymentRecord.objects.filter(
                subscription=locked_subscription,
                status=CloudDeploymentStatus.RUNNING,
            ).first()
            if running is not None:
                return running

        now = datetime.now(tz=UTC)
        deployment = CloudDeploymentRecord.objects.create(
            subscription=locked_subscription,
            status=CloudDeploymentStatus.RUNNING,
            provider="openstack",
            triggered_by=triggered_by,
            idempotency_key=normalized_key,
            started_at=now,
        )

        locked_subscription.status = CloudInstanceStatus.PROVISIONING.value
        locked_subscription.save(update_fields=["status", "updated_at"])

        result: dict
        try:
            result = self.adapter.provision(subscription=locked_subscription, deployment=deployment)
        except Exception as exc:
            result = {"success": False, "error_message": str(exc), "response_payload": {"exception": True}}

        success = bool(result.get("success", False))
        deployment.external_request_id = str(result.get("external_request_id", "")).strip()
        request_payload = result.get("request_payload")
        deployment.request_payload = request_payload if isinstance(request_payload, dict) else {}
        response_payload = result.get("response_payload")
        deployment.response_payload = response_payload if isinstance(response_payload, dict) else {}
        deployment.completed_at = datetime.now(tz=UTC)

        if success:
            deployment.status = CloudDeploymentStatus.SUCCESS
            locked_subscription.status = CloudInstanceStatus.READY.value
        else:
            deployment.status = CloudDeploymentStatus.FAILURE
            deployment.error_message = str(result.get("error_message", "Provisioning failed"))
            locked_subscription.status = CloudInstanceStatus.ERROR.value

        deployment.save(
            update_fields=[
                "status",
                "external_request_id",
                "request_payload",
                "response_payload",
                "error_message",
                "completed_at",
                "updated_at",
            ]
        )
        locked_subscription.save(update_fields=["status", "updated_at"])
        return deployment
