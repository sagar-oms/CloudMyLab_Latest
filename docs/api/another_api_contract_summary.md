API Contract Summary

Total API paths: 35
Total operations: 36
Modules: Auth, Products, Orders, Billing, Notifications, Admin, Admin Dev, System, AWX
Roles: CUSTOMER, L1_SUPPORT, L2_SUPPORT, ADMIN
Core lifecycle states: PENDING_PAYMENT → ... → DESTROYED/FAILED/CANCELLED
Pagination-backed endpoints (runtime): /products, /orders, /admin/orders/queue, /admin/orders/{id}/audit, /admin/logs/audit
Filter params supported: product_type, state, within_hours, event_type, triggered_by, from, to, page, per_page
1) Information Architecture

Public:
/auth/register
/auth/verify-email
/auth/login
/auth/staff-login
Customer app:
/app/dashboard
/app/catalog
/app/orders
/app/orders/:orderId
/app/profile
Staff app (L1_SUPPORT, L2_SUPPORT, ADMIN):
/ops/dashboard
/ops/queue
/ops/orders/:orderId
/ops/customers/:userId (from order context)
Admin-only extensions:
/ops/audit
/ops/integrations
/ops/dev-tools
Role-based nav logic:

CUSTOMER: Dashboard, Catalog, Orders, Profile.
L1_SUPPORT/L2_SUPPORT: Ops Dashboard, Queue, Order Detail.
ADMIN: all staff nav + Audit + Integrations + Dev Tools.
Hidden/disabled controls by role:
retry-provisioning, cancel, integrations, dev-tools only ADMIN.
deliver, qa complete/fail/resolve for staff/admin.
2) Feature → Screen Mapping

Feature	Screen(s)	Endpoints	Primary CTA	Empty State	Error State	Loading State
Customer registration	Register	POST /auth/register	Create account	“No account yet” onboarding panel	Inline field errors	Form skeleton + disabled submit
Email verification	Verify Email	POST /auth/verify-email	Verify email	Token help card	Invalid/expired token banner	Button spinner
Customer login	Login	POST /auth/login	Sign in	New user link	401/403 credential-state message	Full-page auth skeleton
Staff login	Staff Login	POST /auth/staff-login	Access operations	Staff-only copy	401/403 role mismatch	Full-page auth skeleton
Session lifecycle	Global shell	POST /auth/refresh, POST /auth/logout	Continue session / Logout	N/A	Session expired modal	Top-bar subtle refresh indicator
Profile	Profile	GET /profile	View profile	N/A	Auth failure redirect	Profile card skeleton
Product catalog	Catalog	GET /products	Book lab	“No active labs”	Retry toast	Card grid skeleton
Schedule slots	Booking step	GET /products/{id}/schedule-slots	Select slot	“No slots in window”	Validation message (duration_days)	Slot matrix shimmer
Create order	Booking wizard	POST /orders	Create order	N/A	400 lead-time/horizon errors	Stepper submit spinner
Checkout	Checkout handoff	POST /checkout/session	Proceed to payment	N/A	Invalid order state (PENDING_PAYMENT required)	Blocking action loader
Orders list	Customer orders	GET /orders	Open order	“No orders yet”	Retry panel	Table skeleton
Order detail	Order detail	GET /orders/{id}	Extend lab (if ACTIVE/EXTENDED)	No history/items placeholders	Not found/forbidden	Timeline skeleton
Extension purchase	Order detail modal	POST /orders/{id}/extend	Pay extension	N/A	Invalid state or validation	Modal action spinner
Expiry alerts	Dashboard widget	GET /notifications/expiry?within_hours=	Extend now	“No expiries in window”	Widget-level retry	Compact skeleton rows
Admin queue	Ops queue	GET /admin/orders/queue?state=&page=&per_page=	Review order	“Queue is clear”	403/400 filter errors	Data table skeleton
Admin order detail	Ops order detail	GET /admin/orders/{id}	Contextual action buttons	Missing subsection placeholders	404/403 screen	Section skeletons
QA complete	Ops order detail	POST /admin/orders/{id}/qa/complete-item	Mark passed	N/A	Invalid state/item	Row-level spinner
QA fail	Ops order detail	POST /admin/orders/{id}/qa/fail-item	Mark failed	N/A	Validation (failure_reason)	Modal submit spinner
QA resolve	Ops order detail	POST /admin/orders/{id}/qa/resolve-item	Resolve	N/A	Invalid state/item	Row-level spinner
Deliver order	Ops order detail	POST /admin/orders/{id}/deliver	Deliver to customer	Disabled until ready	Invalid transition	Primary button spinner
Retry provisioning	Ops order detail (admin)	POST /admin/orders/{id}/retry-provisioning	Retry provisioning	Hidden if not FAILED	Invalid transition	Blocking mutation loader
Cancel order	Ops order detail (admin)	POST /admin/orders/{id}/cancel	Cancel order	Hidden on terminal states	Invalid transition	Confirm modal loader
AWX jobs panel	Ops order detail	GET /admin/orders/{id}/awx-jobs	Refresh jobs	“No AWX jobs”	Retry inline	Table skeleton
Order audit panel	Ops order detail	GET /admin/orders/{id}/audit?page=&per_page=	Load more	“No audit entries”	Retry inline	Feed skeleton
Global audit	Admin audit	GET /admin/logs/audit?...	Apply filters	“No events match filters”	Invalid date filter	Table/chart skeleton
Customer snapshot	Admin customer detail	GET /admin/customers/{user_id}	Back to queue	N/A	404/403	Profile metrics skeleton
Integrations view	Admin integrations	GET /health, GET /integrations/status, GET /admin/integrations/awx-templates	Validate integrations	“No templates found”	Degraded status callout	KPI skeleton
Dev tools	Admin dev tools	POST /admin/dev/trigger-provisioning, POST /admin/dev/trigger-destroy, POST /admin/dev/mock-awx-callback	Run diagnostic action	Hidden if disabled	404 when feature-flag off	Console-like loader
Webhook features	No direct UI call	POST /webhooks/stripe, POST /webhooks/awx	N/A	N/A	N/A	N/A
3) Design System
Light palette:

