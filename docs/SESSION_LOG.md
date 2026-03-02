# CloudMyLab — Session Log

Append-only. Never edit past entries.
Every AI agent session adds one entry at the TOP of the log using the template below.
This gives the next agent a precise handoff: what was done, what was tested, what's next.

---

## How to Add a Session Entry

Copy the template below, fill it in, and paste it ABOVE the previous entry.
Be specific — vague entries ("did some auth stuff") are useless to the next agent.

```markdown
---

## Session [N] — [YYYY-MM-DD] — [Agent: Codex / Gemini / Claude Code]

### What I was asked to do
[The task or week you were given at the start of this session]

### What I implemented
- [file/feature 1] — [one sentence on what it does]
- [file/feature 2] — [one sentence on what it does]

### Tests written
- [test file]: [what it covers, how many tests, pass/fail status]

### Commands to verify my work
```bash
# paste the exact commands another agent can run to verify this works
docker compose exec backend pytest apps/accounts/ -v
```

### What I left incomplete
- [thing 1] — [why it's incomplete, what's needed to finish]

### What the next session should do first
[Specific instruction — not "continue from where I left off" but exactly what to implement]

### Decisions I made (also add to docs/decisions/ if significant)
- [decision 1] — [why]

### Files I created or modified
- `backend/apps/accounts/models.py` — created
- `backend/apps/accounts/views.py` — created
- `backend/config/settings/base.py` — modified (added JWT config)

### Anything broken or surprising
- [issue or surprise] — [what happened, current status]
```

---

## Session Log (newest first)

---

## Session 8 — 2026-03-02 — Agent: Codex

### What I was asked to do
Prepare comprehensive API documentation before frontend work: Swagger UI, OpenAPI specification, and a Postman-importable API dump.

### What I implemented
- Added OpenAPI tooling with `drf-spectacular`:
  - schema endpoint: `/api/schema/`
  - Swagger UI: `/api/docs/swagger/`
  - ReDoc: `/api/docs/redoc/`
- Added endpoint-level OpenAPI metadata (tags, summaries, requests/responses) across auth, system, products, orders, billing, AWX, notifications, and admin views.
- Implemented export command:
  - `python manage.py export_api_contracts`
  - Generates OpenAPI JSON/YAML and Postman collection.
- Generated and committed API artifacts in `docs/api/`:
  - `openapi.json`
  - `openapi.yaml`
  - `cloudmylab.postman_collection.json`
  - `README.md` with usage/regeneration steps.

### Tests written
- No new pytest test modules were required for this docs-contract task.
- Existing suite was run to ensure no regressions after documentation tooling integration.

### Commands to verify my work
```bash
docker compose exec -T backend ruff check .
docker compose exec -T backend pytest
docker compose exec -T backend python manage.py check
docker compose exec -T backend python manage.py export_api_contracts --output-dir /app/api_contracts
curl -sSI http://localhost:8000/api/docs/swagger/
curl -sSI http://localhost:8000/api/docs/redoc/
curl -sS http://localhost:8000/api/schema/ | head
```

### What I left incomplete
- None for this request. Deliverables are implemented and generated.

### What the next session should do first
Proceed with Week 9 frontend implementation using the committed OpenAPI/Postman artifacts as contract source.

### Decisions I made (also add to docs/decisions/ if significant)
- Used `drf-spectacular` as the schema source of truth and generated Postman from that schema to avoid contract drift.
- Stored generated artifacts under `docs/api/` so they are versioned and easy to share/import.
- Kept generation command output location configurable; in containerized runs use `/app/api_contracts` then copy to `docs/api/`.

### Files I created or modified
- `backend/requirements/base.txt` — modified (added `drf-spectacular`)
- `backend/config/settings/base.py` — modified (OpenAPI settings)
- `backend/config/urls.py` — modified (schema/swagger/redoc routes)
- `backend/apps/core/management/__init__.py` — created
- `backend/apps/core/management/commands/__init__.py` — created
- `backend/apps/core/management/commands/export_api_contracts.py` — created
- `backend/apps/accounts/views.py` — modified (OpenAPI annotations)
- `backend/apps/core/views.py` — modified (OpenAPI annotations)
- `backend/apps/products/views.py` — modified (OpenAPI annotations)
- `backend/apps/orders/views.py` — modified (OpenAPI annotations)
- `backend/apps/billing/views.py` — modified (OpenAPI annotations)
- `backend/apps/awx/views.py` — modified (OpenAPI annotations)
- `backend/apps/notifications/views.py` — modified (OpenAPI annotations)
- `backend/apps/qa/views.py` — modified (OpenAPI annotations)
- `docs/api/README.md` — created
- `docs/api/openapi.json` — created
- `docs/api/openapi.yaml` — created
- `docs/api/cloudmylab.postman_collection.json` — created
- `docs/PROGRESS.md` — modified
- `docs/SESSION_LOG.md` — modified

