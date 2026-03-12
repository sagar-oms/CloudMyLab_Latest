from __future__ import annotations

import uuid
from datetime import timedelta
from typing import Any

from django.db import transaction
from django.utils import timezone

from apps.accounts.models import User
from apps.audit.helpers import write_audit
from apps.audit.models import AuditLog
from apps.cloud_instances.constants import CloudInstanceStatus
from apps.cloud_instances.models import (
    CloudDeploymentRecord,
    CloudDeploymentStatus,
    CloudInstancePlan,
    CloudInstanceResource,
    CloudSubscriptionPlanChange,
    CustomerCloudSubscription,
)
from apps.cloud_instances.upgrade_service import CloudUpgradeService


class CloudAdminActionsService:
    @staticmethod
    def list_instances() -> list[dict[str, Any]]:
        queryset = (
            CloudInstanceResource.objects.select_related(
                "subscription",
                "subscription__customer",
                "subscription__plan",
                "subscription__plan__family",
            )
            .all()
            .order_by("-created_at")
        )
        return [
            {
                "resource_id": resource.id,
                "subscription_id": resource.subscription_id,
                "customer_id": resource.subscription.customer_id,
                "customer_email": resource.subscription.customer.email,
                "subscription_status": resource.subscription.status,
                "family_code": resource.subscription.plan.family.code,
                "plan_size": resource.subscription.plan.size,
                "instance_name": resource.instance_name,
                "openstack_instance_id": resource.openstack_instance_id,
                "private_ip": resource.private_ip,
                "power_state": resource.power_state,
                "created_at": resource.created_at,
                "updated_at": resource.updated_at,
            }
            for resource in queryset
        ]

    @staticmethod
    def force_stop(*, resource: CloudInstanceResource, actor: User, reason: str) -> dict[str, Any]:
        before = resource.power_state or ""
        resource.power_state = "stopped"
        resource.save(update_fields=["power_state", "updated_at"])
        write_audit(
            order=None,
            actor=actor,
            event_type="cloud_instance_admin_force_stop",
            triggered_by="admin",
            before_state=before,
            after_state=resource.power_state,
            metadata={
                "resource_id": str(resource.id),
                "subscription_id": str(resource.subscription_id),
                "reason": reason,
            },
        )
        return {
            "resource_id": str(resource.id),
            "subscription_id": str(resource.subscription_id),
            "power_state": resource.power_state,
        }

    @staticmethod
    def extend_subscription(
        *,
        subscription: CustomerCloudSubscription,
        actor: User,
        extend_days: int,
        reason: str,
    ) -> dict[str, Any]:
        if extend_days <= 0:
            raise ValueError("extend_days must be greater than zero.")

        now = timezone.now()
        base = subscription.expires_at or subscription.billing_period_end or now
        old_expires = subscription.expires_at
        new_expires = base + timedelta(days=extend_days)

        subscription.expires_at = new_expires
        subscription.billing_period_end = new_expires
        if subscription.status == CloudInstanceStatus.EXPIRED:
            subscription.status = CloudInstanceStatus.PAYMENT_CONFIRMED
        metadata = dict(subscription.metadata or {})
        metadata["last_admin_extension_days"] = extend_days
        metadata["last_admin_extension_reason"] = reason
        metadata["last_admin_extension_at"] = now.isoformat()
        subscription.metadata = metadata
        subscription.save(
            update_fields=[
                "expires_at",
                "billing_period_end",
                "status",
                "metadata",
                "updated_at",
            ]
        )
        write_audit(
            order=None,
            actor=actor,
            event_type="cloud_instance_admin_extend_subscription",
            triggered_by="admin",
            before_state="active",
            after_state="active",
            metadata={
                "subscription_id": str(subscription.id),
                "extend_days": extend_days,
                "reason": reason,
                "old_expires_at": old_expires.isoformat() if old_expires else None,
                "new_expires_at": new_expires.isoformat(),
            },
        )
        return {
            "subscription_id": str(subscription.id),
            "old_expires_at": old_expires,
            "new_expires_at": new_expires,
            "extended_by_days": extend_days,
        }

    @staticmethod
    def change_size(
        *,
        subscription: CustomerCloudSubscription,
        target_plan: CloudInstancePlan,
        actor: User,
        reason: str,
    ) -> CloudSubscriptionPlanChange:
        change = CloudUpgradeService.apply_upgrade(subscription=subscription, target_plan=target_plan)
        write_audit(
            order=None,
            actor=actor,
            event_type="cloud_instance_admin_change_size",
            triggered_by="admin",
            before_state=change.previous_plan.size,
            after_state=change.new_plan.size,
            metadata={
                "subscription_id": str(change.subscription_id),
                "previous_plan_id": str(change.previous_plan_id),
                "new_plan_id": str(change.new_plan_id),
                "previous_plan_size": change.previous_plan.size,
                "new_plan_size": change.new_plan.size,
                "proration_charge_usd": str(change.proration_charge_usd),
                "reason": reason,
            },
        )
        return change

    @staticmethod
    @transaction.atomic
    def request_reinstall(*, resource: CloudInstanceResource, actor: User, reason: str) -> CloudDeploymentRecord:
        subscription = (
            CustomerCloudSubscription.objects.select_for_update()
            .filter(id=resource.subscription_id)
            .first()
        )
        if subscription is None:
            raise ValueError("Subscription not found.")

        deployment = CloudDeploymentRecord.objects.create(
            subscription=subscription,
            resource=resource,
            status=CloudDeploymentStatus.PENDING,
            provider="openstack",
            triggered_by="admin",
            idempotency_key=f"admin-reinstall-{resource.id}-{uuid.uuid4().hex[:8]}",
            external_request_id=f"admin-reinstall-{uuid.uuid4().hex[:10]}",
            request_payload={"action": "reinstall", "reason": reason},
            response_payload={"accepted": True, "mode": "placeholder"},
        )
        subscription.status = CloudInstanceStatus.PROVISIONING.value
        subscription.save(update_fields=["status", "updated_at"])

        write_audit(
            order=None,
            actor=actor,
            event_type="cloud_instance_admin_reinstall_requested",
            triggered_by="admin",
            before_state="",
            after_state="provisioning",
            metadata={
                "subscription_id": str(subscription.id),
                "resource_id": str(resource.id),
                "deployment_id": str(deployment.id),
                "reason": reason,
            },
        )
        return deployment

    @staticmethod
    @transaction.atomic
    def delete_instance(*, resource: CloudInstanceResource, actor: User, reason: str) -> dict[str, Any]:
        subscription = (
            CustomerCloudSubscription.objects.select_for_update()
            .filter(id=resource.subscription_id)
            .first()
        )
        if subscription is None:
            raise ValueError("Subscription not found.")

        now = timezone.now()
        resource.power_state = "deleted"
        resource.save(update_fields=["power_state", "updated_at"])

        subscription.status = CloudInstanceStatus.DECOMMISSIONED.value
        subscription.cancel_at_period_end = False
        subscription.decommission_scheduled_at = now
        subscription.expires_at = now
        subscription.save(
            update_fields=[
                "status",
                "cancel_at_period_end",
                "decommission_scheduled_at",
                "expires_at",
                "updated_at",
            ]
        )

        write_audit(
            order=None,
            actor=actor,
            event_type="cloud_instance_admin_delete",
            triggered_by="admin",
            before_state="active",
            after_state="decommissioned",
            metadata={
                "subscription_id": str(subscription.id),
                "resource_id": str(resource.id),
                "reason": reason,
            },
        )
        return {
            "resource_id": str(resource.id),
            "subscription_id": str(subscription.id),
            "status": subscription.status,
            "power_state": resource.power_state,
        }

    @staticmethod
    def list_deployments(*, subscription: CustomerCloudSubscription) -> list[dict[str, Any]]:
        queryset = (
            CloudDeploymentRecord.objects.filter(subscription=subscription)
            .order_by("-created_at")
            .all()
        )
        return [
            {
                "id": row.id,
                "status": row.status,
                "provider": row.provider,
                "triggered_by": row.triggered_by,
                "awx_job_id": row.awx_job_id,
                "external_request_id": row.external_request_id,
                "request_payload": row.request_payload,
                "response_payload": row.response_payload,
                "error_message": row.error_message,
                "started_at": row.started_at,
                "completed_at": row.completed_at,
                "created_at": row.created_at,
            }
            for row in queryset
        ]

    @staticmethod
    def list_audit_entries(*, subscription: CustomerCloudSubscription) -> list[dict[str, Any]]:
        queryset = AuditLog.objects.filter(metadata__subscription_id=str(subscription.id)).order_by("-created_at")
        return [
            {
                "id": row.id,
                "event_type": row.event_type,
                "triggered_by": row.triggered_by,
                "before_state": row.before_state,
                "after_state": row.after_state,
                "metadata": row.metadata,
                "created_at": row.created_at,
                "actor_id": row.actor_id,
            }
            for row in queryset
        ]

    @staticmethod
    def instance_logs_placeholder(*, resource: CloudInstanceResource) -> dict[str, Any]:
        return {
            "resource_id": resource.id,
            "subscription_id": resource.subscription_id,
            "source": "placeholder",
            "entries": [
                {"level": "info", "message": "Instance log collection not yet integrated.", "timestamp": None},
            ],
        }
