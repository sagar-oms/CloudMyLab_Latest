from __future__ import annotations

from typing import Any

from apps.accounts.models import User, UserRole
from apps.audit.helpers import write_audit
from apps.cloud_instances.models import CloudInstanceResource

RUNNING_STATES = {"running", "active", "on"}
STOPPED_STATES = {"stopped", "off", "shutdown", "shutoff"}


class CloudInstancePowerAdapter:
    """
    Provider boundary for instance power operations.
    Phase 9 keeps this mocked to avoid direct provider coupling in views.
    """

    def perform_power_action(self, *, resource: CloudInstanceResource, action: str) -> dict[str, Any]:
        target_state = "running" if action == "start" else "stopped"
        return {
            "success": True,
            "power_state": target_state,
            "provider_response": {
                "provider": "openstack",
                "mode": "mock",
                "action": action,
                "instance_id": resource.openstack_instance_id,
            },
        }


class CloudInstancePowerService:
    def __init__(self, *, adapter: CloudInstancePowerAdapter | None = None) -> None:
        self.adapter = adapter or CloudInstancePowerAdapter()

    def execute(self, *, resource: CloudInstanceResource, action: str, actor: User) -> dict[str, Any]:
        normalized = action.strip().lower()
        if normalized not in {"start", "stop"}:
            raise ValueError("Unsupported action.")

        before_state = (resource.power_state or "").strip().lower()
        if normalized == "start" and before_state not in STOPPED_STATES:
            raise ValueError(f"Cannot start instance from power state '{resource.power_state or 'unknown'}'.")
        if normalized == "stop" and before_state not in RUNNING_STATES:
            raise ValueError(f"Cannot stop instance from power state '{resource.power_state or 'unknown'}'.")

        result = self.adapter.perform_power_action(resource=resource, action=normalized)
        if not bool(result.get("success", False)):
            write_audit(
                order=None,
                actor=actor,
                event_type="cloud_instance_power_action_failed",
                triggered_by=self._triggered_by(actor),
                before_state=resource.power_state or "",
                after_state=resource.power_state or "",
                metadata={
                    "resource_id": str(resource.id),
                    "subscription_id": str(resource.subscription_id),
                    "action": normalized,
                    "reason": str(result.get("error_message", "Provider rejected action")),
                },
            )
            raise RuntimeError(str(result.get("error_message", "Provider rejected action")))

        target_state = str(result.get("power_state", "")).strip().lower() or ("running" if normalized == "start" else "stopped")
        resource.power_state = target_state
        resource.save(update_fields=["power_state", "updated_at"])

        event_type = "cloud_instance_power_started" if normalized == "start" else "cloud_instance_power_stopped"
        write_audit(
            order=None,
            actor=actor,
            event_type=event_type,
            triggered_by=self._triggered_by(actor),
            before_state=before_state,
            after_state=target_state,
            metadata={
                "resource_id": str(resource.id),
                "subscription_id": str(resource.subscription_id),
                "action": normalized,
                "provider_response": result.get("provider_response", {}),
            },
        )

        return {
            "resource_id": str(resource.id),
            "subscription_id": str(resource.subscription_id),
            "action": normalized,
            "power_state": target_state,
        }

    @staticmethod
    def _triggered_by(actor: User) -> str:
        role = getattr(actor, "role", "")
        if role == UserRole.ADMIN:
            return "admin"
        if role == UserRole.CUSTOMER:
            return "customer"
        return "system"