### Anything broken or surprising
- `drf-spectacular` reports non-fatal schema-generation warnings/errors for some plain `APIView` classes, but all target endpoints are present in generated OpenAPI and Postman artifacts.

---

## Session 7 — 2026-03-02 — Agent: Codex

### What I was asked to do
Implement Week 7 and Week 8 sequentially, and stop only if user input was required.

### What I implemented
- Week 7:
  - Implemented destroy lifecycle scheduler in `orders.trigger_due_destroy_jobs`.
  - Completed AWX destroy callback flow to transition `OrderItem`/`Order` to `DESTROYED`.
  - Added customer extension checkout endpoint `POST /api/v1/orders/{id}/extend`.
  - Added Stripe extension webhook handling (`payment_scope=extension`) to mark extension paid, extend end times, and transition order to `EXTENDED`.
  - Added `GET /api/v1/notifications/expiry` endpoint and expiry warning task/email logic.
  - Added admin cancel endpoint `POST /api/v1/admin/orders/{id}/cancel`.
- Week 8:
  - Added admin observability endpoints:
    - `GET /api/v1/admin/orders/{id}/awx-jobs`
    - `GET /api/v1/admin/orders/{id}/audit`
    - `GET /api/v1/admin/logs/audit`
    - `GET /api/v1/admin/customers/{user_id}`
    - `GET /api/v1/admin/integrations/awx-templates`
  - Added admin recovery endpoint:
    - `POST /api/v1/admin/orders/{id}/retry-provisioning`
  - Added dev-only endpoints behind `ENABLE_ADMIN_DEV_ENDPOINTS`:
    - `POST /api/v1/admin/dev/trigger-provisioning`
    - `POST /api/v1/admin/dev/trigger-destroy`
    - `POST /api/v1/admin/dev/mock-awx-callback`
- Strengthened state-machine transitions:
  - Allow safe cancel from `FAILED`
  - Allow `CANCELLED -> DESTROYED` on destroy callback
  - Propagate key order lifecycle states to order items (`ACTIVE`, `EXTENDED`, `CANCELLED`, `DESTROYED`)

### Tests written
- `backend/apps/orders/tests/test_extension_views.py`: extension checkout endpoint coverage. Status: pass.
- `backend/apps/billing/tests/test_webhook_stripe_extension.py`: extension payment webhook behavior. Status: pass.
- `backend/apps/orders/tests/test_tasks.py`: added destroy scheduler test. Status: pass.
- `backend/apps/notifications/tests/test_views.py`: expiry endpoint filtering behavior. Status: pass.
- `backend/apps/qa/tests/test_admin_lifecycle_observability.py`: cancel flow (multi-state), retry provisioning, AWX jobs endpoint, and audit filter tests. Status: pass.
- `backend/apps/awx/tests/test_webhook_awx.py`: added destroy callback success transition test. Status: pass.

### Commands to verify my work
```bash
docker compose exec -T backend ruff check .
docker compose exec -T backend pytest apps/orders/tests/test_extension_views.py -v
docker compose exec -T backend pytest apps/billing/tests/test_webhook_stripe_extension.py -v
docker compose exec -T backend pytest apps/orders/tests/test_tasks.py -v
docker compose exec -T backend pytest apps/notifications/tests/test_views.py -v
docker compose exec -T backend pytest apps/awx/tests/test_webhook_awx.py -v
docker compose exec -T backend pytest apps/qa/tests/test_admin_lifecycle_observability.py -v
docker compose exec -T backend pytest apps/qa/tests/test_admin_views.py -v
docker compose exec -T backend pytest
docker compose exec -T backend python manage.py check
docker compose exec -T backend python manage.py makemigrations --check --dry-run
```

