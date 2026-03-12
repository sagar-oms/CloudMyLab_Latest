# Cloud Instances Backend - Implementation Log

## Scope
- Source plan: `docs/cloud_instances_backend_implementation_plan.md`
- Execution model: strict phase-by-phase delivery with verification before moving forward.

## Phase Tracker
| Phase | Status | Notes |
| --- | --- | --- |
| Phase 0 - Discovery | Completed | Discovery report delivered; no code changes. |
| Phase 1 - Enums/Contracts | Completed | Constants/contracts implemented with TDD and verification. |
| Phase 2 - Database Schema | Completed | Minimal models/migration implemented and verified. |
| Phase 3 - Read-Only APIs | Completed | Customer JWT APIs added with ownership and filtering. |
| Phase 4 - Admin CRUD/Pricing | Completed | Admin catalog/plan CRUD and seed pricing command implemented. |
| Phase 5 - Stripe Subscription Foundation | Completed | Checkout + webhook skeleton with idempotency and status mapping implemented. |
| Phase 6 - Subscription Activation Logic | Completed | Billing period/expiry/decommission metadata activation flows implemented. |
| Phase 7 - Provisioning Orchestration Skeleton | Completed | Provisioning service boundary, deployment lifecycle, and idempotent trigger logic implemented. |
| Phase 8 - Instance Resource + Access APIs | Completed | Resource upsert on provisioning success plus access/metrics read APIs implemented. |
| Phase 9 - Power Action Endpoints | Completed | Owner/admin start-stop endpoints, transition validation, service boundary, and audit logging implemented. |
| Phase 10 - Renew/Cancel/Expiry Foundation | Completed | Subscription cancel/renew APIs and expiry warning markers added for dashboard workflows. |
| Phase 11 - Upgrade Size Foundation | Completed | Upgrade preview/apply APIs, validation guardrails, and persisted plan-change records implemented. |
| Phase 12 - Admin Instance Actions | Completed | Admin action APIs/service layer for instance operations, observability endpoints, and audited control flows implemented. |
| Phase 13 - Background Tasks / Scheduled Checks | Completed | Cloud recurring tasks for Stripe sync, expiry computation, decommission scheduling/execution, and monitoring placeholder ingestion implemented. |
| Phase 14 - Focused Test Matrix | Completed | Added explicit regression matrix tests for required cloud backend capabilities. |
| Phase 15 - Final Backend Review | Completed | Final review doc published with file/migration/endpoint/env/setup/gap/rollout inventory. |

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

## Phase 2 Implementation (Actual)
- Added minimal Cloud Instances models:
  - `CloudProductFamily`
  - `CloudInstancePlan`
  - `CustomerCloudSubscription`
  - `CloudInstanceResource`
  - `CloudDeploymentRecord`
- Reused existing cross-domain audit model (`apps.audit`) without schema change for this phase.
- Added admin registrations for Phase 2 models.
- Added initial migration `cloud_instances.0001_initial`.
- Added explicit `db_table` names (`cml_cloud_*`) to avoid collision with legacy `cloud_instances_*` tables already present in this environment.

### Phase 2 Files Changed
- `backend/apps/cloud_instances/models.py`
- `backend/apps/cloud_instances/admin.py`
- `backend/apps/cloud_instances/migrations/__init__.py`
- `backend/apps/cloud_instances/migrations/0001_initial.py`
- `backend/apps/cloud_instances/tests/test_models_phase2.py`
- `docs/plans/2026-03-12-cloud-instances-backend-implementation-log.md`

### Phase 2 Verification
- RED (expected): `docker compose exec backend pytest -q apps/cloud_instances/tests/test_models_phase2.py`
  - failed with `ModuleNotFoundError` before model implementation.
- GREEN:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests/test_models_phase2.py`
  - `docker compose exec backend pytest -q apps/cloud_instances/tests/test_constants.py apps/cloud_instances/tests/test_models_phase2.py`
  - both passed.
- Migration:
  - `docker compose exec backend python manage.py makemigrations cloud_instances`
  - `docker compose exec backend python manage.py migrate cloud_instances`
  - applied successfully after table-name collision mitigation.
- Django health:
  - `docker compose exec backend python manage.py check`
  - passed.
- ORM shell smoke:
  - created/read family, plan, subscription, resource, deployment records successfully.
  - example IDs captured:
    - family: `3789ef1b-6d75-4b59-9179-211f9cabc04d`
    - plan: `6cf05c94-c63c-4374-9307-be5fe3a12e4a`
    - subscription: `dff998ba-8ca5-449a-9147-af6b5908c813`
    - resource: `2479370f-0fa9-485c-bce7-4ed66a7f077b`
    - deployment: `da8b736e-c6ae-4edf-8414-839a8c49276b`

### Phase 2 Checklist
- Files changed: listed above.
- Migrations added:
  - `backend/apps/cloud_instances/migrations/0001_initial.py`
- Endpoints added/changed: none (Phase 2 has no API scope).
- Manual test steps:
  - run cloud instances model tests
  - run `manage.py check`
  - run shell smoke create/read script.
- Sample request/response: N/A (no API changes in this phase).
- Risks/assumptions:
  - environment contains legacy cloud_instances tables not tracked in current code; explicit `cml_cloud_*` table naming avoids unsafe modification of those tables.
  - `manage.py migrate` reports an existing unrelated warning about pending `orders` model migration drift in this environment.

## Housekeeping - Orders Migration Drift
- Created dedicated branch `housekeeping/orders-migration-drift`.
- Generated and committed `apps/orders/migrations/0002_alter_order_state_alter_orderitem_state.py`.
- Cherry-picked housekeeping commit back into feature branch to keep baseline migration state clean while preserving Cloud Instances phase flow.

## Phase 3 Implementation (Actual)
- Added read-only customer APIs for Cloud Instances:
  - `GET /api/v1/cloud-instances/families`
  - `GET /api/v1/cloud-instances/plans`
  - `GET /api/v1/cloud-instances/subscriptions`
  - `GET /api/v1/cloud-instances/resources`
  - `GET /api/v1/cloud-instances/resources/{resource_id}`
- Added serializers and view contracts for stable frontend response shapes.
- Added customer ownership isolation and active-state filtering where appropriate.
- Added Cloud Instances URL registration in root API router.

### Phase 3 Files Changed
- `backend/apps/cloud_instances/serializers.py`
- `backend/apps/cloud_instances/views.py`
- `backend/apps/cloud_instances/urls.py`
- `backend/apps/cloud_instances/tests/test_views_phase3.py`
- `backend/config/urls.py`
- `docs/plans/2026-03-12-cloud-instances-backend-implementation-log.md`

### Phase 3 Verification
- RED (expected): `docker compose exec backend pytest -q apps/cloud_instances/tests/test_views_phase3.py`
  - failed with 404s before route/view implementation.
- GREEN:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests/test_views_phase3.py`
  - passed (6 tests).