bg/base #F7F8FA
bg/surface #FFFFFF
bg/subtle #F1F3F7
text/primary #0E1320
text/secondary #4B5568
border/default #D9DFEA
brand/primary #0A66FF
brand/accent #0FB5A8
Dark palette:

bg/base #0B0F17
bg/surface #121826
bg/subtle #1B2435
text/primary #E8EDF8
text/secondary #9AA7BE
border/default #2A3650
brand/primary #5B8CFF
brand/accent #2ED3C5
Semantic tokens:

success #1F9D63
warning #D08A00
error #D14343
info #2C7EF8
Typography:

Display: Space Grotesk
Body/UI: IBM Plex Sans
Mono: JetBrains Mono
Scale: 12, 14, 16, 18, 20, 24, 30, 36
Spacing (4pt system):

4, 8, 12, 16, 20, 24, 32, 40, 48, 64
Radius:

6 (inputs), 10 (cards), 14 (modals), 9999 (pills)
Elevation:

e1: 0 1px 2px rgba(15,23,42,.08)
e2: 0 6px 18px rgba(15,23,42,.10)
e3: 0 14px 36px rgba(15,23,42,.14)
Component primitives:

AppShell, Sidebar, Topbar, SectionHeader
Button, Input, Select, DatePicker, CommandBar
Card, Table, Badge, Tabs, Drawer, Modal, Toast, Skeleton
4) Component Library

DataTable:
Server pagination controls (page, per_page)
Filter chips only for supported API params
Local sort indicator for current page when server sort unsupported
KPI cards:
Queue counts by state (derived from queue count)
Integration health status
Charts:
Queue state distribution (derived from queue counts by state filter)
Audit event mix (derived from /admin/logs/audit page data)
Modals:
QA fail reason
Cancel reason
Retry provisioning note
Multi-step forms:
Booking: Product → Slot → Duration → Review → Checkout
Status badges:
Order state badge map for all StateEnum
AWX job status badges
QA item status badges
Toasts:
Mutation success/failure
Session refresh notices
Tabs:
Order detail tabs: Overview, QA, AWX Jobs, Audit
Activity feed:
State history + audit timeline
Skeleton loaders:
Table rows
Card blocks
Timeline placeholders
5) Core Screens