### What I left incomplete
- Week 9+ frontend and production hardening phases are not started.

### What the next session should do first
Start Week 9 customer frontend: auth pages, products/slot picker, order + extension flows, and dashboard/detail pages against the now-complete backend APIs.

### Decisions I made (also add to docs/decisions/ if significant)
- Kept extension/cancel/retry orchestration in service + admin views to preserve the existing “thin view, service/state-machine logic” pattern.
- Used sequential pytest runs where needed because this environment has intermittent test DB collisions under concurrent test commands.
- Implemented dev endpoints guarded by `ENABLE_ADMIN_DEV_ENDPOINTS` and admin permission to avoid accidental exposure.

### Files I created or modified
- `backend/apps/orders/views.py` — modified
- `backend/apps/orders/urls.py` — modified
- `backend/apps/orders/serializers.py` — modified
- `backend/apps/orders/tasks.py` — modified
- `backend/apps/orders/services/state_machine.py` — modified
- `backend/apps/orders/tests/test_tasks.py` — modified
- `backend/apps/orders/tests/test_extension_views.py` — created
- `backend/apps/billing/stripe_service.py` — modified
- `backend/apps/billing/views.py` — modified
- `backend/apps/billing/tests/test_webhook_stripe_extension.py` — created
- `backend/apps/awx/views.py` — modified
- `backend/apps/awx/tests/test_webhook_awx.py` — modified
- `backend/apps/notifications/services.py` — modified
- `backend/apps/notifications/tasks.py` — modified
- `backend/apps/notifications/views.py` — modified
- `backend/apps/notifications/urls.py` — created
- `backend/apps/notifications/tests/test_views.py` — created
- `backend/apps/qa/serializers.py` — modified
- `backend/apps/qa/services.py` — modified
- `backend/apps/qa/views.py` — modified
- `backend/apps/qa/urls.py` — modified
- `backend/apps/qa/tests/test_admin_lifecycle_observability.py` — created
- `backend/config/urls.py` — modified
- `docs/PROGRESS.md` — modified
- `docs/SESSION_LOG.md` — modified

### Anything broken or surprising
- Running test commands concurrently still intermittently caused `test_cloudmylab` database create/drop races; sequential execution was stable and all tests passed.

---

## Session 6 — 2026-03-02 — Agent: Codex

### What I was asked to do
Proceed to the next phase after Week 5, which is Week 6 (Support QA workflow).

### What I implemented
- Implemented QA workflow service methods in `apps/qa/services.py`:
  - `pass_item()`
  - `fail_item()`
  - `resolve_item()`
  - `deliver_order()`
  - `get_qa_progress()`
- Implemented staff/admin QA endpoints:
  - `GET /api/v1/admin/orders/queue`
  - `GET /api/v1/admin/orders/{id}`
  - `POST /api/v1/admin/orders/{id}/qa/complete-item`
  - `POST /api/v1/admin/orders/{id}/qa/fail-item`
  - `POST /api/v1/admin/orders/{id}/qa/resolve-item`
  - `POST /api/v1/admin/orders/{id}/deliver`
- Added QA serializers for request/response payloads, QA item detail, admin order queue/detail outputs, AWX job summary, and audit entries.
- Added QA URLs and wired them into global API routing.
- Added delivery notification task `notifications.send_lab_ready_email` and customer email service helper.
- Updated order serializer QA summary to return live QA progress.
- Tightened state-machine guard for `READY_FOR_DELIVERY` so required checklist items must be passed.

### Tests written
- `backend/apps/qa/tests/test_admin_views.py`: 8 tests covering queue/detail endpoints, complete/fail/resolve transitions, guard violations, and delivery gate behavior. Status: pass.

### Commands to verify my work
```bash
docker compose exec -T backend ruff check .
docker compose exec -T backend pytest apps/qa/tests/test_admin_views.py -v
docker compose exec -T backend pytest apps/awx/tests/test_webhook_awx.py -v
docker compose exec -T backend pytest
docker compose exec -T backend python manage.py check
docker compose exec -T backend python manage.py makemigrations --check --dry-run
```

### What I left incomplete
- Week 7 (destroy scheduling + extension flow) not started.

