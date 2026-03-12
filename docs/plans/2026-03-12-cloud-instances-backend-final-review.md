# Cloud Instances Backend - Final Review (Phase 15)

## Summary Of Files Changed
End-to-end Cloud Instances backend delivery (Phase 1 through Phase 14) changed these modules/files:

- App scaffolding and contracts:
  - `backend/apps/cloud_instances/__init__.py`
  - `backend/apps/cloud_instances/apps.py`
  - `backend/apps/cloud_instances/constants.py`
- Core data/admin/services/api:
  - `backend/apps/cloud_instances/models.py`
  - `backend/apps/cloud_instances/admin.py`
  - `backend/apps/cloud_instances/serializers.py`
  - `backend/apps/cloud_instances/views.py`
  - `backend/apps/cloud_instances/urls.py`
  - `backend/apps/cloud_instances/stripe_service.py`
  - `backend/apps/cloud_instances/provisioning_service.py`
  - `backend/apps/cloud_instances/power_service.py`
  - `backend/apps/cloud_instances/upgrade_service.py`
  - `backend/apps/cloud_instances/admin_actions_service.py`
  - `backend/apps/cloud_instances/tasks.py`
- Management/seed:
  - `backend/apps/cloud_instances/management/commands/seed_cloud_instance_plans.py`
- Migrations:
  - `backend/apps/cloud_instances/migrations/0001_initial.py`
  - `backend/apps/cloud_instances/migrations/0002_alter_cloudinstanceplan_stripe_price_id.py`
  - `backend/apps/cloud_instances/migrations/0003_cloudstripewebhooklog.py`
  - `backend/apps/cloud_instances/migrations/0004_cloudsubscriptionplanchange.py`
- Cloud test suite:
  - `backend/apps/cloud_instances/tests/test_constants.py`
  - `backend/apps/cloud_instances/tests/test_models_phase2.py`
  - `backend/apps/cloud_instances/tests/test_views_phase3.py`
  - `backend/apps/cloud_instances/tests/test_admin_phase4.py`
  - `backend/apps/cloud_instances/tests/test_checkout_webhook_phase5.py`
  - `backend/apps/cloud_instances/tests/test_activation_phase6.py`
  - `backend/apps/cloud_instances/tests/test_provisioning_phase7.py`
  - `backend/apps/cloud_instances/tests/test_resources_phase8.py`
  - `backend/apps/cloud_instances/tests/test_power_actions_phase9.py`
  - `backend/apps/cloud_instances/tests/test_subscription_management_phase10.py`
  - `backend/apps/cloud_instances/tests/test_upgrade_phase11.py`
  - `backend/apps/cloud_instances/tests/test_admin_actions_phase12.py`
  - `backend/apps/cloud_instances/tests/test_tasks_phase13.py`
  - `backend/apps/cloud_instances/tests/test_phase14_regression_matrix.py`
- Project wiring:
  - `backend/config/settings/base.py`
  - `backend/config/urls.py`
  - `backend/config/celery.py`
- Documentation:
  - `docs/cloud_instances_backend_architecture_note.md`
  - `docs/plans/2026-03-12-cloud-instances-backend-implementation-log.md`

Non-cloud housekeeping included in this branch history:
- `backend/apps/orders/migrations/0002_alter_order_state_alter_orderitem_state.py`

## Migrations
Cloud Instances migrations:
- `cloud_instances.0001_initial`
- `cloud_instances.0002_alter_cloudinstanceplan_stripe_price_id`
- `cloud_instances.0003_cloudstripewebhooklog`
- `cloud_instances.0004_cloudsubscriptionplanchange`

Related housekeeping migration:
- `orders.0002_alter_order_state_alter_orderitem_state`

## Endpoint Inventory
Customer endpoints:
- `GET /api/v1/cloud-instances/families`
- `GET /api/v1/cloud-instances/plans`
- `GET /api/v1/cloud-instances/subscriptions`
- `POST /api/v1/cloud-instances/subscriptions/{subscription_id}/cancel`
- `POST /api/v1/cloud-instances/subscriptions/{subscription_id}/renew`
- `POST /api/v1/cloud-instances/subscriptions/{subscription_id}/upgrade/preview`
- `POST /api/v1/cloud-instances/subscriptions/{subscription_id}/upgrade`
- `GET /api/v1/cloud-instances/resources`
- `GET /api/v1/cloud-instances/resources/{resource_id}`
- `GET /api/v1/cloud-instances/resources/{resource_id}/access`
- `GET /api/v1/cloud-instances/resources/{resource_id}/metrics`
- `POST /api/v1/cloud-instances/resources/{resource_id}/power/start`
- `POST /api/v1/cloud-instances/resources/{resource_id}/power/stop`
- `POST /api/v1/cloud-instances/checkout/session`
- `POST /api/v1/cloud-instances/webhooks/stripe`

