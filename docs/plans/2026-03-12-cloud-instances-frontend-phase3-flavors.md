# Cloud Instances Frontend - Phase 3 (Flavor Catalog Management)

## Scope
Add first-class Cloud Product Flavor management in Admin inventory and wire flavor catalog to customer marketplace and plan creation/edit.

## Delivered
- Backend data model:
  - Added `CloudProductFlavor` model with `code`, `display_name`, `description`, `sort_order`, `is_active`.
  - Added editable default resource profile per flavor: `vcpu`, `memory_gb`, `storage_gb`.
  - Updated `CloudInstancePlan.size` from enum-limited choice to plain string flavor code.
  - Seeded default flavors via migration: `small`, `medium`, `large`.
- Backend API:
  - Customer flavor listing endpoint added.
  - Admin flavor list/create/patch endpoints added.
  - Plan serializers now include `size_display_name` when flavor metadata is available.
  - Plan admin create/update now validates flavor existence before accepting `size`.
- Frontend Admin (`/admin/cloud-instances`):
  - Added **Product Flavors** box with:
    - add flavor
    - edit flavor code/display/description/sort order
    - edit flavor resource defaults (`vCPU`, `Memory GB`, `Storage GB`)
    - enable/disable flavor
  - Plan size dropdown now loads from managed flavor catalog (not hardcoded).
  - Plan editor auto-fills resources from selected flavor profile.
  - Plan table now displays flavor label.
  - Stats cards now include flavor totals.
- Frontend Customer (`/cloud-instances/marketplace`):
  - Flavor rows now generated from flavor API catalog.
  - Supports custom flavors beyond small/medium/large.
  - Uses fallback style/spec handling when a custom flavor has no default static spec.

## API Endpoints Wired
- `GET /api/v1/cloud-instances/flavors`
- `GET /api/v1/admin/cloud-instances/flavors`
- `POST /api/v1/admin/cloud-instances/flavors`
- `PATCH /api/v1/admin/cloud-instances/flavors/{flavor_id}`

## Backend Migration
- `backend/apps/cloud_instances/migrations/0006_cloudproductflavor_alter_cloudinstanceplan_size.py`
  - Creates `cml_cloud_product_flavors`
  - Removes enum-choice restriction from `cloudinstanceplan.size`
  - Seeds default flavors (`small`, `medium`, `large`)
- `backend/apps/cloud_instances/migrations/0007_cloudproductflavor_memory_gb_and_more.py`
  - Adds default resource fields on flavor catalog (`vcpu`, `memory_gb`, `storage_gb`)
  - Seeds baseline resource defaults for small/medium/large

## Files Changed
- `backend/apps/cloud_instances/models.py`
- `backend/apps/cloud_instances/serializers.py`
- `backend/apps/cloud_instances/views.py`
- `backend/apps/cloud_instances/urls.py`
- `backend/apps/cloud_instances/upgrade_service.py`
- `backend/apps/cloud_instances/management/commands/seed_cloud_instance_plans.py`
- `backend/apps/cloud_instances/migrations/0006_cloudproductflavor_alter_cloudinstanceplan_size.py`
- `backend/apps/cloud_instances/migrations/0007_cloudproductflavor_memory_gb_and_more.py`
- `backend/apps/cloud_instances/tests/test_admin_phase4.py`
- `frontend/lib/cloudInstances.ts`
- `frontend/app/admin/cloud-instances/page.tsx`
- `frontend/app/cloud-instances/marketplace/page.tsx`
- `docs/plans/2026-03-12-cloud-instances-frontend-phase3-flavors.md`

## Verification
- `docker compose exec backend python manage.py migrate cloud_instances` -> pass
- `docker compose exec backend pytest -q apps/cloud_instances/tests/test_admin_phase4.py` -> pass
- `docker compose exec backend pytest -q apps/cloud_instances/tests/test_views_phase3.py` -> pass
- `docker compose exec backend pytest -q apps/cloud_instances/tests/test_upgrade_phase11.py` -> pass (rerun serially; parallel pytest DB collision was avoided)
- `docker compose exec backend python manage.py check` -> pass
- `docker compose exec frontend npm run lint` -> pass

## Notes
- No `npm run build` was executed.
- Flavor deletion is still soft-delete style via `Disable` (consistent with existing inventory behavior).
- Plan hard-delete support was added in follow-up Phase 4 (`DELETE /api/v1/admin/cloud-instances/plans/{plan_id}`).