- Combined cloud-instances suite:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests/test_constants.py apps/cloud_instances/tests/test_models_phase2.py apps/cloud_instances/tests/test_views_phase3.py`
  - passed (15 tests).
- Django health:
  - `docker compose exec backend python manage.py check`
  - passed.
- Regression subset:
  - `docker compose exec backend pytest -q apps/products/tests/test_views.py apps/orders/tests/test_tasks.py`
  - passed.
  - note: initial attempt failed due parallel test-db lock; rerun serially passed.

### Phase 3 Checklist
- Files changed: listed above.
- Migrations added: none for Phase 3.
- Endpoints added/changed:
  - `GET /api/v1/cloud-instances/families`
  - `GET /api/v1/cloud-instances/plans`
  - `GET /api/v1/cloud-instances/subscriptions`
  - `GET /api/v1/cloud-instances/resources`
  - `GET /api/v1/cloud-instances/resources/{resource_id}`
- Manual test steps:
  - run phase3 API tests
  - run combined cloud_instances tests
  - run `manage.py check`
  - run regression subset.
- Sample request/response:
  - request: `GET /api/v1/cloud-instances/plans?family=eve_ng_professional&billing_interval=monthly&active=true`
  - response excerpt:
    - `[{\"display_name\": \"EVE-NG Pro Medium Monthly\", \"family_code\": \"eve_ng_professional\", \"billing_interval\": \"monthly\", ...}]`
- Risks/assumptions:
  - active subscription filter currently excludes only `expired` and `decommissioned`; can be tightened later if product rules require excluding `error`.

## Phase 4 Implementation (Actual)
- Added admin API endpoints for Cloud Instance catalog management:
  - families list/create/update
  - plans list/create/update
- Added admin serializers for writable family/plan payloads.
- Added pricing seed command: `seed_cloud_instance_plans`.
- Added known pricing seed data for:
  - EVE-NG Professional (weekly/monthly/yearly, all sizes)
  - GNS3 (monthly, all sizes)
- Updated plan schema so `stripe_price_id` is nullable (`null=True`) as required.

### Phase 4 Files Changed
- `backend/apps/cloud_instances/serializers.py`
- `backend/apps/cloud_instances/views.py`
- `backend/apps/cloud_instances/urls.py`
- `backend/apps/cloud_instances/management/__init__.py`
- `backend/apps/cloud_instances/management/commands/__init__.py`
- `backend/apps/cloud_instances/management/commands/seed_cloud_instance_plans.py`
- `backend/apps/cloud_instances/models.py`
- `backend/apps/cloud_instances/migrations/0002_alter_cloudinstanceplan_stripe_price_id.py`
- `backend/apps/cloud_instances/tests/test_admin_phase4.py`
- `docs/plans/2026-03-12-cloud-instances-backend-implementation-log.md`

### Phase 4 Verification
- RED (expected): `docker compose exec backend pytest -q apps/cloud_instances/tests/test_admin_phase4.py`
  - failed with 404s and missing command before implementation.
- GREEN:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests/test_admin_phase4.py`
  - passed (4 tests).
- Migration + checks:
  - `docker compose exec backend python manage.py migrate cloud_instances`
  - applied `0002_alter_cloudinstanceplan_stripe_price_id` successfully.
  - `docker compose exec backend python manage.py check` passed.
- Combined cloud-instances suite:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests/test_constants.py apps/cloud_instances/tests/test_models_phase2.py apps/cloud_instances/tests/test_views_phase3.py apps/cloud_instances/tests/test_admin_phase4.py`
  - passed.
- Regression subset:
  - `docker compose exec backend pytest -q apps/products/tests/test_views.py apps/orders/tests/test_tasks.py`
  - passed.

### Phase 4 Checklist
- Files changed: listed above.
- Migrations added:
  - `backend/apps/cloud_instances/migrations/0002_alter_cloudinstanceplan_stripe_price_id.py`
- Endpoints added/changed:
  - `GET /api/v1/admin/cloud-instances/families`
  - `POST /api/v1/admin/cloud-instances/families`
  - `PATCH /api/v1/admin/cloud-instances/families/{family_id}`
  - `GET /api/v1/admin/cloud-instances/plans`
  - `POST /api/v1/admin/cloud-instances/plans`
  - `PATCH /api/v1/admin/cloud-instances/plans/{plan_id}`
- Manual test steps:
  - run Phase 4 admin tests
  - run seed command twice and confirm no duplicates:
    - `docker compose exec backend python manage.py seed_cloud_instance_plans`
  - verify customer plans endpoint reflects deactivation:
    - deactivate plan via admin endpoint and call `GET /api/v1/cloud-instances/plans` as customer.
- Sample request/response:
  - request: `PATCH /api/v1/admin/cloud-instances/plans/{plan_id}` with `{\"is_active\": false}`
  - response excerpt: `{\"id\": \"...\", \"is_active\": false, ...}`
- Risks/assumptions:
  - seed command intentionally does not create unspecified pricing combinations (e.g., quarterly currently unseeded by design).
  - admin CRUD currently implemented via API (plus Django admin registration exists from Phase 2); no custom Django-admin UI extensions were added.

## Phase 5 Implementation (Actual)
- Added Stripe subscription foundation endpoints for Cloud Instances:
  - customer checkout session creation
  - Stripe webhook ingest endpoint
- Added subscription checkout request serializer and dedicated Stripe service wrapper.
- Added webhook idempotency persistence model `CloudStripeWebhookLog`.
- Implemented minimal webhook handlers for:
  - `checkout.session.completed`
  - `invoice.paid`
  - `invoice.payment_failed`
  - `customer.subscription.updated`
  - `customer.subscription.deleted` / `customer.subscription.canceled`
- Kept scope strict:
  - no provisioning orchestration trigger
  - no changes to existing one-time payment flows
  - event handling gated by `payment_scope=cloud_instance` where metadata is used.

### Phase 5 Files Changed
- `backend/apps/cloud_instances/models.py`
- `backend/apps/cloud_instances/admin.py`
- `backend/apps/cloud_instances/serializers.py`
- `backend/apps/cloud_instances/views.py`
- `backend/apps/cloud_instances/urls.py`
- `backend/apps/cloud_instances/stripe_service.py`
- `backend/apps/cloud_instances/migrations/0003_cloudstripewebhooklog.py`
- `backend/apps/cloud_instances/tests/test_checkout_webhook_phase5.py`
- `docs/plans/2026-03-12-cloud-instances-backend-implementation-log.md`

### Phase 5 Verification
- RED (expected): `docker compose exec backend pytest -q apps/cloud_instances/tests/test_checkout_webhook_phase5.py`
  - initially failed with 404/missing foundation behavior before endpoint/model implementation.
- GREEN:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests/test_checkout_webhook_phase5.py`
  - passed (5 tests).
- Migration + checks:
  - `docker compose exec backend python manage.py migrate cloud_instances`
  - reported no pending migrations after `0003_cloudstripewebhooklog` was generated/applied in this environment.
  - `docker compose exec backend python manage.py check`
  - passed.
- Lint:
  - `docker compose exec backend ruff check apps/cloud_instances`
  - passed.
- Combined cloud-instances suite:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests`
  - passed.
- Regression subset:
  - `docker compose exec backend pytest -q apps/products/tests/test_views.py apps/orders/tests/test_tasks.py`
  - passed.

### Phase 5 Checklist
- Files changed: listed above.
- Migrations added:
  - `backend/apps/cloud_instances/migrations/0003_cloudstripewebhooklog.py`
- Endpoints added/changed:
  - `POST /api/v1/cloud-instances/checkout/session`
  - `POST /api/v1/cloud-instances/webhooks/stripe`
- Manual test steps:
  - create checkout session using customer JWT and active plan id.
  - verify subscription record is created with `payment_pending` and `stripe_checkout_session_id`.
  - POST Stripe webhook payloads for each supported event type.
  - resend same webhook event id and verify duplicate response plus single webhook-log record.
- Sample request/response:
  - request: `POST /api/v1/cloud-instances/checkout/session`
    - body: `{"plan_id":"<uuid>","success_url":"https://example.com/cloud/success","cancel_url":"https://example.com/cloud/cancel"}`
  - response excerpt: `{"subscription_id":"<uuid>","checkout_url":"https://...","stripe_session_id":"cs_..."}`
- Risks/assumptions:
  - webhook endpoint intentionally returns `200` for unknown/invalid payloads to avoid noisy retry storms; detailed failure telemetry can be added later.
  - `invoice.paid` currently transitions to `payment_confirmed`; full activation/expiry lifecycle will be formalized in Phase 6.
  - timestamp parsing currently expects Stripe epoch-second fields.

## Phase 6 Implementation (Actual)
- Implemented subscription activation/lifecycle field updates on Stripe webhook flows.
- Added activation-focused webhook behavior:
  - `invoice.paid` now persists billing period start/end (from invoice fields or line period data) and computes `expires_at`.
  - `customer.subscription.updated` now updates `expires_at`, `cancel_at_period_end`, and schedules/clears `decommission_scheduled_at`.
  - `customer.subscription.deleted` now sets `expired` state and captures `canceled_at`, `expires_at`, and `decommission_scheduled_at`.
- Preserved Phase 6 guardrails:
  - no provisioning trigger added
  - no changes to existing one-time payment paths.

### Phase 6 Files Changed
- `backend/apps/cloud_instances/views.py`
- `backend/apps/cloud_instances/tests/test_activation_phase6.py`
- `docs/plans/2026-03-12-cloud-instances-backend-implementation-log.md`

### Phase 6 Verification
- RED (expected): `docker compose exec backend pytest -q apps/cloud_instances/tests/test_activation_phase6.py`
  - failed before implementation on missing period/expiry/decommission updates.
- GREEN:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests/test_activation_phase6.py`
  - passed (4 tests).
- Lint:
  - `docker compose exec backend ruff check apps/cloud_instances`
  - passed.
- Django health:
  - `docker compose exec backend python manage.py check`
  - passed.
- Combined cloud-instances suite:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests`
  - passed.
- Regression subset:
  - `docker compose exec backend pytest -q apps/products/tests/test_views.py apps/orders/tests/test_tasks.py`
  - passed.

### Phase 6 Checklist
- Files changed: listed above.
- Migrations added: none.
- Endpoints added/changed: none (logic update to existing webhook endpoint).
- Manual test steps:
  - create a cloud subscription with `payment_pending` and `stripe_subscription_id`.
  - POST `invoice.paid` webhook containing line-item period timestamps and confirm:
    - status => `payment_confirmed`
    - `billing_period_start` and `billing_period_end` saved
    - `expires_at` equals period end.
  - POST `customer.subscription.updated` with `cancel_at_period_end=true` and verify `decommission_scheduled_at` equals period end.
  - POST `customer.subscription.updated` with `cancel_at_period_end=false` and verify decommission schedule is cleared.
  - POST `customer.subscription.deleted` and verify expired/decommission metadata set.
- Sample request/response:
  - request: `POST /api/v1/cloud-instances/webhooks/stripe`
    - payload excerpt: `{"type":"invoice.paid","data":{"object":{"subscription":"sub_x","lines":{"data":[{"period":{"start":1700000000,"end":1702592000}}]}}}}`
  - response excerpt: `{"received": true}`
- Risks/assumptions:
  - status remains `payment_confirmed` after successful billing; transition to `provisioning`/`ready` will be handled in Phase 7+.
  - decommission schedule currently uses period end or cancellation timestamp as placeholder; actual job orchestration is deferred.
  - webhook idempotency is event-id based, so distinct event ids with equivalent payloads still execute as separate lifecycle signals.

## Phase 7 Implementation (Actual)
- Added provisioning orchestration service skeleton with explicit integration boundary for AWX/Ansible + OpenStack:
  - `CloudProvisioningAdapter` (mock/stub provider boundary)
  - `CloudProvisioningService` (idempotent orchestration + lifecycle persistence)
- Implemented deployment record orchestration behavior:
  - creates `CloudDeploymentRecord` in `RUNNING` state
  - persists request/response payload placeholders and external request id
  - finalizes deployment as `SUCCESS` or `FAILURE`
- Implemented subscription status transitions around provisioning:
  - `payment_confirmed -> provisioning -> ready` on successful adapter result
  - `payment_confirmed -> provisioning -> error` on failed adapter result
- Added idempotent trigger logic:
  - reusing existing deployment by same idempotency key
  - avoiding duplicate provisioning when subscription already `ready`
  - returning in-flight deployment while already provisioning.

### Phase 7 Files Changed
- `backend/apps/cloud_instances/provisioning_service.py`
- `backend/apps/cloud_instances/tests/test_provisioning_phase7.py`
- `docs/plans/2026-03-12-cloud-instances-backend-implementation-log.md`

### Phase 7 Verification
- RED (expected): `docker compose exec backend pytest -q apps/cloud_instances/tests/test_provisioning_phase7.py`
  - failed before implementation with missing `provisioning_service` module.
- GREEN:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests/test_provisioning_phase7.py`
  - passed (4 tests).
- Lint:
  - `docker compose exec backend ruff check apps/cloud_instances`
  - passed.
- Django health:
  - `docker compose exec backend python manage.py check`
  - passed.
- Combined cloud-instances suite:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests`
  - passed.
- Regression subset:
  - `docker compose exec backend pytest -q apps/products/tests/test_views.py apps/orders/tests/test_tasks.py`
  - passed.

### Phase 7 Checklist
- Files changed: listed above.
- Migrations added: none.
- Endpoints added/changed: none (service-layer skeleton only in this phase).
- Manual test steps:
  - create a `CustomerCloudSubscription` in `payment_confirmed`.
  - call `CloudProvisioningService.trigger_provisioning(subscription=..., idempotency_key=...)`.
  - verify one deployment record is created and transitions to `SUCCESS`/`FAILURE`.
  - call trigger again with same idempotency key and verify same deployment is returned.
  - call trigger when subscription is already `ready` and verify duplicate provisioning is skipped.
- Sample request/response:
  - service call:
    - `CloudProvisioningService().trigger_provisioning(subscription=sub, idempotency_key="evt_123")`
  - result excerpt:
    - deployment: `{"status":"SUCCESS","provider":"openstack","external_request_id":"cloud-provision-..."}`
    - subscription status: `ready`
- Risks/assumptions:
  - adapter currently returns mock payloads; AWX launch details and callback wiring are intentionally deferred.
  - orchestration currently service-invoked (not auto-triggered from webhook in this phase) to keep rollout safe and explicit.
  - provisioning retries/backoff policy is deferred to later phases.

## Phase 8 Implementation (Actual)
- Added resource persistence on provisioning success in service layer:
  - `CloudProvisioningService` now upserts `CloudInstanceResource` using adapter-returned resource payload.
  - persisted fields include instance identity, sizing, access mode/details, Inuvika username, credential reference placeholder, power state, and provision timestamp.
- Added customer read APIs for access and metrics placeholder:
  - `GET /api/v1/cloud-instances/resources/{resource_id}/access`
  - `GET /api/v1/cloud-instances/resources/{resource_id}/metrics`
- Added response serializers for stable frontend contracts:
  - access details serializer excludes secret reference value and returns `has_credentials` flag.
  - metrics endpoint currently returns explicit placeholder/null values with `source=placeholder`.

### Phase 8 Files Changed
- `backend/apps/cloud_instances/provisioning_service.py`
- `backend/apps/cloud_instances/serializers.py`
- `backend/apps/cloud_instances/views.py`
- `backend/apps/cloud_instances/urls.py`
- `backend/apps/cloud_instances/tests/test_resources_phase8.py`
- `docs/plans/2026-03-12-cloud-instances-backend-implementation-log.md`

### Phase 8 Verification
- RED (expected): `docker compose exec backend pytest -q apps/cloud_instances/tests/test_resources_phase8.py`
  - failed before implementation:
    - no resource persisted by provisioning service
    - new access/metrics endpoints returned 404.
- GREEN:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests/test_resources_phase8.py`
  - passed (3 tests).
- Lint:
  - `docker compose exec backend ruff check apps/cloud_instances`
  - passed.
- Django health:
  - `docker compose exec backend python manage.py check`
  - passed.
- Combined cloud-instances suite:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests`
  - passed.
- Regression subset:
  - `docker compose exec backend pytest -q apps/products/tests/test_views.py apps/orders/tests/test_tasks.py`
  - passed.

### Phase 8 Checklist
- Files changed: listed above.
- Migrations added: none.
- Endpoints added/changed:
  - `GET /api/v1/cloud-instances/resources/{resource_id}/access`
  - `GET /api/v1/cloud-instances/resources/{resource_id}/metrics`
- Manual test steps:
  - run successful provisioning via service with adapter returning a `resource` payload.
  - verify `CloudInstanceResource` exists/updated for the subscription.
  - call access endpoint as owner and verify fields plus `has_credentials=true/false`.
  - call access endpoint as non-owner and verify 404.
  - call metrics endpoint and verify stable placeholder payload shape.
- Sample request/response:
  - request: `GET /api/v1/cloud-instances/resources/{resource_id}/access`
  - response excerpt:
    - `{"resource_id":"...","instance_name":"cml-phase8-vm","access_mode":"web_rdp","has_credentials":true,...}`
  - request: `GET /api/v1/cloud-instances/resources/{resource_id}/metrics`
  - response excerpt:
    - `{"resource_id":"...","source":"placeholder","cpu_usage_percent":null,...}`
- Risks/assumptions:
  - metrics endpoint is intentionally placeholder-only in this phase; provider telemetry integration is deferred.
  - `credential_reference` remains persisted server-side but is intentionally not returned via API payload.
  - provisioning resource payload validation is minimal and assumes trusted adapter boundary.

## Phase 9 Implementation (Actual)
- Added power action service boundary with mocked provider adapter:
  - `CloudInstancePowerAdapter` for provider-side start/stop abstraction.
  - `CloudInstancePowerService` for state-transition validation, provider call orchestration, and audit writes.
- Added customer/admin API endpoints:
  - `POST /api/v1/cloud-instances/resources/{resource_id}/power/start`
  - `POST /api/v1/cloud-instances/resources/{resource_id}/power/stop`
- Implemented role/ownership guardrails:
  - customers can act only on their own resources
  - admins can act on any resource
  - unsupported roles receive `403`.
- Implemented power transition validation and safe updates:
  - start allowed from stopped/off-like states
  - stop allowed from running/on-like states
  - invalid transition returns `400` and does not change state.
- Added audit log integration for actions:
  - `cloud_instance_power_started`
  - `cloud_instance_power_stopped`
  - `cloud_instance_power_action_failed` (on adapter failure path).

### Phase 9 Files Changed
- `backend/apps/cloud_instances/power_service.py`
- `backend/apps/cloud_instances/serializers.py`
- `backend/apps/cloud_instances/views.py`
- `backend/apps/cloud_instances/urls.py`
- `backend/apps/cloud_instances/tests/test_power_actions_phase9.py`
- `docs/plans/2026-03-12-cloud-instances-backend-implementation-log.md`

### Phase 9 Verification
- RED (expected): `docker compose exec backend pytest -q apps/cloud_instances/tests/test_power_actions_phase9.py`
  - failed before implementation with 404 on missing power routes.
- GREEN:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests/test_power_actions_phase9.py`
  - passed (4 tests).
- Lint:
  - `docker compose exec backend ruff check apps/cloud_instances`
  - passed.
- Django health:
  - `docker compose exec backend python manage.py check`
  - passed.
- Combined cloud-instances suite:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests`
  - passed.
- Regression subset:
  - `docker compose exec backend pytest -q apps/products/tests/test_views.py apps/orders/tests/test_tasks.py`
  - passed.

### Phase 9 Checklist
- Files changed: listed above.
- Migrations added: none.
- Endpoints added/changed:
  - `POST /api/v1/cloud-instances/resources/{resource_id}/power/start`
  - `POST /api/v1/cloud-instances/resources/{resource_id}/power/stop`
- Manual test steps:
  - create one ready resource with `power_state=stopped` for a customer.
  - call `.../power/start` as owner and confirm `power_state=running`.
  - call `.../power/stop` on stopped instance and confirm `400` validation response.
  - call power endpoint as non-owner customer and confirm `404`.
  - call power endpoint as admin on another customer resource and confirm success.
  - verify corresponding `AuditLog` rows are written with expected event types/metadata.
- Sample request/response:
  - request: `POST /api/v1/cloud-instances/resources/{resource_id}/power/start`
  - response excerpt:
    - `{"resource_id":"...","subscription_id":"...","action":"start","power_state":"running"}`
- Risks/assumptions:
  - provider integration is mocked in this phase; live OpenStack state reconciliation is deferred.
  - transition map currently normalizes a small set of running/stopped aliases; can be expanded as provider semantics evolve.
  - failed action path audits error metadata but does not currently schedule retries.

## Phase 10 Implementation (Actual)
- Added subscription management customer endpoints:
  - `POST /api/v1/cloud-instances/subscriptions/{subscription_id}/cancel`
  - `POST /api/v1/cloud-instances/subscriptions/{subscription_id}/renew`
- Implemented cancel-at-period-end foundation:
  - cancel endpoint sets `cancel_at_period_end=true`
  - schedules `decommission_scheduled_at` from `expires_at` / `billing_period_end`
  - persists cancellation request timestamp in metadata.
- Implemented renew/reactivate foundation:
  - active subscription renew clears cancel/decommission schedule
  - expired/decommissioned renew returns `202` placeholder response and records `reactivation_requested` metadata.
- Extended subscription API response with dashboard-friendly lifecycle markers:
  - `is_expiring_soon`
  - `is_expired`
  - `display_status`
  - `days_until_expiry`
  - `decommission_scheduled_at`
- Added expiring-soon logic for subscriptions expiring within 7 days.

### Phase 10 Files Changed
- `backend/apps/cloud_instances/serializers.py`
- `backend/apps/cloud_instances/views.py`
- `backend/apps/cloud_instances/urls.py`
- `backend/apps/cloud_instances/tests/test_subscription_management_phase10.py`
- `docs/plans/2026-03-12-cloud-instances-backend-implementation-log.md`

### Phase 10 Verification
- RED (expected): `docker compose exec backend pytest -q apps/cloud_instances/tests/test_subscription_management_phase10.py`
  - failed before implementation on:
    - missing cancel/renew routes
    - missing expiry marker fields in subscription API response.
- GREEN:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests/test_subscription_management_phase10.py`
  - passed (5 tests).
- Lint:
  - `docker compose exec backend ruff check apps/cloud_instances`
  - passed.
- Django health:
  - `docker compose exec backend python manage.py check`
  - passed.
- Combined cloud-instances suite:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests`
  - passed.
- Regression subset:
  - `docker compose exec backend pytest -q apps/products/tests/test_views.py apps/orders/tests/test_tasks.py`
  - passed.

### Phase 10 Checklist
- Files changed: listed above.
- Migrations added: none.
- Endpoints added/changed:
  - `POST /api/v1/cloud-instances/subscriptions/{subscription_id}/cancel`
  - `POST /api/v1/cloud-instances/subscriptions/{subscription_id}/renew`
  - `GET /api/v1/cloud-instances/subscriptions` response shape extended with expiry markers.
- Manual test steps:
  - create subscription expiring in <=7 days and call list subscriptions; verify `is_expiring_soon=true`.
  - cancel a non-expired subscription; verify `cancel_at_period_end=true` and decommission schedule is visible.
  - renew a canceled, non-expired subscription; verify cancel/schedule fields are cleared.
  - renew an expired subscription; verify `202` placeholder response and metadata indicates reactivation requested.
  - verify ownership controls by attempting cancel on another customer's subscription (expect 404).
- Sample request/response:
  - request: `POST /api/v1/cloud-instances/subscriptions/{subscription_id}/cancel`
  - response excerpt:
    - `{"id":"...","cancel_at_period_end":true,"decommission_scheduled_at":"...","display_status":"expiring_soon",...}`
  - request: `POST /api/v1/cloud-instances/subscriptions/{subscription_id}/renew` (expired)
  - response excerpt:
    - `{"subscription_id":"...","reactivation_requested":true}`
- Risks/assumptions:
  - renew for expired subscriptions is intentionally placeholder-only in this phase (no Stripe mutation yet).
  - expiring-soon marker is computed at read time; no background materialization yet.
  - `display_status` is derived for dashboard convenience and may differ from stored `status`.

## Phase 11 Implementation (Actual)
- Added upgrade foundation model and migration:
  - `CloudSubscriptionPlanChange` records previous plan, new plan, proration charge, effective date, and metadata.
  - migration: `cloud_instances.0004_cloudsubscriptionplanchange`.
- Added upgrade service layer:
  - `CloudUpgradeService.preview_upgrade(...)` validates upgrade rules and computes proration quote.
  - `CloudUpgradeService.apply_upgrade(...)` applies upgrade and persists `CloudSubscriptionPlanChange`.
- Added customer endpoints:
  - `POST /api/v1/cloud-instances/subscriptions/{subscription_id}/upgrade/preview`
  - `POST /api/v1/cloud-instances/subscriptions/{subscription_id}/upgrade`
- Implemented validation guardrails:
  - same family only
  - same billing interval only
  - only higher-size upgrades allowed (small->medium/large, medium->large)
  - state-gated by upgradable subscription statuses.
- Persisted upgrade evidence:
  - subscription plan changes safely
  - change record stores proration, effective timestamp, and Stripe sync placeholder metadata.

### Phase 11 Files Changed
- `backend/apps/cloud_instances/models.py`
- `backend/apps/cloud_instances/admin.py`
- `backend/apps/cloud_instances/migrations/0004_cloudsubscriptionplanchange.py`
- `backend/apps/cloud_instances/upgrade_service.py`
- `backend/apps/cloud_instances/serializers.py`
- `backend/apps/cloud_instances/views.py`
- `backend/apps/cloud_instances/urls.py`
- `backend/apps/cloud_instances/tests/test_upgrade_phase11.py`
- `docs/plans/2026-03-12-cloud-instances-backend-implementation-log.md`

### Phase 11 Verification
- RED (expected): `docker compose exec backend pytest -q apps/cloud_instances/tests/test_upgrade_phase11.py`
  - failed before implementation with missing `CloudSubscriptionPlanChange` model/import.
- GREEN:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests/test_upgrade_phase11.py`
  - passed (5 tests).
- Migration:
  - `docker compose exec backend python manage.py makemigrations cloud_instances`
  - generated `0004_cloudsubscriptionplanchange`.
  - `docker compose exec backend python manage.py migrate cloud_instances`
  - applied successfully.
- Lint:
  - `docker compose exec backend ruff check apps/cloud_instances`
  - passed.
- Django health:
  - `docker compose exec backend python manage.py check`
  - passed.
- Combined cloud-instances suite:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests`
  - passed.
- Regression subset:
  - `docker compose exec backend pytest -q apps/products/tests/test_views.py apps/orders/tests/test_tasks.py`
  - passed.

### Phase 11 Checklist
- Files changed: listed above.
- Migrations added:
  - `backend/apps/cloud_instances/migrations/0004_cloudsubscriptionplanchange.py`
- Endpoints added/changed:
  - `POST /api/v1/cloud-instances/subscriptions/{subscription_id}/upgrade/preview`
  - `POST /api/v1/cloud-instances/subscriptions/{subscription_id}/upgrade`
- Manual test steps:
  - create customer subscription on `small` plan, preview upgrade to `medium`, verify proration quote returned.
  - confirm upgrade to `large`, verify subscription plan updates and change record exists.
  - try downgrade (`medium -> small`) and cross-family target; expect `400`.
  - try upgrading another customer's subscription; expect `404`.
- Sample request/response:
  - request: `POST /api/v1/cloud-instances/subscriptions/{subscription_id}/upgrade/preview` with `{"target_plan_id":"<uuid>"}`
  - response excerpt:
    - `{"subscription_id":"...","current_plan_id":"...","target_plan_id":"...","proration_charge_usd":"40.00","upgrade_allowed":true,...}`
  - request: `POST /api/v1/cloud-instances/subscriptions/{subscription_id}/upgrade` with `{"target_plan_id":"<uuid>"}`
  - response excerpt:
    - `{"change_id":"...","subscription_id":"...","previous_plan_id":"...","new_plan_id":"...","proration_charge_usd":"60.00"}`
- Risks/assumptions:
  - proration is currently computed via deterministic placeholder formula (50% of price delta) until live Stripe proration quote wiring is added.
  - upgrade apply does not yet execute Stripe subscription item mutation; metadata flags this as pending sync.
  - downgrade flows remain intentionally unsupported in this phase.

## Phase 12 Implementation (Actual)
- Added admin action service layer:
  - `CloudAdminActionsService` for admin-side instance/subscription operations.
  - all actions execute through service methods, not direct provider logic in views.
- Implemented admin action endpoints:
  - list instances
  - force stop
  - extend subscription
  - change size
  - reinstall request (confirmation required)
  - delete instance (confirmation required)
  - inspect deployment logs
  - inspect audit logs
  - inspect instance logs placeholder
- Added confirmation-friendly shape for destructive actions:
  - reinstall and delete endpoints require `confirm=true`.
  - responses include `confirmation_required` when confirmation is missing.
- Added audit coverage for every admin action via `write_audit(...)`:
  - `cloud_instance_admin_force_stop`
  - `cloud_instance_admin_extend_subscription`
  - `cloud_instance_admin_change_size`
  - `cloud_instance_admin_reinstall_requested`
  - `cloud_instance_admin_delete`
- Integrated with existing phase services:
  - change-size action uses `CloudUpgradeService`.
  - reinstall action creates `CloudDeploymentRecord` placeholder and sets subscription to provisioning.

### Phase 12 Files Changed
- `backend/apps/cloud_instances/admin_actions_service.py`
- `backend/apps/cloud_instances/serializers.py`
- `backend/apps/cloud_instances/views.py`
- `backend/apps/cloud_instances/urls.py`
- `backend/apps/cloud_instances/tests/test_admin_actions_phase12.py`
- `docs/plans/2026-03-12-cloud-instances-backend-implementation-log.md`

### Phase 12 Verification
- RED (expected): `docker compose exec backend pytest -q apps/cloud_instances/tests/test_admin_actions_phase12.py`
  - initially failed with missing admin routes/actions (404).
- GREEN:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests/test_admin_actions_phase12.py`
  - passed (8 tests).
- Lint:
  - `docker compose exec backend ruff check apps/cloud_instances`
  - passed.
- Django health:
  - `docker compose exec backend python manage.py check`
  - passed.
- Combined cloud-instances suite:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests`
  - passed.
- Regression subset:
  - `docker compose exec backend pytest -q apps/products/tests/test_views.py apps/orders/tests/test_tasks.py`
  - passed.

### Phase 12 Checklist
- Files changed: listed above.
- Migrations added: none.
- Endpoints added/changed:
  - `GET /api/v1/admin/cloud-instances/instances`
  - `POST /api/v1/admin/cloud-instances/resources/{resource_id}/force-stop`
  - `POST /api/v1/admin/cloud-instances/subscriptions/{subscription_id}/extend`
  - `POST /api/v1/admin/cloud-instances/subscriptions/{subscription_id}/change-size`
  - `POST /api/v1/admin/cloud-instances/resources/{resource_id}/reinstall`
  - `POST /api/v1/admin/cloud-instances/resources/{resource_id}/delete`
  - `GET /api/v1/admin/cloud-instances/subscriptions/{subscription_id}/deployments`
  - `GET /api/v1/admin/cloud-instances/subscriptions/{subscription_id}/audit`
  - `GET /api/v1/admin/cloud-instances/resources/{resource_id}/logs`
- Manual test steps:
  - call instance list as admin and verify customer/subscription/resource summary rows.
  - call force-stop and verify `power_state=stopped` plus audit row.
  - call extend subscription and verify expiry dates updated plus audit row.
  - call change-size and verify subscription plan update, plan-change record, and audit row.
  - call reinstall/delete without confirm and verify `400` + `confirmation_required`.
  - call reinstall/delete with confirm and verify accepted response plus side effects + audit rows.
  - inspect deployment/audit/logs endpoints and verify structured data is returned.
  - call admin endpoint as customer and verify `403`.
- Sample request/response:
  - request: `POST /api/v1/admin/cloud-instances/resources/{resource_id}/reinstall` with `{"confirm":true,"reason":"reset"}`
  - response excerpt:
    - `{"accepted":true,"deployment_id":"...","subscription_id":"...","resource_id":"..."}`
  - request: `POST /api/v1/admin/cloud-instances/resources/{resource_id}/delete` with `{"confirm":true,"reason":"abuse"}`
  - response excerpt:
    - `{"accepted":true,"resource_id":"...","status":"decommissioned","power_state":"deleted"}`
- Risks/assumptions:
  - provider calls for force-stop/reinstall/delete are still placeholder-mode in this phase.
  - audit observability endpoint currently filters by `metadata.subscription_id`; legacy/non-cloud actions without this metadata are intentionally excluded.
  - instance logs endpoint is placeholder-only until provider/log shipping integration is added.

## Phase 13 Implementation (Actual)
- Added Cloud Instances recurring task module:
  - `sync_cloud_stripe_subscription_statuses`
  - `compute_cloud_expiry_statuses`
  - `schedule_decommission_for_expired_cloud_instances`
  - `execute_due_cloud_decommission_placeholders`
  - `ingest_cloud_monitoring_snapshots_placeholder`
- Added Celery beat schedule entries for the above jobs in `config/celery.py`.
- Implemented idempotent behavior:
  - decommission scheduling only when not already scheduled
  - decommission execution only for `expired` subscriptions that are due
  - reruns do not duplicate decommission scheduling/execution side effects.
- Added audit logging for task observability:
  - stripe sync checks
  - expiry status computation
  - decommission scheduling/execution
  - monitoring snapshot placeholder ingestion.

### Phase 13 Files Changed
- `backend/apps/cloud_instances/tasks.py`
- `backend/apps/cloud_instances/tests/test_tasks_phase13.py`
- `backend/config/celery.py`
- `docs/plans/2026-03-12-cloud-instances-backend-implementation-log.md`

### Phase 13 Verification
- RED (expected): `docker compose exec backend pytest -q apps/cloud_instances/tests/test_tasks_phase13.py`
  - failed initially with missing `apps.cloud_instances.tasks` module.
- GREEN:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests/test_tasks_phase13.py`
  - passed (5 tests).
- Lint:
  - `docker compose exec backend ruff check apps/cloud_instances config/celery.py`
  - passed.
- Django health:
  - `docker compose exec backend python manage.py check`
  - passed.
- Combined cloud-instances suite:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests`
  - passed.
- Regression subset:
  - `docker compose exec backend pytest -q apps/products/tests/test_views.py apps/orders/tests/test_tasks.py`
  - passed.

### Phase 13 Checklist
- Files changed: listed above.
- Migrations added: none.
- Endpoints added/changed: none (background jobs only).
- Manual test steps:
  - create subscriptions with varying `expires_at` and run `compute_cloud_expiry_statuses`; verify transitions to `expiring_soon` / `expired`.
  - run `schedule_decommission_for_expired_cloud_instances` twice; verify second run schedules zero additional rows.
  - run `execute_due_cloud_decommission_placeholders` twice; verify first run marks decommissioned and second run is no-op.
  - create subscription with `stripe_subscription_id` and run `sync_cloud_stripe_subscription_statuses`; verify metadata sync timestamp is updated.
  - run `ingest_cloud_monitoring_snapshots_placeholder`; verify placeholder audit entries are created.
- Sample request/response:
  - task call: `compute_cloud_expiry_statuses()`
  - return: integer count of changed subscriptions.
  - task call: `execute_due_cloud_decommission_placeholders()`
  - return: integer count of executed decommissions.
- Risks/assumptions:
  - Stripe sync task remains placeholder-mode and does not call Stripe API directly in this phase.
  - monitoring snapshot ingestion is audit-only placeholder until telemetry pipeline is integrated.
  - status mutation by background jobs may need additional guardrails once full provider-state reconciliation is introduced.

## Phase 14 Implementation (Actual)
- Added focused Cloud Instances backend regression matrix tests covering required minimum capabilities:
  - plan listing API
  - customer instance isolation
  - checkout session creation
  - webhook idempotency
  - subscription activation path
  - provisioning idempotency
  - expiry warning logic
  - valid upgrade path
  - invalid upgrade rejection
- Kept implementation scope test-only (no endpoint/model behavior changes in this phase).

### Phase 14 Files Changed
- `backend/apps/cloud_instances/tests/test_phase14_regression_matrix.py`
- `docs/plans/2026-03-12-cloud-instances-backend-implementation-log.md`

### Phase 14 Verification
- RED (expected): `docker compose exec backend pytest -q apps/cloud_instances/tests/test_phase14_regression_matrix.py`
  - initially failed with missing test module before implementation.
- GREEN:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests/test_phase14_regression_matrix.py`
  - passed (9 tests).
- Lint:
  - `docker compose exec backend ruff check apps/cloud_instances config/celery.py`
  - passed.
- Django health:
  - `docker compose exec backend python manage.py check`
  - passed.
- Combined cloud-instances suite:
  - `docker compose exec backend pytest -q apps/cloud_instances/tests`
  - passed.
- Regression subset:
  - `docker compose exec backend pytest -q apps/products/tests/test_views.py apps/orders/tests/test_tasks.py`
  - passed.

### Phase 14 Checklist
- Files changed: listed above.
- Migrations added: none.
- Endpoints added/changed: none (test-only phase).
- Manual test steps:
  - run `pytest -q apps/cloud_instances/tests/test_phase14_regression_matrix.py`.
  - run full cloud instances suite and regression subset to verify no regressions.
- Sample request/response: N/A (this phase adds tests only; no new runtime endpoints).
- Risks/assumptions:
  - matrix tests intentionally overlap existing phase-specific tests to provide a concise acceptance baseline.
  - full project test suite outside cloud/regression subset was not executed in this phase.

## Phase 15 Implementation (Actual)
- Produced final backend review artifact:
  - `docs/plans/2026-03-12-cloud-instances-backend-final-review.md`
- Included required final inventory:
  - full file-change summary
  - migration list
  - endpoint list
  - environment variable requirements
  - Stripe setup checklist
  - admin seed/setup steps
  - intentional known gaps
  - recommended staged rollout sequence.

### Phase 15 Files Changed
- `docs/plans/2026-03-12-cloud-instances-backend-final-review.md`
- `docs/plans/2026-03-12-cloud-instances-backend-implementation-log.md`

### Phase 15 Verification
- Documentation review completed against implementation state in repository:
  - endpoint inventory cross-checked against `backend/apps/cloud_instances/urls.py`
  - migration list cross-checked against `backend/apps/cloud_instances/migrations/`
  - environment variables cross-checked against `backend/config/settings/base.py`
  - rollout/setup/checklist items aligned to implemented commands and tasks.

### Phase 15 Checklist
- Files changed: listed above.
- Migrations added: none.
- Endpoints added/changed: none (documentation-only phase).
- Manual test steps: N/A (documentation-only phase).
- Sample request/response: N/A (documentation-only phase).
- Risks/assumptions:
  - final review reflects repository state at completion of Phase 14/15 and may require updates if later phases change API/schema behavior.

## Verification Checklist Template (Per Phase)
- Files changed
- Migrations added
- Endpoints added/changed
- Manual test steps
- Sample request/response
- Risks/assumptions
