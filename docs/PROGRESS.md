# CloudMyLab — Implementation Progress

**Last updated by:** Codex — 2026-03-02
**Current sprint:** Week 8
**Overall status:** Week 8 complete

> This file is the source of truth for implementation state.
> Every AI agent session MUST read this at the start and update it at the end.
> Never leave a session without updating the relevant section below.

---

## How to Read This File

- ✅ Done — implemented, tested, working
- 🔄 In Progress — partially implemented this session
- ⚠️ Blocked — needs decision or external input before continuing
- ❌ Not Started — not yet touched
- 🐛 Known Issue — implemented but has a known problem (see notes)

---

## Quick Status Snapshot

| Week | Focus | Status | Last Touched |
|------|-------|--------|--------------|
| 1 | Dev environment + skeleton | ✅ | 2026-03-02 |
| 2 | Authentication | ✅ | 2026-03-02 |
| 3 | Products + scheduling | ✅ | 2026-03-02 |
| 4 | Orders + Stripe checkout | ✅ | 2026-03-02 |
| 5 | Celery scheduling + AWX provisioning | ✅ | 2026-03-02 |
| 6 | Support QA workflow | ✅ | 2026-03-02 |
| 7 | Lab lifecycle (destroy + extend) | ✅ | 2026-03-02 |
| 8 | Admin observability + retry | ✅ | 2026-03-02 |
| 9 | Customer frontend | ❌ | — |
| 10 | Staff admin frontend | ❌ | — |
| 11 | Security + production infra | ❌ | — |
| 12 | Testing + launch | ❌ | — |

---

## Week 1 — Dev Environment & Skeleton

**Goal:** `docker compose up` runs all services. Health check returns 200.

### Tasks
- [x] Docker Compose — all services running
- [x] Django project structure (all apps created, settings split)
- [x] `GET /api/v1/health` endpoint
- [x] `GET /api/v1/integrations/status` endpoint
- [x] GitHub Actions CI (ruff + pytest on PR)
- [x] `seed_dev` management command skeleton

### Notes
- Verified with `docker compose up -d --build`, health endpoint returns 200 operational, frontend returns 200.
- Added baseline backend test coverage for system endpoints in `apps/core/tests/test_views.py` (2 tests passing).
- Updated `backend/requirements/base.txt` pin `django-encrypted-fields` from `0.2.*` to `1.1.*` because `0.2.*` is unavailable on PyPI and blocked builds.
- Added pre-commit hooks via `.pre-commit-config.yaml` (`ruff` + frontend `npm run lint`) and verified frontend lint passes in container.

---

## Week 2 — Authentication

**Goal:** Full auth flow end-to-end, both customer and staff, with tests.

### Tasks
- [x] `User` model + custom `UserManager`
- [x] `EmailVerificationToken` model
- [x] `POST /api/v1/auth/register`
- [x] `POST /api/v1/auth/verify-email`
- [x] `POST /api/v1/auth/login` (customer only)
- [x] `POST /api/v1/auth/staff-login` (staff only)
- [x] `POST /api/v1/auth/refresh`
- [x] `POST /api/v1/auth/logout`
- [x] Permission classes: `IsCustomer`, `IsStaffOrAdmin`, `IsAdminOnly`
- [x] Tests: register, verify, login (wrong role = 403), refresh, logout

### Notes
- Added custom auth domain in `apps/accounts` with UUID-based custom `User` model, role enum, and `EmailVerificationToken`.
- Added auth API routes: register, verify-email, customer login, staff login, refresh, logout, and authenticated profile.
- Added migration `accounts/0001_initial.py` and reset local dev Postgres volume once to resolve custom-user migration history mismatch from Week 1 bootstrap.
- Added auth integration tests in `apps/accounts/tests/test_auth_views.py` (9 tests passing).

---

## Week 3 — Products & Scheduling

**Goal:** Products browseable, schedule slots return correctly windowed results.

