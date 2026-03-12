# Cloud Instances Backend - Implementation Log

## Scope
- Source plan: `docs/cloud_instances_backend_implementation_plan.md`
- Execution model: strict phase-by-phase delivery with verification before moving forward.

## Phase Tracker
| Phase | Status | Notes |
| --- | --- | --- |
| Phase 0 - Discovery | Completed | Discovery report delivered; no code changes. |
| Phase 1 - Enums/Contracts | Completed | Constants/contracts implemented with TDD and verification. |
| Phase 2+ | Pending | Not started. |

## Phase 0 Summary
- Existing backend apps in active use: accounts, products, orders, billing, qa, awx, notifications, audit, support.
- Existing payment flow is one-time/extension oriented; subscription events are not yet implemented.
- Existing provisioning flow is order-item centric and AWX-driven.
- Recommendation: implement Cloud Instances as isolated app/module to protect existing Learning Labs/Virtual Labs paths.

## Phase 1 Implementation (Actual)
- Added `apps.cloud_instances` package scaffold and app config.
- Added shared constants/contracts module:
  - cloud instance product type
  - family enum
  - size enum
  - billing interval enum (including weekly for extensibility)
  - status enum
  - size resource specs map
- Added architecture note doc: `docs/cloud_instances_backend_architecture_note.md`.
- Registered `apps.cloud_instances` in `INSTALLED_APPS`.
- Kept scope strict: no Stripe/webhook/provisioning/models/endpoints added in this phase.

### Phase 1 Files Changed
- `backend/apps/cloud_instances/__init__.py`
- `backend/apps/cloud_instances/apps.py`
- `backend/apps/cloud_instances/constants.py`
- `backend/apps/cloud_instances/tests/test_constants.py`
- `backend/config/settings/base.py`
- `docs/cloud_instances_backend_architecture_note.md`
- `docs/plans/2026-03-12-cloud-instances-backend-implementation-log.md`

### Phase 1 Verification
- RED (expected): `docker compose exec backend pytest -q apps/cloud_instances/tests/test_constants.py`
  - failed with `ModuleNotFoundError: apps.cloud_instances.constants` before implementation.
- GREEN: `docker compose exec backend pytest -q apps/cloud_instances/tests/test_constants.py`
  - passed.
- Import/config check: `docker compose exec backend python manage.py check`
  - passed, no issues.
- Regression subset:
  - `docker compose exec backend pytest -q apps/products/tests/test_views.py apps/orders/tests/test_tasks.py`
  - passed.
- Full suite baseline note:
  - `docker compose exec backend pytest -q` currently fails in existing Stripe/AWX mode-dependent tests unrelated to this phase's constants-only changes.

### Phase 1 Checklist
- Files changed: listed above.
- Migrations added: none.
- Endpoints added/changed: none.
- Manual test steps:
  - run constants test
  - run `manage.py check`
  - run regression subset.
- Sample request/response: N/A (no API changes in this phase).
- Risks/assumptions:
  - baseline suite currently has pre-existing env/mode-sensitive failures, so full-green cannot be claimed from this run.
  - weekly interval included in enum to keep schema extensible and align with seeded pricing requirements.

## Verification Checklist Template (Per Phase)
- Files changed
- Migrations added
- Endpoints added/changed
- Manual test steps
- Sample request/response
- Risks/assumptions