### What the next session should do first
Start Week 7 by implementing destroy scheduling (`orders.trigger_due_destroy_jobs`) plus AWX destroy callback state handling validation and order extension checkout/webhook flow.

### Decisions I made (also add to docs/decisions/ if significant)
- Kept QA transition validation primarily in service methods and reinforced `READY_FOR_DELIVERY` rule in the state machine for central guard safety.
- Used `transaction.on_commit` for delivery email dispatch and mocked it in tests where needed due test transaction behavior.
- Continued running pytest commands sequentially to avoid known transient test DB collisions in this environment.

### Files I created or modified
- `backend/apps/qa/services.py` — modified
- `backend/apps/qa/views.py` — modified
- `backend/apps/qa/serializers.py` — created
- `backend/apps/qa/urls.py` — created
- `backend/apps/qa/tests/test_admin_views.py` — created
- `backend/apps/orders/services/state_machine.py` — modified
- `backend/apps/orders/serializers.py` — modified
- `backend/apps/notifications/services.py` — modified
- `backend/apps/notifications/tasks.py` — modified
- `backend/config/urls.py` — modified
- `docs/PROGRESS.md` — modified
- `docs/SESSION_LOG.md` — modified

### Anything broken or surprising
- Parallel pytest execution again triggered transient `test_cloudmylab` database create/drop races; sequential test runs were stable and all checks passed.

---

## Session 5 — 2026-03-02 — Agent: Codex

### What I was asked to do
Start the next phase (Week 5) after committing Week 4, with explicit user constraint that coupons are not needed yet.

### What I implemented
- Implemented AWX domain models in `apps/awx`:
  - `AWXJob`
  - `AWXWebhookLog`
  - enums for job type/status
- Implemented `AWXService` with:
  - `launch_provision_job()`
  - `launch_destroy_job()`
  - `cancel_job()`
  - `get_job_templates()`
  - mock mode support (`AWX_MOCK_MODE=true`) with generated AWX job IDs
- Implemented AWX webhook endpoint `POST /api/v1/webhooks/awx` with:
  - `X-AWX-Token` validation against `AWX_CALLBACK_SECRET`
  - callback idempotency via `AWXWebhookLog`
  - success path: store lab/infrastructure fields and transition to `SUPPORT_QA`
  - failure path: store `failure_step`/`error_message` and transition to `FAILED`
- Implemented provisioning scheduler task:
  - `orders.trigger_due_provisioning_jobs` (scans due `PROVISIONING_SCHEDULED` items and launches AWX jobs)
- Implemented QA checklist foundation needed by Week 5:
  - `QAChecklistItem` model
  - checklist initialization service (`initialize_checklist_for_order`)
  - state-machine hook on transition to `SUPPORT_QA`
- Implemented staff notification task:
  - `notifications.notify_staff_qa_ready`
- Kept coupon behavior unchanged (`POST /api/v1/checkout/apply-coupon` still returns 400 disabled).

### Tests written
- `backend/apps/orders/tests/test_tasks.py`: 1 test for provisioning scheduler launch + transition behavior. Status: pass.
- `backend/apps/awx/tests/test_webhook_awx.py`: 3 tests for AWX webhook success, failure, and duplicate callback idempotency. Status: pass.

### Commands to verify my work
```bash
docker compose exec -T backend python manage.py makemigrations awx qa
docker compose exec -T backend python manage.py migrate
docker compose exec -T backend ruff check .
docker compose exec -T backend pytest apps/orders/tests/test_tasks.py -v
docker compose exec -T backend pytest apps/awx/tests/test_webhook_awx.py -v
docker compose exec -T backend pytest apps/billing/tests -v
docker compose exec -T backend pytest
docker compose exec -T backend python manage.py check
docker compose exec -T backend python manage.py makemigrations --check --dry-run
```

### What I left incomplete
- Week 6 (Support QA workflow APIs + transitions) not started yet.

### What the next session should do first
Start Week 6 by implementing QA pass/fail/resolve services and staff admin endpoints (`queue`, `qa/*`, `deliver`) on top of the `QAChecklistItem` foundation added in this session.

