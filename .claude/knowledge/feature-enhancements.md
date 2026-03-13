# CloudMyLab — Feature Enhancement Proposals
_Generated: 2026-03-13_

---

## /dashboard

### What exists
- Recent orders feed with state badges
- Expiry notifications for active labs
- Extension flow (Stripe checkout)
- Scheduler status (lead time, booking window, AWX mode)
- "Dedicated Concierge" quick link to support
- Recent Activity sidebar section

### Enhancements

**High impact**
1. **Lab Health Widget** — show real-time ping/connectivity status per active lab (green/amber/red dot). Users currently have no at-a-glance health signal without visiting the order detail.
2. **Spend Summary Card** — total USD spent this month vs last month + sparkline trend. Data already exists in `/api/v1/profile/billing`.
3. **Countdown Timers** — live countdown (`HH:MM:SS` or `Xd Xh`) on cards for labs expiring within 24 h. Currently only a static timestamp is shown.
4. **Quick-Extend Button on Dashboard Cards** — single click to extend directly from the dashboard order card, without navigating to order history first.
5. **Onboarding Checklist** (first-time users) — "Complete your profile → Browse marketplace → Book your first lab" step tracker shown until first order is placed.

**Medium impact**

6. **Activity Feed with Filters** — the Recent Activity section is static/empty; wire it to audit log API, filterable by order/support/billing event types.
7. **Notification Bell with Unread Count** — in-app notifications (order state changes, ticket replies) pulled from `/api/v1/notifications/`, with badge on the header bell icon.
8. **Pinned / Favourite Labs** — allow users to bookmark a product from the marketplace and show "Your Saved Labs" on the dashboard for quick re-booking.

---

## /marketplace

### What exists
- Product list with duration-band filters (short/medium/long) and sort (price, duration, name)
- Product type filter (derived from product data)
- Schedule slot picker (date + timezone)
- Order creation → Stripe payment redirect
- Star / bookmark icon (UI only — no backend yet)

### Enhancements

**High impact**
1. **Search Bar** — free-text search by product name or description. Currently only filter chips exist; no keyword search.
2. **Bookmark / Wishlist Backend** — wire the existing `Bookmark` icon to a backend endpoint so saved labs persist across sessions.
3. **Product Detail Drawer/Modal** — clicking a card should expand a rich detail panel (topology diagram, included resources, prerequisites, reviews) without leaving the marketplace.
4. **Price Breakdown Tooltip** — show per-day cost, total cost, and any bundle discounts on hover before booking.
5. **Availability Calendar** — show a month-view calendar heatmap of available slot density before selecting a specific date.

**Medium impact**

6. **Recently Viewed** — last 5 viewed products persisted in localStorage, shown at the top of marketplace on return visits.
7. **Recommended / Similar Labs** — "Users who booked this also booked X" section using order co-occurrence data.
8. **Technology Tag Filters** — filter by vendor (Cisco, Juniper, Arista etc.) mirroring the tags in Custom Lab page.
9. **Compare Mode** — select 2–3 labs and see a side-by-side comparison table (resources, price, duration, topology size).

---

## /custom-lab

### What exists
- Objective selector (dropdown)
- Technology multi-select toggle buttons (Cisco, Juniper, etc.)
- Node count slider (1–120)
- Team size input
- Duration selector
- Additional requirements textarea
- File attachments (up to 5)
- Submits as a support ticket

### Enhancements

**High impact**
1. **Live Cost Estimator** — as user adjusts node count + duration, show a dynamic price estimate range ("~$X–$Y") based on similar past orders.
2. **Topology Sketch Upload** — dedicated topology diagram upload field (accepts `.drawio`, `.png`, `.pdf`) separate from generic attachments, with a preview thumbnail.
3. **Request Status Tracker** — after submission, show a status timeline (Submitted → Under Review → Quoted → Confirmed) linked to the created support ticket, instead of just showing a ticket ID.
4. **Template Gallery** — pre-fill the form from community templates (e.g., "CCIE SP Topology Starter", "SD-WAN PoC") so users aren't starting from scratch.

**Medium impact**

5. **Save as Draft** — persist form state to localStorage or backend so users can return without re-entering data.
6. **Team Member Invite** — during custom lab request, add email addresses of teammates who should also get access credentials once provisioned.

---

## /orders/history

### What exists
- Order list with state badges
- Order detail with tabs: Overview, Resources, Access, Logs
- Access guide regeneration (markdown/docx/pdf)
- Lab extension via Stripe
- Provisioning state machine awareness (`PAYMENT_CONFIRMED` → `PROVISIONING` → `ACTIVE` etc.)

