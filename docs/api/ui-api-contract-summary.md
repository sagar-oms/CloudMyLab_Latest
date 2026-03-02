# CloudMyLab API Contract Summary for Premium SaaS Dashboard

## Source of Truth
- `docs/api/openapi.json`
- `docs/project-plan.md`
- Backend views/serializers/tests under `backend/apps/*`

## API Surface Summary
- Total paths: 35
- Total operations: 36
- Domains: Auth, Products, Orders, Billing, Notifications, Admin, Admin Dev, System, AWX

## Role Model
- `CUSTOMER`
- `L1_SUPPORT`
- `L2_SUPPORT`
- `ADMIN`

## Order Lifecycle States
- `PENDING_PAYMENT`
- `PAYMENT_CONFIRMED`
- `PROVISIONING_SCHEDULED`
- `PROVISIONING`
- `PROVISIONING_COMPLETE`
- `SUPPORT_QA`
- `QA_FAILED`
- `READY_FOR_DELIVERY`
- `ACTIVE`
- `EXTENDED`
- `DESTROYED`
- `FAILED`
- `CANCELLED`

## Endpoint Coverage by Feature

### Auth
- `POST /api/v1/auth/register`
- `POST /api/v1/auth/verify-email`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/staff-login`
- `POST /api/v1/auth/refresh`
- `POST /api/v1/auth/logout`
- `GET /api/v1/profile`

### Products and Booking
- `GET /api/v1/products` (supports `product_type`, `page`, `per_page`)
- `GET /api/v1/products/{product_id}/schedule-slots` (requires `start_date`, `duration_days`)

### Customer Orders and Billing
- `POST /api/v1/orders`
- `GET /api/v1/orders`
- `GET /api/v1/orders/{order_id}`
- `POST /api/v1/checkout/session`
- `POST /api/v1/checkout/apply-coupon` (currently returns 400: coupons disabled)
- `POST /api/v1/orders/{order_id}/extend`
- `GET /api/v1/notifications/expiry` (supports `within_hours`)

### Webhooks
- `POST /api/v1/webhooks/stripe`
- `POST /api/v1/webhooks/awx`

### System and Integrations
- `GET /api/v1/health`
- `GET /api/v1/integrations/status`

### Admin Operations
- `GET /api/v1/admin/orders/queue` (supports `state`, `page`, `per_page`)
- `GET /api/v1/admin/orders/{order_id}`
- `GET /api/v1/admin/orders/{order_id}/awx-jobs`
- `GET /api/v1/admin/orders/{order_id}/audit` (supports `page`, `per_page`)
- `POST /api/v1/admin/orders/{order_id}/qa/complete-item`
- `POST /api/v1/admin/orders/{order_id}/qa/fail-item`
- `POST /api/v1/admin/orders/{order_id}/qa/resolve-item`
- `POST /api/v1/admin/orders/{order_id}/deliver`
- `POST /api/v1/admin/orders/{order_id}/retry-provisioning` (admin only)
- `POST /api/v1/admin/orders/{order_id}/cancel` (admin only)
- `GET /api/v1/admin/customers/{user_id}`
- `GET /api/v1/admin/integrations/awx-templates` (admin only)
- `GET /api/v1/admin/logs/audit` (supports `event_type`, `triggered_by`, `from`, `to`, `page`, `per_page`)

### Admin Dev Endpoints (feature-flagged)
- `POST /api/v1/admin/dev/trigger-provisioning`
- `POST /api/v1/admin/dev/trigger-destroy`
- `POST /api/v1/admin/dev/mock-awx-callback`

## Runtime Contract Notes for UI
- List endpoints use DRF pagination at runtime (`count`, `next`, `previous`, `results`).
- Dynamic serializer fields in admin detail responses are richer objects at runtime than some generated schema hints.
- Treat backend permission responses (`401/403`) as authoritative for role-gated UI.
- Long-running provisioning/destroy states should be surfaced via polling (`queue`, `order detail`, `awx jobs`).

## UI Integration Baseline
- Customer app: auth, catalog, slot selection, order create, checkout redirect, order detail, extension.
- Staff app: queue, order QA actions, delivery flow, AWX jobs, order audit.
- Admin app: cancellation/retry, global audit, integrations status/templates, dev tools.
