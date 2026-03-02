# ADR-001 — All State Transitions in a Single Service Class

**Date:** 2026-03-02
**Status:** Accepted
**Decided by:** Project design (pre-implementation)

---

## Decision

All `Order.state` transitions happen exclusively in
`backend/apps/orders/services/state_machine.py` — class `OrderStateMachine`.

No other file may set `Order.state` directly.

---

## Context

The order lifecycle has 13 states and 15+ transitions, each with guard
conditions, side effects (emails, QA init, AWX jobs), and audit requirements.
These transitions are triggered from four different sources: Stripe webhooks,
AWX webhooks, Celery tasks, and admin API actions.

---

## Alternatives Considered

**A) Transition logic scattered across each trigger point**
Each webhook/task/view handles its own transition.
Rejected: duplicates guard logic, impossible to audit, easy to miss a side effect.

**B) Django signals on `Order.save()`**
Use `post_save` signal to react to state changes.
Rejected: signals are implicit, hard to test, and make call order unpredictable.
Also impossible to pass actor/context to the signal handler cleanly.

**C) Django FSM library (`django-fsm`)**
Use a third-party finite state machine library.
Rejected: adds dependency, hides transition logic in decorators, harder for
agents to read and extend. Manual implementation is ~100 lines and fully explicit.

---

## Consequences

- Every state change is in one place — easy to audit and test
- Guards are explicit and raise `InvalidStateTransitionError` with a clear message
- Side effects (email, QA init, audit log) are guaranteed to run on every transition
- New agents must be told about this rule (it's in AGENTS.md section 4)
- Testing is straightforward: one test file covers all transitions
