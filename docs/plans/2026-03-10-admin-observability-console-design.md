# Admin Observability Console Consolidation Design

## Context
Admin operations data is currently split across three pages:
- `/admin/health`
- `/admin/watchdog`
- `/admin/logs/audit`

These pages overlap heavily in purpose and data, which creates navigation friction and duplicated UI maintenance.

## Decision
Adopt **Approach A**: consolidate all observability workflows into a single page at `/admin/health`, positioned as the unified **Observability Console**.

Legacy routes remain valid but become compatibility routes:
- `/admin/watchdog` -> redirect to `/admin/health#watchdog`
- `/admin/logs/audit` -> redirect to `/admin/health#audit`

## Goals
- Single place for health, runtime guardrails, and audit stream.
- Preserve dense operational UX and reduce context switching.
- Keep existing backend API contracts unchanged.
- Preserve old links/bookmarks through redirects.

## Non-Goals
- No backend contract changes.
- No change to API response shape for watchdog or audit endpoints.
- No change to support roster pages.

## UX Structure
The consolidated `/admin/health` page will be sectioned and anchor-addressable:
1. `#overview` Platform and queue health summary.
2. `#watchdog` Runtime listeners, guardrails, and health-check execution.
3. `#audit` Dense audit filters, table, and CSV export.

Design characteristics:
- Dense cards and compact table rows.
- One refresh/action cluster for operational controls.
- Strong visual hierarchy with section headings and status badges.

## Navigation Changes
- Sidebar: replace separate "System Health", "Listener Watchdog", and "Global Audit" with one item: `Observability` -> `/admin/health`.
- Header metadata and mobile nav labels updated to use `Observability` naming.

## Data Flow
The consolidated page reuses existing endpoints:
- `GET /api/v1/health`
- `GET /api/v1/integrations/status`
- `GET /api/v1/admin/orders/queue`
- `GET /api/v1/admin/ops/watchdog`
- `POST /api/v1/admin/ops/health-checks/run`
- `GET /api/v1/admin/logs/audit`

No API changes are required.

## Route Compatibility
To avoid broken links and bookmarks:
- `/admin/watchdog` page becomes a redirect component.
- `/admin/logs/audit` page becomes a redirect component.

Redirect destination includes anchor for user context restoration.

## Risks and Mitigations
- Risk: larger single page can feel heavy.
  - Mitigation: preserve compact layouts and split by clear sections.
- Risk: route regressions for bookmarked legacy URLs.
  - Mitigation: maintain compatibility redirects.
- Risk: duplicated logic during merge.
  - Mitigation: copy exact audited filters/table behavior from existing audit page.

## Validation Plan
- Frontend lint and type checks pass.
- Production build passes.
- Manual checks:
  - `/admin/health` renders overview + watchdog + audit sections.
  - `/admin/watchdog` lands on `/admin/health#watchdog`.
  - `/admin/logs/audit` lands on `/admin/health#audit`.
  - sidebar/mobile nav show single Observability entry.
