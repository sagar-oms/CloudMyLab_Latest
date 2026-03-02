from __future__ import annotations

from typing import Any

from apps.audit.models import AuditLog


def write_audit(
    *,
    order,
    actor,
    event_type: str,
    triggered_by: str,
    before_state: str = "",
    after_state: str = "",
    metadata: dict[str, Any] | None = None,
) -> AuditLog:
    return AuditLog.objects.create(
        order=order,
        actor=actor,
        event_type=event_type,
        triggered_by=triggered_by,
        before_state=before_state,
        after_state=after_state,
        metadata=metadata or {},
    )