### Decisions I made (also add to docs/decisions/ if significant)
- Implemented `QAChecklistItem` in Week 5 (earlier than Week 6) because checklist initialization is a Week 5 requirement.
- Used idempotency-first AWX webhook handling (`AWXWebhookLog`) to keep callbacks safe for retries.
- Preserved coupon-disabled behavior exactly as requested by user.

### Files I created or modified
- `backend/apps/awx/models.py` — modified
- `backend/apps/awx/services.py` — modified
- `backend/apps/awx/views.py` — modified
- `backend/apps/awx/urls.py` — created
- `backend/apps/awx/admin.py` — created
- `backend/apps/awx/migrations/0001_initial.py` — created
- `backend/apps/awx/tests/test_webhook_awx.py` — created
- `backend/apps/orders/tasks.py` — created
- `backend/apps/orders/services/state_machine.py` — modified
- `backend/apps/orders/tests/test_tasks.py` — created
- `backend/apps/billing/views.py` — modified
- `backend/apps/qa/models.py` — modified
- `backend/apps/qa/services.py` — modified
- `backend/apps/qa/admin.py` — created
- `backend/apps/qa/migrations/0001_initial.py` — created
- `backend/apps/notifications/services.py` — modified
- `backend/apps/notifications/tasks.py` — created
- `backend/config/settings/base.py` — modified
- `backend/config/urls.py` — modified
- `docs/PROGRESS.md` — modified
- `docs/SESSION_LOG.md` — modified

### Anything broken or surprising
- Running pytest commands in parallel caused transient Django test database setup collisions (`test_cloudmylab` drop/create race). Sequential runs were stable and all tests passed.

---

## Session 4 — 2026-03-02 — Agent: Codex

### What I was asked to do
Start Week 4 implementation and avoid assumptions by asking for user input where needed. User explicitly confirmed coupons are not needed yet.

### What I implemented
- Implemented orders domain models in `apps/orders`: `Order`, `OrderItem`, `OrderStateHistory`, `OrderExtension` with Week 4 state fields.
- Implemented order state machine in `apps/orders/services/state_machine.py` with transition guards, state history writes, and audit writes.
- Implemented order creation/list/detail API flow:
  - `POST /api/v1/orders`
  - `GET /api/v1/orders`
  - `GET /api/v1/orders/{id}`
- Implemented audit domain in `apps/audit` with `AuditLog` model and `write_audit()` helper.
- Implemented billing/Stripe domain in `apps/billing`:
  - `StripeWebhookLog` model for idempotency
  - `POST /api/v1/checkout/session`
  - `POST /api/v1/checkout/apply-coupon` (returns 400 as disabled)
  - `POST /api/v1/webhooks/stripe` with mock-mode parsing and payment success transition handling
- Wired billing + orders routes into global `api/v1` URL config.
- Generated and applied new migrations for `orders`, `audit`, and `billing`.

### Tests written
- `backend/apps/orders/tests/test_views.py`: 4 tests for order creation success + scheduling guards. Status: pass.
- `backend/apps/billing/tests/test_checkout_views.py`: 2 tests for checkout session response and coupon-disabled behavior. Status: pass.
- `backend/apps/billing/tests/test_webhook_stripe.py`: 2 tests for webhook transition handling and idempotent duplicate-event behavior. Status: pass.

### Commands to verify my work
```bash
docker compose exec -T backend python manage.py migrate
docker compose exec -T backend ruff check .
docker compose exec -T backend pytest apps/orders/tests/test_views.py -v
docker compose exec -T backend pytest apps/billing/tests -v
docker compose exec -T backend pytest
docker compose exec -T backend python manage.py check
docker compose exec -T backend python manage.py makemigrations --check --dry-run
```

### What I left incomplete
- Week 5 (Celery scheduling + AWX provisioning) not started yet.

### What the next session should do first
Start Week 5 by adding `AWXJob` + `AWXWebhookLog` models and implementing `AWXService.launch_provision_job()` with mock mode path first.

### Decisions I made (also add to docs/decisions/ if significant)
- Kept coupon flow disabled and explicit (`400`) per user instruction to avoid introducing premature billing complexity.
- Kept Stripe webhook tolerant in mock mode to support local/dev workflow without live Stripe signatures.
- Ran tests sequentially to avoid transient test DB collisions seen in earlier sessions.

