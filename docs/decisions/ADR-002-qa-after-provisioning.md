# ADR-002 — QA Verification After Provisioning, Not Before

**Date:** 2026-03-02
**Status:** Accepted
**Decided by:** Product owner decision

---

## Decision

Support staff verify the lab works **after** AWX provisions it, not before.
The customer only receives access once staff have passed all QA checklist items.

State flow: `PROVISIONING_COMPLETE → SUPPORT_QA → READY_FOR_DELIVERY → ACTIVE`

---

## Context

The original system had a pre-approval step where support verified account
details before provisioning started. This meant a perfectly-approved order
could still produce a broken lab — the customer would get access to something
that didn't work.

---

## Alternatives Considered

**A) Pre-provision approval (original design)**
Support approves account/payment validity before AWX runs.
Rejected: doesn't catch provisioning failures. Customer still gets broken labs.

**B) Automated QA only (no human check)**
AWX runs health checks and auto-delivers on success.
Rejected: not enough for initial launch — manual verification gives confidence
that the full stack (EVE-NG + OpenStack + Inuvika) is working correctly before
handing to the customer. Can revisit after stable patterns emerge.

**C) Post-provision QA (chosen)**
Staff verify the actual live lab before delivery.
Accepted: guarantees customers never receive a broken lab.

---

## Consequences

- New state `SUPPORT_QA` and `QA_FAILED` added to the state machine
- Support team has a work queue — they must action labs promptly to avoid delay
- `QAChecklistTemplate` per product defines what to check (not hardcoded)
- `steps_completed` from AWX callback pre-populates any failed checklist items
- SLA implication: provisioning + QA adds time before customer gets access;
  the 120-minute lead time (`PROVISIONING_LEAD_TIME_MINUTES`) partially offsets this
- If support team grows, QA process can be automated per-step in future