### Enhancements

**High impact**
1. **Search & Filter Bar** — filter orders by state, date range, and product name. Currently all orders are displayed with no filtering.
2. **Access Credential Copy Button** — one-click copy for SSH/VPN credentials shown in the Access tab, instead of manual text selection.
3. **Provisioning Progress Bar** — visual step-by-step progress indicator during the provisioning states, so users know how far along their lab is.
4. **Invoice / Receipt Download** — per-order PDF invoice download button in the Overview tab. Currently billing is only visible in Settings.
5. **Re-order Button** — "Book Again" shortcut on completed/expired orders that pre-fills the marketplace booking form with same product + duration.

**Medium impact**

6. **Resource Utilisation Graphs** — for active labs, show CPU/RAM/bandwidth graphs pulled from a monitoring endpoint (if available via AWX/Ansible).
7. **Lab Notes** — per-order sticky notes field for users to jot topology observations, credential notes, or study progress.
8. **Expiry Alert Toggle** — user-controlled setting for "notify me X days before lab expires" per order.

---

## /support

### What exists
- Ticket list with status/priority badges
- Real-time chat within each ticket
- Knowledge base articles (static links)
- Video guides (static links, some gated by order state)
- Health status banner (operational/degraded)
- System status indicator

### Enhancements

**High impact**
1. **AI-Assisted First Response** — when creating a new ticket, run the subject through a knowledge-base search and suggest matching articles before submission (deflects simple tickets).
2. **Real KB Articles** — the current KB items are hardcoded and all link to `/orders/history`. Replace with actual content pages or a CMS-driven knowledge base.
3. **Ticket SLA Timer** — show elapsed time since last customer/agent message and expected response time based on priority level (e.g., URGENT = <1 h).
4. **File Attachments in Chat** — allow image/log file uploads within the ticket chat (screenshots of errors, config files).
5. **Ticket Rating / CSAT** — after a ticket is resolved, prompt the user with a 1–5 star rating + optional comment.

**Medium impact**

6. **Proactive Lab Diagnostics** — "Run Diagnostics" button on a ticket that triggers an Ansible health-check playbook and attaches the output to the ticket automatically.
7. **Canned Response Suggestions** — for agents (L1/L2), autocomplete common responses based on category/problem description.
8. **Search Across Tickets** — full-text search across all ticket subjects and messages (currently no search in the ticket list).

---

## /settings

### What exists
- Profile tab: first name, last name, phone, timezone
- Security tab: change password
- Billing tab: transaction history (ORDER/EXTENSION), spend summary
- Notifications tab: toggles for order_updates, product_updates, security_alerts

### Enhancements

**High impact**
1. **API Key Management** — for power users / teams, generate personal API keys to interact with CloudMyLab programmatically (integrations, CI/CD lab provisioning).
2. **Two-Factor Authentication (2FA)** — TOTP setup (Google Authenticator / Authy) under the Security tab.
3. **Team / Organisation Management** — invite teammates, assign roles (viewer/booker/admin), shared billing account. Currently everything is individual.
4. **Billing Alerts** — set a monthly spend cap with email/in-app alert when approaching the threshold.
5. **Notification Channels** — add Slack webhook or email-only delivery preference, not just on/off toggles.

**Medium impact**

6. **Session Management** — list active sessions (device, IP, last seen) with ability to revoke individual sessions.
7. **Download My Data** — GDPR-compliant export of orders, tickets, invoices as a ZIP.
8. **Timezone Auto-detect** — button to detect and set timezone from browser `Intl.DateTimeFormat` instead of requiring manual selection from a short dropdown list.
9. **More Timezone Options** — the current list has only 8 timezones; use a full IANA list with search.

---

## Cross-cutting / Global Enhancements

1. **Dark/Light Mode Toggle** — the UI is dark-only; add a theme toggle to the header.
2. **Command Palette (`⌘K`)** — quick navigation to any page, order, or ticket via keyboard shortcut.
3. **Progressive Web App (PWA)** — add manifest + service worker for installability and push notifications.
4. **Breadcrumb Navigation** — deep pages (order detail, ticket detail) lack breadcrumbs making it hard to orient.
5. **Empty State Illustrations** — empty order history, empty ticket list etc. currently show blank space; add illustrated empty states with CTA.
6. **Skeleton Loaders** — replace spinner-only loading states with content-shaped skeleton screens for perceived performance.
7. **Keyboard Accessibility** — audit for ARIA labels, focus traps in modals, and keyboard navigation throughout.
8. **In-App Tour / Onboarding Tooltips** — first-visit guided tour using a library like Shepherd.js.
