# ADR-003 — Celery Beat Polling for Scheduling (Not apply_async eta)

**Date:** 2026-03-02
**Status:** Accepted
**Decided by:** Project design (pre-implementation)

---

## Decision

Provisioning and destroy jobs are triggered by Celery Beat periodic tasks that
poll the database every 2-5 minutes. We do NOT use `apply_async(eta=datetime)`
to schedule individual tasks at a future time.

Relevant tasks:
- `orders.trigger_due_provisioning_jobs` — runs every 2 minutes
- `orders.trigger_due_destroy_jobs` — runs every 5 minutes

---

## Context

Each order needs provisioning triggered at `provision_trigger_time`
(= `start_time - PROVISIONING_LEAD_TIME_MINUTES`) and destruction triggered
at `end_time`. These are dynamic, per-order datetimes.

---

## Alternatives Considered

**A) `apply_async(eta=provision_trigger_time)` — schedule individual tasks**
Each order schedules its own Celery task at creation time.
Rejected: ETAs are stored in Redis. If Redis restarts or is flushed, ALL
scheduled jobs are silently lost with no recovery path. Unacceptable data loss.

**B) Celery Beat + DB polling (chosen)**
A periodic task runs every few minutes, queries PostgreSQL for orders due for
action, and processes them.
Accepted: durable — schedule lives in PostgreSQL not Redis. Cancellation is
automatic: if an order is cancelled, the next Beat run skips it because the
state check fails. No need to cancel individual tasks.

**C) Django-celery-beat `PeriodicTask` per order**
Create a `PeriodicTask` row in DB per order.
Rejected: complex lifecycle management, DB grows with every order, harder
to query "what's due now" across all orders.

---

## Consequences

- Provisioning granularity is ±2 minutes (acceptable for 120-minute lead time)
- Destroy granularity is ±5 minutes (acceptable — customer is notified in advance)
- Polling queries: `OrderItem.objects.filter(state=..., provision_trigger_time__lte=now())`
  — ensure these fields are indexed
- Beat schedule is defined in `config/celery.py` — do not move it elsewhere
- `django-celery-beat` is used so Beat schedule is stored in DB (not in code),
  which means schedule changes don't require a code deploy