### Files I created or modified
- `backend/apps/orders/models.py` — modified
- `backend/apps/orders/serializers.py` — created
- `backend/apps/orders/views.py` — modified
- `backend/apps/orders/urls.py` — created
- `backend/apps/orders/admin.py` — created
- `backend/apps/orders/services/__init__.py` — created
- `backend/apps/orders/services/order_service.py` — created
- `backend/apps/orders/services/state_machine.py` — created
- `backend/apps/orders/migrations/0001_initial.py` — created
- `backend/apps/orders/tests/test_views.py` — created
- `backend/apps/orders/services.py` — deleted (replaced by services package)
- `backend/apps/audit/models.py` — modified
- `backend/apps/audit/helpers.py` — created
- `backend/apps/audit/services.py` — modified
- `backend/apps/audit/admin.py` — created
- `backend/apps/audit/migrations/0001_initial.py` — created
- `backend/apps/audit/migrations/0002_initial.py` — created
- `backend/apps/billing/models.py` — modified
- `backend/apps/billing/serializers.py` — created
- `backend/apps/billing/stripe_service.py` — created
- `backend/apps/billing/views.py` — modified
- `backend/apps/billing/urls.py` — created
- `backend/apps/billing/admin.py` — created
- `backend/apps/billing/migrations/0001_initial.py` — created
- `backend/apps/billing/tests/test_checkout_views.py` — created
- `backend/apps/billing/tests/test_webhook_stripe.py` — created
- `backend/config/settings/base.py` — modified
- `backend/config/urls.py` — modified
- `docs/PROGRESS.md` — modified
- `docs/SESSION_LOG.md` — modified

### Anything broken or surprising
- `docker compose` continues showing a non-blocking warning that compose `version` key is obsolete.

---

## Session 3 — 2026-03-02 — Agent: Codex

### What I was asked to do
Start Week 3 (Products + Scheduling) and avoid assumptions by asking for required user inputs.

### What I implemented
- Implemented `Product` and `QAChecklistTemplate` models for `apps/products`.
- Implemented product endpoints:
  - `GET /api/v1/products` (active-only paginated list)
  - `GET /api/v1/products/{id}/schedule-slots` (lead/horizon constrained hourly slots)
- Added product serializers, service layer, URL routing, and Django admin registration.
- Updated `seed_dev` to create exactly 2 demo products and QA templates using user-provided lab names and shared AWX default template IDs.
- Added AWX default template settings in base settings and wired products URLs into global API routes.

### Tests written
- `backend/apps/products/tests/test_views.py`: 4 tests covering active product listing, slot window constraints, beyond-horizon empty response, and duration max guard. Status: pass.

### Commands to verify my work
```bash
docker compose exec -T backend python manage.py migrate
docker compose exec -T backend python manage.py seed_dev
docker compose exec -T backend pytest apps/products/tests/test_views.py -v
docker compose exec -T backend pytest
docker compose exec -T backend ruff check .
```

### What I left incomplete
- Week 4 work (orders + Stripe checkout) not started.
- Third lab name provided by user (`Palo Alto Firewall Labs`) intentionally not seeded because user confirmed 2 products only for this phase.

### What the next session should do first
Start Week 4 by implementing `orders` + `billing` foundational models (`Order`, `OrderItem`, `OrderStateHistory`, `OrderExtension`, `StripeWebhookLog`) and state machine skeleton.

### Decisions I made (also add to docs/decisions/ if significant)
- Used shared AWX defaults from `.env` for both seeded products per user instruction.
- Seed command now has explicit default demo lab names from user input to avoid hidden assumptions.

### Files I created or modified
- `backend/apps/products/models.py` — modified
- `backend/apps/products/serializers.py` — created
- `backend/apps/products/services.py` — modified
- `backend/apps/products/views.py` — modified
- `backend/apps/products/urls.py` — created
- `backend/apps/products/admin.py` — created
- `backend/apps/products/migrations/0001_initial.py` — created
- `backend/apps/products/tests/test_views.py` — created
- `backend/apps/products/management/commands/seed_dev.py` — modified
- `backend/config/settings/base.py` — modified
- `backend/config/urls.py` — modified
- `docs/PROGRESS.md` — modified
- `docs/SESSION_LOG.md` — modified