### Tasks
- [x] `Product` model (with `lab_name`, `awx_provision_template_id`, `awx_destroy_template_id`, `resource_metadata`)
- [x] `QAChecklistTemplate` model
- [x] `GET /api/v1/products`
- [x] `GET /api/v1/products/{id}/schedule-slots`
- [x] Seed: 2 demo products with QA templates
- [x] Tests: slot window calculation, lead time enforcement

### Notes
- Implemented `products` app models, serializers, services, URLs, and admin registration.
- Added schedule slots calculation constrained by lead time and booking horizon.
- Seeded two demo products with user-provided lab names:
  - `Cisco Firepower Lab`
  - `Fortinet Firewall Labs`
- AWX template IDs use shared defaults from `.env` (`AWX_DEFAULT_PROVISION_TEMPLATE_ID`, `AWX_DEFAULT_DESTROY_TEMPLATE_ID`).
- Added `apps/products/tests/test_views.py` (4 tests passing).

---

## Week 4 — Orders & Stripe Checkout

**Goal:** Customer can pay, order reaches `PROVISIONING_SCHEDULED`.

### Tasks
- [x] `Order`, `OrderItem`, `OrderStateHistory`, `OrderExtension` models
- [x] `OrderStateMachine` class (all transitions, guards)
- [x] `AuditLog` model + `write_audit()` helper
- [x] `StripeWebhookLog` model
- [x] `POST /api/v1/orders`
- [x] `POST /api/v1/checkout/session`
- [x] `POST /api/v1/checkout/apply-coupon`
- [x] `POST /api/v1/webhooks/stripe`
- [x] `GET /api/v1/orders` + `GET /api/v1/orders/{id}`
- [x] Tests: order creation guards, Stripe webhook idempotency

### Notes
- Implemented orders domain models, state machine, and state-history/audit logging foundation for lifecycle tracking.
- Implemented order APIs (`create`, `list`, `detail`) with scheduling guards aligned to lead time and booking horizon.
- Implemented Stripe checkout session API and Stripe webhook handler with idempotency via `StripeWebhookLog`.
- Coupon endpoint intentionally returns 400 (`"Coupons are not enabled yet."`) per user instruction for this phase.
- Added tests for order creation guards, checkout session, webhook transitions, and webhook duplicate-event idempotency.

---

## Week 5 — Celery Scheduling + AWX Provisioning

**Goal:** Full pipeline PROVISIONING_SCHEDULED → AWX → SUPPORT_QA working.

### Tasks
- [x] `AWXJob`, `AWXWebhookLog` models
- [x] `AWXService` class: `launch_provision_job()`, `cancel_job()`
- [x] Celery Beat task: `trigger_due_provisioning_jobs` (every 2 min)
- [x] `POST /api/v1/webhooks/awx`
- [x] QA checklist initialisation on `SUPPORT_QA` entry
- [x] `notify_staff_qa_ready` email task
- [x] AWX mock mode (`AWX_MOCK_MODE=true`)
- [x] Tests: scheduling task, AWX webhook success + failure + duplicate

### Notes
- Implemented `apps/awx` domain with `AWXJob` and `AWXWebhookLog`, including idempotent webhook processing.
- Added `AWXService` with mock/real launch paths and cancel support; launch payload includes `callback_secret`.
- Added scheduler task `orders.trigger_due_provisioning_jobs` to launch due provisioning jobs and transition order state to `PROVISIONING`.
- Implemented AWX webhook endpoint:
  - success: stores lab/infrastructure payload on `OrderItem`, transitions `PROVISIONING -> PROVISIONING_COMPLETE -> SUPPORT_QA`
  - failure: stores `failure_step`/`error_message`, transitions to `FAILED`
  - duplicate callbacks prevented by `AWXWebhookLog`
