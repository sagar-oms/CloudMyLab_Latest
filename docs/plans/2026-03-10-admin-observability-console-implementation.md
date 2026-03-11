# Admin Observability Console Consolidation Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Consolidate `/admin/health`, `/admin/watchdog`, and `/admin/logs/audit` into one dense `/admin/health` observability console with legacy route redirects.

**Architecture:** Keep all backend APIs unchanged and merge frontend sections into `frontend/app/admin/health/page.tsx`. Replace legacy page components with redirect pages that point to anchored sections on `/admin/health`. Update sidebar/header/mobile labels to expose a single "Observability" entry.

**Tech Stack:** Next.js App Router, React, TypeScript, TanStack Query, Tailwind CSS, lucide-react.

---

### Task 1: Add and commit the approved design document

**Files:**
- Create: `docs/plans/2026-03-10-admin-observability-console-design.md`

**Step 1: Verify design doc exists**

Run: `test -f docs/plans/2026-03-10-admin-observability-console-design.md && echo ok`
Expected: `ok`

**Step 2: Commit design doc only**

Run:
```bash
git add docs/plans/2026-03-10-admin-observability-console-design.md
git commit -m "docs: add observability console consolidation design"
```
Expected: one-file docs commit.

### Task 2: Merge audit console into `/admin/health`

**Files:**
- Modify: `frontend/app/admin/health/page.tsx`
- Reference: `frontend/app/admin/logs/audit/page.tsx`

**Step 1: Write failing behavior expectation (manual spec test)**
- Open `/admin/health` and confirm there is no dense audit table section before refactor.

**Step 2: Implement minimal merge**
- Add audit types (`AuditEntry`, `AuditSummary`, `AuditLogResponse`).
- Add audit filter states and query params.
- Add audit `useQuery` against `/api/v1/admin/logs/audit`.
- Add summary cards, filter toolbar, table, and CSV export section under `id="audit"`.
- Preserve existing health/watchdog sections and keep dense layout.

**Step 3: Verify merged behavior**
- `/admin/health` displays audit summaries + dense table rows with existing filter controls.

### Task 3: Convert legacy pages to compatibility redirects

**Files:**
- Modify: `frontend/app/admin/watchdog/page.tsx`
- Modify: `frontend/app/admin/logs/audit/page.tsx`

**Step 1: Replace implementation with redirect pages**
- `/admin/watchdog` should redirect to `/admin/health#watchdog`.
- `/admin/logs/audit` should redirect to `/admin/health#audit`.

**Step 2: Verify route compatibility**
- Visiting old routes lands user on unified observability page.

### Task 4: Consolidate navigation labels to one observability entry

**Files:**
- Modify: `frontend/components/layout/Sidebar.tsx`
- Modify: `frontend/components/layout/Header.tsx`

**Step 1: Sidebar cleanup**
- Remove separate `Listener Watchdog` and `Global Audit` admin items.
- Rename `System Health` to `Observability` pointing to `/admin/health`.

**Step 2: Header metadata/nav cleanup**
- Update route title for `/admin/health` to `Observability Console`.
- Remove separate mobile nav `Audit` entry.

**Step 3: Verify nav behavior**
- Desktop and mobile both expose one observability entry.

### Task 5: Validate and finalize

**Files:**
- Modify (if needed): any of files above from lint/build feedback

**Step 1: Run lint**

Run: `docker compose exec -T frontend npm run lint`
Expected: no eslint errors.

**Step 2: Run production build**

Run: `docker compose exec -T frontend npm run build`
Expected: build succeeds and `/admin/health` compiles.

**Step 3: Manual verification checklist**
- `/admin/health` includes `#watchdog` and `#audit` sections.
- `/admin/watchdog` redirects to `/admin/health#watchdog`.
- `/admin/logs/audit` redirects to `/admin/health#audit`.
- Dense data remains readable and actionable.

**Step 4: Commit implementation**

```bash
git add frontend/app/admin/health/page.tsx frontend/app/admin/watchdog/page.tsx frontend/app/admin/logs/audit/page.tsx frontend/components/layout/Sidebar.tsx frontend/components/layout/Header.tsx docs/plans/2026-03-10-admin-observability-console-implementation.md
git commit -m "feat: unify admin observability into single console"
```