### Anything broken or surprising
- Running multiple `pytest` commands concurrently in the same environment caused transient test DB setup errors. Sequential runs were stable and all tests passed.

---

## Session 2 — 2026-03-02 — Agent: Codex

### What I was asked to do
Make a commit for completed Phase 1 and start the next phase (Week 2: Authentication).

### What I implemented
- Committed Week 1 baseline as commit `6c83b02` (`[platform] implement week1 foundation skeleton`).
- Implemented custom auth models in `apps/accounts`: `User` (custom auth model + manager + roles) and `EmailVerificationToken`.
- Implemented auth service layer for registration, email verification, role-gated login, refresh handling, and logout cookie handling.
- Implemented auth endpoints: register, verify-email, login, staff-login, refresh, logout, plus authenticated profile endpoint.
- Added permission classes: `IsCustomer`, `IsStaffOrAdmin`, `IsAdminOnly`.
- Wired auth routes into `/api/v1/*` URL namespace.
- Generated initial accounts migration `0001_initial`.

### Tests written
- `backend/apps/accounts/tests/test_auth_views.py`: 9 tests covering register, verify-email, customer/staff login success, role rejection (403), refresh via cookie, logout cookie clear, and profile endpoint. Status: pass.

### Commands to verify my work
```bash
docker compose up -d
docker compose exec -T backend python manage.py showmigrations accounts
docker compose exec -T backend pytest apps/accounts/tests/test_auth_views.py -v
docker compose exec -T backend pytest
docker compose exec -T backend ruff check .
docker compose exec -T frontend npx tsc --noEmit
docker compose exec -T frontend npm run lint
```

### What I left incomplete
- Week 3 work (products/scheduling) not started.
- Frontend auth pages are not yet implemented (API backend is ready).

### What the next session should do first
Start Week 3: implement `Product` and `QAChecklistTemplate` models + schedule slots endpoint and tests.

### Decisions I made (also add to docs/decisions/ if significant)
- Enforced email verification before login (`403` when unverified) to keep auth flow aligned with verification requirement.
- Regenerated local dev database volume once because adding a custom user model after initial bootstrap caused migration history inconsistency (`admin` applied before `accounts` dependency).
- Kept refresh implementation cookie-based with HttpOnly cookie and returned only a new access token from refresh endpoint.

### Files I created or modified
- `backend/apps/accounts/models.py` — modified
- `backend/apps/accounts/services.py` — modified
- `backend/apps/accounts/views.py` — modified
- `backend/apps/accounts/permissions.py` — created
- `backend/apps/accounts/serializers.py` — created
- `backend/apps/accounts/urls.py` — created
- `backend/apps/accounts/migrations/0001_initial.py` — created
- `backend/apps/accounts/tests/test_auth_views.py` — created
- `backend/config/settings/base.py` — modified
- `backend/config/urls.py` — modified
- `docs/PROGRESS.md` — modified
- `docs/SESSION_LOG.md` — modified

### Anything broken or surprising
- Running multiple `pytest` commands in parallel caused a transient test DB collision (`test_cloudmylab already exists`); rerunning sequentially resolved it.

---

## Session 1 — 2026-03-02 — Agent: Codex

### What I was asked to do
Implement Phase 1 (Week 1: Dev environment and skeleton).

### What I implemented
- Backend Django scaffold (`manage.py`, `config/`, split settings, Celery wiring) — created runnable project baseline.
- App skeletons (`accounts`, `products`, `orders`, `billing`, `qa`, `awx`, `notifications`, `audit`, `core`) — created app packages, migrations packages, and placeholder service/view/model files.
- Week 1 APIs — implemented `GET /api/v1/health` and `GET /api/v1/integrations/status`.
- Seed command skeleton — implemented `python manage.py seed_dev` stub under products management commands.
- Frontend skeleton — added minimal Next.js app and `frontend/Dockerfile` so compose frontend service runs on port 3000.
- CI workflow — added `.github/workflows/ci.yml` to run `ruff` and `pytest` for backend on PR/push.
- Pre-commit hooks — added `.pre-commit-config.yaml` with `ruff` and frontend lint hooks; added frontend ESLint config.
- Dependency unblocker — changed `django-encrypted-fields` pin from `0.2.*` to `1.1.*` because `0.2.*` cannot be installed from PyPI.

