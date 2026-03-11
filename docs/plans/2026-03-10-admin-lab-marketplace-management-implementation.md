# Admin Lab Marketplace Management Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add admin lab inventory/editor controls and enforce customer-visible-but-unorderable offline labs, including upload + URL + auto-generated lab images.

**Architecture:** Extend `Product` with explicit storefront fields, expose admin update/upload/generate endpoints, enforce offline state in scheduling and ordering services, and add admin UI pages for lab inventory and editing. Reuse existing marketplace pages and API contracts with additive fields.

**Tech Stack:** Django REST Framework, PostgreSQL/Django ORM, Pillow, Next.js 14 + React Query + Tailwind.

---

### Task 1: Add failing backend tests for new product behavior

**Files:**
- Modify: `backend/apps/products/tests/test_views.py`
- Modify: `backend/apps/products/tests/test_admin_qa_templates.py`
- Modify: `backend/apps/orders/tests/test_views.py`

**Step 1: Write failing tests**
- Add tests for:
  - Admin can patch product marketplace fields.
  - Schedule-slots returns 409 for offline products.
  - Order creation rejects offline products.

**Step 2: Run tests to verify they fail**
Run: `cd backend && pytest apps/products/tests/test_views.py apps/products/tests/test_admin_qa_templates.py apps/orders/tests/test_views.py -q`
Expected: FAIL on missing fields/endpoints/guards.

**Step 3: Implement minimal code to satisfy tests**
- Add model/serializer/view changes needed for these tests only.

**Step 4: Re-run tests to verify pass**
Run same command.
Expected: PASS.

**Step 5: Commit**
`git add ... && git commit -m "feat(products): add offline visibility and admin product patch api"`

### Task 2: Add failing backend tests for image upload + generation endpoints

**Files:**
- Create/Modify: `backend/apps/products/tests/test_admin_product_media.py`

**Step 1: Write failing tests**
- Admin upload endpoint accepts image and stores processed media URL.
- Admin autogenerate endpoint returns image URL and persists file.

**Step 2: Run tests to verify they fail**
Run: `cd backend && pytest apps/products/tests/test_admin_product_media.py -q`
Expected: FAIL for missing endpoints/services.

**Step 3: Write minimal implementation**
- Add media serializer/services/views/routes/settings needed for passing tests.

**Step 4: Re-run tests**
Run same command.
Expected: PASS.

**Step 5: Commit**
`git add ... && git commit -m "feat(products): add product image upload and auto-generate endpoints"`

### Task 3: Build admin labs inventory/editor UI

**Files:**
- Create: `frontend/app/admin/labs/page.tsx`
- Create: `frontend/app/admin/labs/[productId]/page.tsx`
- Modify: `frontend/components/layout/Sidebar.tsx`
- Modify: `frontend/lib/marketplace.ts`

**Step 1: Add failing behavior checks (manual/UI assertions)**
- Verify route does not exist and required controls are missing.

**Step 2: Implement minimal UI + API wiring**
- Inventory table with search/status/manage.
- Editor form with all requested fields and image controls.
- Autogenerate trigger and preview refresh.

**Step 3: Verify behavior**
Run: `cd frontend && npm run lint`
Expected: PASS.

**Step 4: Commit**
`git add ... && git commit -m "feat(frontend): add admin lab inventory and product editor"`

### Task 4: Marketplace offline UX and checkout/scheduling block wiring

**Files:**
- Modify: `frontend/app/marketplace/page.tsx`
- Modify: `frontend/app/marketplace/[productId]/page.tsx`
- Modify: `frontend/lib/marketplace.ts`

**Step 1: Add failing checks (manual/UI assertions)**
- Existing UI allows all active products equally; no offline badge.

**Step 2: Implement minimal changes**
- Show offline badge in list/detail.
- Disable slot checks and checkout CTA for offline.
- Render clear message while still listing product.

**Step 3: Verify**
Run: `cd frontend && npm run lint`
Expected: PASS.

**Step 4: Commit**
`git add ... && git commit -m "feat(marketplace): show offline labs and block scheduling/checkout"`

### Task 5: End-to-end verification and docs alignment

**Files:**
- Modify (if needed): `docs/api/openapi.yaml`
- Modify (if needed): `docs/api/ui-api-contract-summary.md`

**Step 1: Run backend tests for touched areas**
Run: `cd backend && pytest apps/products/tests apps/orders/tests/test_views.py -q`
Expected: PASS.

**Step 2: Run frontend lint**
Run: `cd frontend && npm run lint`
Expected: PASS.

**Step 3: Final validation summary**
- Provide endpoint mapping and assumptions.

**Step 4: Commit**
`git add ... && git commit -m "chore: verify admin lab marketplace management feature"`
