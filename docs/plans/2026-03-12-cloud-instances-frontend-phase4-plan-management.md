# Cloud Instances Frontend - Phase 4 (Plan Management Simplification)

## Scope
Simplify admin plan management and support hard remove for unreferenced plans.

## Delivered
- Backend API:
  - Added hard delete endpoint behavior for plans.
  - `DELETE /api/v1/admin/cloud-instances/plans/{plan_id}` now returns:
    - `204` when plan is not referenced by subscriptions.
    - `409` when plan is referenced (protected by DB `PROTECT` relationship).
- Backend tests:
  - Added test for successful plan deletion.
  - Added test that deletion is blocked when a subscription references the plan.
- Frontend Admin (`/admin/cloud-instances`):
  - Added **Remove** action per plan row.
  - Remove calls backend hard delete endpoint and surfaces API error if blocked.
  - Kept **Disable/Enable** for soft catalog visibility toggling.
  - Simplified **Add Plan** UX:
    - resources are auto-derived from selected Flavor
    - removed manual resource inputs from create form
    - optional custom display/description fields remain
  - Added filters to simplify editing large plan catalogs:
    - Family filter
    - Flavor filter
    - Billing filter
- Product Flavors UX cleanup:
  - Removed visible `order` input/column from day-to-day admin UI.
  - Backend `sort_order` is still preserved internally to control display order.

## API Endpoints Wired
- `DELETE /api/v1/admin/cloud-instances/plans/{plan_id}`

## Files Changed
- `backend/apps/cloud_instances/views.py`
- `backend/apps/cloud_instances/tests/test_admin_phase4.py`
- `frontend/lib/cloudInstances.ts`
- `frontend/app/admin/cloud-instances/page.tsx`
- `docs/plans/2026-03-12-cloud-instances-frontend-phase4-plan-management.md`

## Verification
- `docker compose exec backend pytest -q apps/cloud_instances/tests/test_admin_phase4.py` -> pass
- `docker compose exec frontend npm run lint` -> pass

## Manual QA
1. Open `/admin/cloud-instances`.
2. Add a plan with Family + Flavor + Billing + Price only.
3. Confirm resource values match selected flavor defaults.
4. Edit an existing plan and save.
5. Remove an unreferenced plan and confirm it disappears.
6. Try removing a referenced plan and confirm a blocked/error response.

## Notes
- `sort_order` relevance:
  - lower value appears earlier in flavor ordering.
  - now treated as internal ordering metadata instead of a primary editing field.
- `npm run build` was not executed.