### Tests written
- `backend/apps/core/tests/test_views.py`: 2 tests covering health endpoint success response and integrations-status response structure. Status: pass.

### Commands to verify my work
```bash
docker compose up -d --build
curl -sS http://localhost:8000/api/v1/health
curl -sS http://localhost:8000/api/v1/integrations/status
curl -sS -I http://localhost:3000
docker compose exec -T backend pytest
docker compose exec -T backend ruff check .
docker compose exec -T frontend npm run lint
docker compose exec -T backend python manage.py seed_dev
docker compose ps
```

### What I left incomplete
- Week 2+ feature implementation is not started (auth, domain models, business workflows).
- Frontend test suite is not set up yet (only lint check is configured).

### What the next session should do first
Start Week 2 authentication: implement custom `User` model + `EmailVerificationToken`, then auth endpoints and tests (`register`, `verify-email`, `login`, `staff-login`, `refresh`, `logout`).

### Decisions I made (also add to docs/decisions/ if significant)
- Kept Week 1 implementation intentionally minimal and scaffold-focused to preserve velocity and avoid premature domain modeling.
- Added `apps.core` for platform/system endpoints (`health`, `integrations/status`) to avoid mixing infra endpoints into domain apps.
- Updated dependency pin to a published version (`django-encrypted-fields==1.1.*`) to make builds executable.

### Files I created or modified
- `backend/manage.py` — created
- `backend/config/__init__.py` — created
- `backend/config/asgi.py` — created
- `backend/config/wsgi.py` — created
- `backend/config/celery.py` — created
- `backend/config/urls.py` — created
- `backend/config/settings/__init__.py` — created
- `backend/config/settings/base.py` — created
- `backend/config/settings/development.py` — created
- `backend/config/settings/production.py` — created
- `backend/apps/__init__.py` — created
- `backend/apps/core/apps.py` — created
- `backend/apps/core/models.py` — created
- `backend/apps/core/views.py` — created
- `backend/apps/core/tests/test_views.py` — created
- `backend/apps/core/migrations/__init__.py` — created
- `backend/apps/accounts/apps.py` — created
- `backend/apps/accounts/models.py` — created
- `backend/apps/accounts/views.py` — created
- `backend/apps/accounts/services.py` — created
- `backend/apps/products/apps.py` — created
- `backend/apps/products/models.py` — created
- `backend/apps/products/views.py` — created
- `backend/apps/products/services.py` — created
- `backend/apps/products/management/commands/seed_dev.py` — created
- `backend/apps/orders/apps.py` — created
- `backend/apps/orders/models.py` — created
- `backend/apps/orders/views.py` — created
- `backend/apps/orders/services.py` — created
- `backend/apps/billing/apps.py` — created
- `backend/apps/billing/models.py` — created
- `backend/apps/billing/views.py` — created
- `backend/apps/billing/services.py` — created
- `backend/apps/qa/apps.py` — created
- `backend/apps/qa/models.py` — created
- `backend/apps/qa/views.py` — created
- `backend/apps/qa/services.py` — created
- `backend/apps/awx/apps.py` — created
- `backend/apps/awx/models.py` — created
- `backend/apps/awx/views.py` — created
- `backend/apps/awx/services.py` — created
- `backend/apps/notifications/apps.py` — created
- `backend/apps/notifications/models.py` — created
- `backend/apps/notifications/views.py` — created
- `backend/apps/notifications/services.py` — created
- `backend/apps/audit/apps.py` — created
- `backend/apps/audit/models.py` — created
- `backend/apps/audit/views.py` — created
- `backend/apps/audit/services.py` — created
- `backend/requirements/base.txt` — modified
- `frontend/Dockerfile` — created
- `frontend/.eslintrc.json` — created
- `frontend/package.json` — created
- `frontend/tsconfig.json` — created
- `frontend/next-env.d.ts` — created
- `frontend/next.config.js` — created
- `frontend/app/layout.tsx` — created
- `frontend/app/page.tsx` — created
- `.pre-commit-config.yaml` — created
- `.github/workflows/ci.yml` — created
- `docs/PROGRESS.md` — modified
- `docs/SESSION_LOG.md` — modified

### Anything broken or surprising
- `docker compose` prints a warning that the `version` key in compose files is obsolete; services still run correctly.