- Added QA checklist model and initialization service; checklist is initialized when order enters `SUPPORT_QA`.
- Added staff notification task `notifications.notify_staff_qa_ready`.
- Added tests:
  - `apps/orders/tests/test_tasks.py`
  - `apps/awx/tests/test_webhook_awx.py`

---

## Week 6 — Support QA Workflow

**Goal:** Staff can QA-verify and deliver labs. Full QA loop tested.

### Tasks
- [x] `QAChecklistItem` service: `pass_item()`, `fail_item()`, `resolve_item()`
- [x] Auto-transition to `READY_FOR_DELIVERY` when all required items pass
- [x] `GET /api/v1/admin/orders/queue`
- [x] `POST /api/v1/admin/orders/{id}/qa/complete-item`
- [x] `POST /api/v1/admin/orders/{id}/qa/fail-item`
- [x] `POST /api/v1/admin/orders/{id}/qa/resolve-item`
- [x] `POST /api/v1/admin/orders/{id}/deliver`
- [x] `GET /api/v1/admin/orders/{id}` (full detail)
- [x] `send_lab_ready_email` task triggered on delivery
- [x] Tests: each QA transition, guard violations, delivery gate

### Notes
- Implemented QA service methods (`pass_item`, `fail_item`, `resolve_item`, `deliver_order`) with audit events and state machine transitions.
- Added staff/admin QA workflow endpoints and routing under `/api/v1/admin/orders/*`.
- Added `send_lab_ready_email` Celery task and customer email service for delivery notification.
- Strengthened state machine guard for `READY_FOR_DELIVERY` so all required checklist items must be `PASSED`.
- Added Week 6 API tests in `apps/qa/tests/test_admin_views.py` (8 tests passing).

---

## Week 7 — Lab Lifecycle (Destroy + Extend)

**Goal:** Labs auto-destroy on schedule. Extensions work end-to-end.

### Tasks
- [x] `AWXService.launch_destroy_job()`
- [x] Celery Beat task: `trigger_due_destroy_jobs` (every 5 min)
- [x] AWX destroy callback → `DESTROYED`
- [x] `POST /api/v1/orders/{id}/extend`
- [x] Stripe extension webhook handler
- [x] `GET /api/v1/notifications/expiry`
- [x] `send_expiry_warnings` Celery task (hourly)
- [x] `POST /api/v1/admin/orders/{id}/cancel`
- [x] Tests: destroy scheduling, extension payment, cancel at each state

### Notes
- Implemented extension checkout endpoint (`POST /api/v1/orders/{id}/extend`) and Stripe extension payment handling (`payment_scope=extension`).
- Implemented destroy scheduler (`orders.trigger_due_destroy_jobs`) and AWX destroy callback completion path to transition orders/items to `DESTROYED`.
- Added notifications expiry endpoint (`GET /api/v1/notifications/expiry`) and expiry warning email task logic.
- Added admin cancel endpoint (`POST /api/v1/admin/orders/{id}/cancel`) with safe AWX cancel/destroy orchestration behavior.
- Added Week 7 tests across tasks/webhooks/admin lifecycle flows.

---

## Week 8 — Admin Observability & Retry

**Goal:** Staff have full visibility and recovery tools.

### Tasks
- [x] `GET /api/v1/admin/orders/{id}/awx-jobs`
- [x] `GET /api/v1/admin/orders/{id}/audit`
- [x] `GET /api/v1/admin/logs/audit`
- [x] `GET /api/v1/admin/customers/{user_id}`
- [x] `POST /api/v1/admin/orders/{id}/retry-provisioning`
- [x] `GET /api/v1/admin/integrations/awx-templates`
- [x] Dev endpoints (behind `ENABLE_ADMIN_DEV_ENDPOINTS` flag)
- [x] Tests: retry from FAILED, audit log filters