Auth flow:
Split-screen with concise security copy and role switch.
Customer and staff login kept separate.
Main dashboard:
Customer: upcoming expiries, recent orders, current lifecycle cards.
Staff/Admin: queue KPIs, “needs attention” list, recent audit events.
Entity list view:
Orders queue table with filter bar and sticky bulk action bar.
Customer orders list with lifecycle badge and quick actions.
Entity detail view:
Order timeline rail on left, detail tabs on right.
QA checklist as actionable rows with inline state transitions.
Create/Edit workflow:
Booking wizard with slot heatmap and cost summary.
Extension modal with cost and date impact preview.
Settings page:
Integrations status, scheduler config badges, AWX templates table.
Profile:
Read-only identity + role + verification state.
Error states:
Validation inline under fields.
Section-level retry panels for data fetch failures.
404/500:
Minimal, high-contrast, action-oriented recovery CTAs.
6) Interaction Design

Hover states:
Table rows raise to e1 and reveal context actions.
Primary CTAs shift tone by 6-8% luminance.
Loading transitions:
Skeleton first, then fade-in content (150-200ms).
Button-level spinners for all mutations.
Optimistic updates:
QA complete/fail/resolve can optimistic-update row status and progress, with rollback on failure.
Logout can optimistic-clear client auth state.
Deliver/cancel/retry/provisioning actions are non-optimistic.
Polling/realtime:
Poll /admin/orders/queue every 15s while ops pages focused.
Poll /admin/orders/{id}/awx-jobs every 5s when any job is RUNNING/PENDING.
Poll /orders/{id} every 15s for customer while state is pre-terminal and not ACTIVE/DESTROYED/CANCELLED.
Show “Last updated Xs ago”.
Permission-gated elements:
Hide admin-only controls in UI.
Server remains source of truth; handle 403 gracefully.
7) Integration Considerations
Screen-level API/query/mutation contract:

Auth screens:
Mutations: auth.register, auth.verifyEmail, auth.loginCustomer, auth.loginStaff, auth.refresh, auth.logout
Query: auth.profile
Catalog + booking:
Query keys: products.list({product_type,page,per_page}), products.scheduleSlots({productId,start_date,duration_days})
Mutation: orders.create
Next mutation: billing.createCheckoutSession
Customer orders:
Query keys: orders.list({page,per_page}), orders.detail({orderId}), notifications.expiry({within_hours})
Mutation: orders.extend({orderId})
Ops queue/detail:
Query keys: admin.orders.queue({state,page,per_page}), admin.orders.detail({orderId}), admin.orders.awxJobs({orderId}), admin.orders.audit({orderId,page,per_page})
Mutations: admin.qa.complete, admin.qa.fail, admin.qa.resolve, admin.orders.deliver, admin.orders.retryProvisioning, admin.orders.cancel
Admin control plane:
Query keys: admin.audit.list({event_type,triggered_by,from,to,page,per_page}), admin.customer.detail({userId}), system.health, system.integrationsStatus, admin.integrations.awxTemplates
Mutations: admin.dev.triggerProvisioning, admin.dev.triggerDestroy, admin.dev.mockAwxCallback
Contract notes that affect UI implementation:

Some OpenAPI schemas show arrays/strings where runtime payloads are richer objects from paginator/serializer method fields.
Runtime-confirmed for list endpoints: use paginated shape count, next, previous, results.
8) Edge Case Handling

Expired session:
On 401, attempt POST /auth/refresh once.
If refresh fails, clear auth state, redirect to role-specific login, preserve intended route.
Permission denied:
On 403, show “Permission denied” panel with role hint and safe back action.
Never render disabled admin action as active for non-admin.
Long-running jobs:
Show provisioning progress as state timeline.
Surface AWX job table with status, failure_step, error_message, and retry affordance (admin only).
Partial failures:
For multi-item order anomalies, show per-item status chips.
Do not mark order “healthy” if any item failed.
In QA, failed checklist item blocks delivery CTA with explicit reason.