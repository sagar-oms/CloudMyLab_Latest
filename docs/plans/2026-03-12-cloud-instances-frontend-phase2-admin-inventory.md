# Cloud Instances Frontend - Phase 2 (Admin Inventory)

## Scope
Implement admin inventory management for Cloud Instances similar to existing Lab Inventory.

## Delivered
- New page: `/admin/cloud-instances`
- Family inventory management:
  - list families
  - create family
  - edit code/display/description
  - enable/disable family
- Plan inventory management:
  - list plans
  - create plan
  - edit plan attributes (size, billing, display, description, price, resources, currency)
  - enable/disable plan
- Soft-remove behavior implemented via `Disable` (backend has no delete endpoint for families/plans).
- Family code is now editable as free text in both add and edit flows.
- New family creation now supports custom codes (not limited to seeded enum codes).
- Family code input now normalizes on blur to `lowercase_with_underscores`.

## API Endpoints Wired
- `GET /api/v1/admin/cloud-instances/families`
- `POST /api/v1/admin/cloud-instances/families`
- `PATCH /api/v1/admin/cloud-instances/families/{family_id}`
- `GET /api/v1/admin/cloud-instances/plans`
- `POST /api/v1/admin/cloud-instances/plans`
- `PATCH /api/v1/admin/cloud-instances/plans/{plan_id}`

## Navigation/UX Integration
- Added sidebar item for admins: `Cloud Inventory`
- Added admin mobile-nav item: `Cloud Inventory`
- Added route title/search metadata in header for `/admin/cloud-instances`

## Files Changed
- `frontend/app/admin/cloud-instances/page.tsx`
- `frontend/lib/cloudInstances.ts`
- `frontend/components/layout/Sidebar.tsx`
- `frontend/components/layout/Header.tsx`
- `docs/plans/2026-03-12-cloud-instances-frontend-phase2-admin-inventory.md`

## Verification
Containerized checks:
- `docker compose exec frontend npm run lint` -> pass
- `docker compose exec frontend npm run build` -> pass
- `docker compose exec backend python manage.py seed_cloud_instance_plans` -> seeded full default catalog (`4` families, `12` plans)
- `docker compose exec backend python manage.py migrate cloud_instances` -> applied `0005_alter_cloudproductfamily_code`
- `docker compose exec backend pytest -q apps/cloud_instances/tests/test_admin_phase4.py` -> pass

## Risks / Assumptions
- Delete/remove APIs do not exist for family/plan; disable is used as safe removal strategy.
- Family code/plan unique-combo conflicts are backend-validated; frontend surfaces API error response.
- Add Family now auto-fills display name from selected code when left empty.

## Backend Migration
- Added migration: `backend/apps/cloud_instances/migrations/0005_alter_cloudproductfamily_code.py`
- Purpose: remove enum-choice restriction from `CloudProductFamily.code` so admin can create/edit arbitrary family codes.
