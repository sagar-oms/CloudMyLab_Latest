---
page: customer-dashboard
---
Design a premium customer dashboard for CloudMyLab that is fully aligned to existing backend APIs and lifecycle states.

Do not invent features or data fields outside the contract.

**DESIGN SYSTEM (REQUIRED):**
- Platform: Web, desktop-first responsive.
- Mood: Premium enterprise SaaS, minimal, high clarity, calm confidence.
- Background: Mist Gray (`#F7F8FA`) with elevated Cloud White (`#FFFFFF`) surfaces.
- Primary action color: Signal Blue (`#0A66FF`), hover slightly darker.
- Secondary accent: Teal Accent (`#0FB5A8`) for supporting highlights only.
- Text: Deep Ink Blue (`#0E1320`) primary, muted gray for secondary text.
- Borders: Steel Border (`#D9DFEA`) thin and consistent.
- Status colors: Success `#1F9D63`, Warning `#D08A00`, Error `#D14343`, Info `#2C7EF8`.
- Typography: Space Grotesk for headings, IBM Plex Sans for UI/body, JetBrains Mono for IDs.
- Radius: 6px inputs, 10px cards, 14px modals, pill chips for status.
- Elevation: subtle shadows only, never heavy/glassy effects.
- Components to favor: data tables, KPI cards, timeline/activity feed, structured forms, tabbed detail views.
- Accessibility: maintain strong contrast, visible focus states, readable type size, clear error messaging.
- Style guardrails: avoid template-looking layouts, avoid generic bootstrap visuals, avoid decorative clutter.

**Required API Alignment:**
- `GET /api/v1/orders`
- `GET /api/v1/notifications/expiry?within_hours=24`
- order states come from backend enum:
  `PENDING_PAYMENT, PAYMENT_CONFIRMED, PROVISIONING_SCHEDULED, PROVISIONING, PROVISIONING_COMPLETE, SUPPORT_QA, QA_FAILED, READY_FOR_DELIVERY, ACTIVE, EXTENDED, DESTROYED, FAILED, CANCELLED`

**Page Structure:**
1. Header with page title, role label (`CUSTOMER`), and profile shortcut.
2. KPI strip:
   - Total orders (derived from orders list count)
   - Active/extended orders count
   - Orders needing attention (`FAILED` or `QA_FAILED`)
3. Expiring soon panel driven by `/notifications/expiry`:
   - order id, state, expiry time
   - clear empty state when no near-expiry records
4. Recent orders data table:
   - columns: order id, state badge, total amount, created at, updated at
   - include loading skeleton rows and error retry state
5. State legend card explaining each lifecycle badge in concise terms.

**Interaction Requirements:**
- Include hover states for cards and table rows.
- Include skeleton loaders for KPI strip, expiry panel, and table.
- Include explicit empty and error states.
- Design for responsive collapse on tablet/mobile while preserving key data.