Admin endpoints:
- `GET /api/v1/admin/cloud-instances/families`
- `POST /api/v1/admin/cloud-instances/families`
- `PATCH /api/v1/admin/cloud-instances/families/{family_id}`
- `GET /api/v1/admin/cloud-instances/plans`
- `POST /api/v1/admin/cloud-instances/plans`
- `PATCH /api/v1/admin/cloud-instances/plans/{plan_id}`
- `GET /api/v1/admin/cloud-instances/instances`
- `POST /api/v1/admin/cloud-instances/resources/{resource_id}/force-stop`
- `POST /api/v1/admin/cloud-instances/subscriptions/{subscription_id}/extend`
- `POST /api/v1/admin/cloud-instances/subscriptions/{subscription_id}/change-size`
- `POST /api/v1/admin/cloud-instances/resources/{resource_id}/reinstall`
- `POST /api/v1/admin/cloud-instances/resources/{resource_id}/delete`
- `GET /api/v1/admin/cloud-instances/subscriptions/{subscription_id}/deployments`
- `GET /api/v1/admin/cloud-instances/subscriptions/{subscription_id}/audit`
- `GET /api/v1/admin/cloud-instances/resources/{resource_id}/logs`

## Environment Variables Needed
Required for Stripe-enabled flows:
- `STRIPE_MOCK_MODE` (`true` for mock/local, `false` for live/test Stripe API)
- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`

Required for scheduled task execution:
- Celery worker + beat runtime (project-level).

Needed for future live provisioning integration (already in project settings, currently placeholder-mode for cloud app):
- `AWX_MOCK_MODE`
- `AWX_BASE_URL`
- `AWX_TOKEN`
- `AWX_VERIFY_TLS`
- `AWX_CALLBACK_URL`
- `AWX_CALLBACK_SECRET`
- `AWX_DEFAULT_PROVISION_TEMPLATE_ID`
- `AWX_DEFAULT_DESTROY_TEMPLATE_ID`

## Stripe Setup Checklist
1. Set `STRIPE_MOCK_MODE=false`.
2. Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`.
3. Ensure product prices exist in Stripe and (optionally) map `stripe_price_id` on plans.
4. Configure Stripe webhook endpoint to call:
   - `POST /api/v1/cloud-instances/webhooks/stripe`
5. Subscribe webhook to events:
   - `checkout.session.completed`
   - `invoice.paid`
   - `invoice.payment_failed`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
6. Run checkout + webhook smoke:
   - create session
   - replay duplicate webhook event id
   - verify idempotency (`CloudStripeWebhookLog` has one row per event id).

## Admin Seed/Setup Steps
1. Apply migrations:
   - `python manage.py migrate`
2. Seed baseline catalog/pricing:
   - `python manage.py seed_cloud_instance_plans`
3. Validate in admin APIs:
   - families/plans list endpoints
   - confirm active plans and pricing.
4. Run cloud task workers/beat in staging so Phase 13 jobs execute.

## Known Gaps Intentionally Left
- Live AWX/OpenStack provider execution remains placeholder for several admin/background operations.
- Stripe subscription item mutation for upgrade/detailed proration is pending; current upgrade proration is deterministic placeholder logic.
- Monitoring/instance logs endpoints are placeholder-mode (shape stable, no external telemetry ingestion yet).
- Some lifecycle transitions intentionally remain metadata/placeholders until full infra wiring.

## Rollout Order For Staging
1. Deploy backend code.
2. Run migrations (`cloud_instances` + any pending project migrations).
3. Set env vars (`STRIPE_*`, AWX vars as needed).
4. Start/restart API + Celery worker + Celery beat.
5. Run seed command (`seed_cloud_instance_plans`).
6. Execute smoke tests:
   - customer read APIs
   - checkout + webhook idempotency
   - provisioning/power/admin actions in mock mode
   - scheduled task run verification.
7. Enable non-mock integrations incrementally (Stripe first, AWX/OpenStack boundary next).
