# CloudMyLab Frontend Site Plan (Stitch Loop)

## 1. Site Vision
Build a premium SaaS web app for CloudMyLab with two role-separated experiences:
- Customer portal for product booking, payment handoff, order tracking, and extension.
- Staff/Admin operations portal for QA workflow, lifecycle management, and observability.

This plan must stay aligned to backend contracts in:
- `docs/api/openapi.json`
- `docs/api/ui-api-contract-summary.md`
- `docs/project-plan.md`

## 2. Stitch Project
- Stitch Project ID: `15994102999124850561`
- Device focus: Desktop-first responsive web (mobile-friendly breakpoints)

## 3. Sitemap (Pages)
- [x] `auth-login` (Unified Customer/Staff)
- [ ] `auth-register`
- [ ] `auth-verify-email`
- [x] `customer-dashboard`
- [x] `customer-marketplace`
- [ ] `customer-order-detail`
- [x] `customer-settings`
- [x] `ops-dashboard` (Support Ops Queue)
- [x] `ops-qa-workbench`
- [x] `ops-audit-log`
- [x] `ops-system-health`
- [ ] `ops-integrations`
- [ ] `ops-customer-detail`
- [ ] `ops-dev-tools`
- [ ] `error-403`
- [ ] `error-404`
- [ ] `error-500`

## 4. API Mapping by Page
- `auth-login-customer`: `POST /api/v1/auth/login`
- `auth-login-staff`: `POST /api/v1/auth/staff-login`
- `auth-register`: `POST /api/v1/auth/register`
- `auth-verify-email`: `POST /api/v1/auth/verify-email`
- `customer-dashboard`: `GET /api/v1/orders`, `GET /api/v1/notifications/expiry`
- `customer-products`: `GET /api/v1/products`, `GET /api/v1/products/{product_id}/schedule-slots`
- `customer-order-create`: `POST /api/v1/orders`, `POST /api/v1/checkout/session`
- `customer-orders-list`: `GET /api/v1/orders`
- `customer-order-detail`: `GET /api/v1/orders/{order_id}`, `POST /api/v1/orders/{order_id}/extend`
- `customer-profile`: `GET /api/v1/profile`, `POST /api/v1/auth/logout`
- `ops-dashboard`: `GET /api/v1/admin/orders/queue`, `GET /api/v1/health`, `GET /api/v1/integrations/status`
- `ops-queue`: `GET /api/v1/admin/orders/queue`
- `ops-order-detail`: `GET /api/v1/admin/orders/{order_id}`, `GET /api/v1/admin/orders/{order_id}/awx-jobs`, `GET /api/v1/admin/orders/{order_id}/audit`, QA/admin mutations
- `ops-audit`: `GET /api/v1/admin/logs/audit`
- `ops-integrations`: `GET /api/v1/health`, `GET /api/v1/integrations/status`, `GET /api/v1/admin/integrations/awx-templates`
- `ops-customer-detail`: `GET /api/v1/admin/customers/{user_id}`
- `ops-dev-tools`: admin dev endpoints under `/api/v1/admin/dev/*`

## 5. Roadmap (Generation Order)
1. `auth-login-customer`
2. `auth-login-staff`
3. `customer-dashboard`
4. `customer-products`
5. `customer-order-create`
6. `customer-orders-list`
7. `customer-order-detail`
8. `ops-dashboard`
9. `ops-queue`
10. `ops-order-detail`
11. `ops-audit`
12. `ops-integrations`
13. `ops-customer-detail`
14. `ops-dev-tools`
15. `auth-register`
16. `auth-verify-email`
17. `customer-profile`
18. `error-403`
19. `error-404`
20. `error-500`

## 7. Iteration Notes
- 2026-03-02: Troubleshooting completed. `stitch-skills` verified as operational.
- Unified Premium SaaS Dashboard (Project `15994102999124850561`) generated.
- 9 high-fidelity screens designed and mapped 1:1 to CML backend.
- Staged HTML files available in `frontend/stitch/queue/`:
  - `auth-login.html`
  - `customer-dashboard.html`
  - `ops-dashboard.html`
  - `ops-qa-workbench.html`
  - `ops-audit-log.html`
- Design system formally documented in `frontend/stitch/DESIGN.md`.
- Next iteration baton prepared in `next-prompt.md` (`customer-order-detail`).

## 6. Creative Freedom Constraints
- Do not invent backend features or fields not in OpenAPI/tests.
- Preserve role separation between customer and staff/admin routes.
- Support paginated table patterns where backend uses `count/next/previous/results`.
- Show lifecycle states and status chips exactly from backend enums.
- Keep visual quality at enterprise SaaS standard.