### Notes
- Implemented observability endpoints for AWX jobs, order audit trail, and global audit logs with filters.
- Implemented customer detail admin endpoint with order summary counts.
- Implemented admin retry-provisioning endpoint for `FAILED` orders.
- Implemented admin AWX template listing endpoint via `AWXService.get_job_templates()`.
- Added admin dev endpoints behind `ENABLE_ADMIN_DEV_ENDPOINTS`:
  - `POST /api/v1/admin/dev/trigger-provisioning`
  - `POST /api/v1/admin/dev/trigger-destroy`
  - `POST /api/v1/admin/dev/mock-awx-callback`
- Added Week 8 tests for retry flow and audit log filtering.
- Added API contract artifacts:
  - Live Swagger UI (`/api/docs/swagger/`) and ReDoc (`/api/docs/redoc/`)
  - OpenAPI spec export (`docs/api/openapi.json`, `docs/api/openapi.yaml`)
  - Postman collection export (`docs/api/cloudmylab.postman_collection.json`)

---

## Week 9 — Customer Frontend

**Goal:** Complete customer journey usable in browser.

### Tasks
- [ ] Auth pages (login, register, verify)
- [ ] Product listing + slot picker UI
- [ ] Order creation → Stripe Checkout redirect
- [ ] Customer dashboard (order list + state badges)
- [ ] Order detail (state timeline + lab access card)
- [ ] Extension flow UI
- [ ] Expiry warning banner
- [ ] TypeScript types in `lib/types.ts`

### Notes
_No notes yet._

---

## Week 10 — Staff Admin Frontend

**Goal:** Staff can run QA → Delivery workflow from browser.

### Tasks
- [ ] Staff login
- [ ] QA work queue (filterable)
- [ ] Order detail: QA checklist (pass/fail/resolve per item)
- [ ] AWX job log viewer
- [ ] State history timeline
- [ ] Deliver button (disabled unless `READY_FOR_DELIVERY`)
- [ ] Retry + Cancel with confirmation modal

### Notes
_No notes yet._

---

## Week 11 — Security + Production Infra

**Goal:** Production-hardened, encrypted, observable, deployable.

### Tasks
- [ ] Sentry (Django + Next.js)
- [ ] `django-structlog` structured logging
- [ ] CORS + CSP headers
- [ ] Rate limiting on auth endpoints
- [ ] AWX webhook signature validation (enforced)
- [ ] Stripe webhook signature validation (enforced)
- [ ] `lab_credentials` encrypted at rest (verified)
- [ ] Docker Compose prod config
- [ ] GitHub Actions deploy pipeline
- [ ] Postgres backup strategy documented

### Notes
_No notes yet._

---

## Week 12 — Testing + Launch

**Goal:** Full test suite passing. Production deployed.

### Tasks
- [ ] Complete state machine test suite
- [ ] Stripe + AWX webhook integration tests
- [ ] `factory_boy` factories for all models
- [ ] Locust load test baseline
- [ ] End-to-end smoke test checklist
- [ ] Seed script complete
- [ ] 🚀 Deploy to production

### Notes
_No notes yet._

---

## Known Issues & Blockers

_None yet. Add issues here as they arise. Format:_

```
### ISSUE-001: [Short title]
- **Discovered:** [date] by [agent]
- **Affects:** [app/feature]
- **Description:** [what's wrong]
- **Workaround:** [if any]
- **Status:** Open / Resolved
```

---

## Deviations from Project Plan

_Any place where implementation differs from `docs/project-plan.md`. Format:_

```
### DEV-001: [Short title]
- **Plan says:** [what the plan specified]
- **We did:** [what was actually implemented]
- **Reason:** [why]
- **Impact:** [what else this affects]
```

---

## Environment & Infrastructure Notes

_Anything an agent needs to know about the running environment._

```
DB:    postgresql://cloudmylab:cloudmylab@db:5432/cloudmylab
Redis: redis://redis:6379/0
AWX:   mock mode (AWX_MOCK_MODE=true) until real AWX is connected
Stripe: mock mode (STRIPE_MOCK_MODE=true) until go-live
```
