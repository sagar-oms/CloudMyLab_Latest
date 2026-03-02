# ADR-004 — AWX as Sole Infrastructure Orchestrator

**Date:** 2026-03-02
**Status:** Accepted
**Decided by:** Product owner + architecture review

---

## Decision

All infrastructure execution (EVE-NG, OpenStack, Inuvika) is handled exclusively
by AWX running Ansible playbooks. Django never calls EVE-NG, OpenStack, or
Inuvika APIs directly.

Django's only AWX interactions:
1. `POST {AWX_BASE_URL}/api/v2/job_templates/{id}/launch/` — launch a job
2. Receive `POST /api/v1/webhooks/awx` — process the result callback

---

## Context

Provisioning a lab involves 4 steps across 3 systems (EVE-NG, OpenStack, Inuvika)
with dependencies, partial failure states, credential management, and retry logic.
Working AWX playbooks for this already exist.

---

## Alternatives Considered

**A) Replace AWX with Python clients in Django/Celery**
Write Python code to call EVE-NG API, OpenStack SDK, and Inuvika API directly.
Rejected: ~4-6 weeks of work to rewrite what already works. Lose AWX's built-in
job history, credential store, RBAC, and retry handling. High operational risk.

**B) AWX for orchestration (chosen)**
Keep AWX. Django fires a job template ID and waits for a structured callback.
Accepted: working playbooks already exist, AWX handles all partial failure and
retry logic internally, Django stays clean and focused on business logic.

---

## Consequences

- Django stores `AWX_PROVISION_TEMPLATE_ID` and `AWX_DESTROY_TEMPLATE_ID`
  per `Product` (not globally) — different lab types can use different playbooks
- Django must store OpenStack resource IDs (`vm_id`, `network_id`, `router_id`)
  from the provision callback — these are required by the destroy job
- `AWX_MOCK_MODE=true` in development bypasses real AWX and simulates a success
  callback immediately — this must never be true in production
- The AWX callback contract is the boundary: if the playbook changes its output
  structure, `apps/awx/webhook_handler.py` must be updated to match
- AWX credential store holds all secrets for EVE-NG/OpenStack/Inuvika —
  Django never sees these credentials
