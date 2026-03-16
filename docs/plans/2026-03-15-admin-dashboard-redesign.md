# CloudMyLab Admin Dashboard Redesign Plan

## Context

The current admin dashboard uses a deep dark theme (`#040b1f`) with inconsistent spacing, cramped layouts, and mixed button styles. This redesign moves to a modern Light-mode SaaS aesthetic (Linear / Stripe / Notion) without touching any backend code. The goal is visual clarity, consistency, and improved workflow efficiency for admin staff.

---

## Google Stitch Design Project

**Project:** CloudMyLab Admin Dashboard Redesign
**Project ID:** `1306978525365306277`
**Theme:** Light mode · Inter font · Indigo-600 accent · 12px roundness

### Screens Generated (All 18 Admin Pages)

| # | Screen | Route | Stitch Screen ID | Description |
|---|--------|-------|-----------------|-------------|
| 1 | Admin Dashboard | `/admin/dashboard` | `e3809924180542518b26e211262bccd5` | KPI cards, recent orders, urgent tickets, quick actions |
| 2 | Dashboard Overview | `/admin/dashboard` | `5588a73c2ee54f15b4ae2963992d4123` | Extended dashboard overview variant |
| 3 | Customers 360 | `/admin/customers` | `ca640e57283c418798dfaf79cac85b22` | Customer table, filters, slide-in profile panel |
| 4 | Customer Detail | `/admin/customers/[userId]` | *(covered by Customers 360 slide-in)* | 2-col profile + tabs: Orders, Labs, Billing, Activity |
| 5 | Support Inbox | `/admin/support` | `de8ec01dc5324f9faebe928687d26b20` | 3-column: ticket list / thread / metadata |
| 6 | Support Inbox Detail | `/admin/support` | `515471350a0d4167af3bd9e42b810fe4` | Ticket open/reply detail view |
| 7 | Support Queue | `/admin/queue` | `965046fd7bf34a05b1134ae4b78d2930` | Prioritized queue, agent workload, SLA timers |
| 8 | Support Templates | `/admin/support-templates` | `8a9c7d68692049dca84e12cb2a6687e3` | Canned responses editor with variable insertion |
| 9 | Lab Inventory | `/admin/labs` | `b3b9952debd74881b1056bb57e8b1e56` | Card grid with edit slide-in form |
| 10 | Lab Product Detail | `/admin/labs/[productId]` | `968d3a9d0ffc4727bc5cfe7111a09c40` | 2-col: lab info + provisioning config + QA |
| 11 | Cloud Instances | `/admin/cloud-instances` | `216541f9f36e4ad281aad152d5fe2a1e` | Plans, Flavors, Active Subscriptions, Upgrade requests |
| 12 | Internal Users | `/admin/internal-users` | `a79621f9cec3464f92c2ee3e4b0226be` | Staff table + slide-in profile + permissions |
| 13 | Stripe Reconciliation | `/admin/stripe` | `dc87d5a5d23142b3bd49f9ef736a9925` | Payments, Invoices, Discrepancies, Refunds |
| 14 | Health & Observability | `/admin/health` | `03dc7c515ee6445cac3ffede57c78193` | Service status grid, charts, recent alerts |
| 15 | Watchdog | `/admin/watchdog` | `5f506fa5248b44c489e0b2f696b8cdd3` | Monitoring rules, alert channels, fired alerts |
| 16 | Audit Logs | `/admin/logs/audit` | `fb5a7d1eabf140c3a505aff3f7282146` | Filterable log table with JSON diff expansion |
| 17 | QA Templates | `/admin/qa-templates` | `de49d2487b614528b26e94fa53ec17c6` | Template list + checklist editor |
| 18 | Feedback | `/admin/feedback` | `e3c43502479148859c23174ddbc232b1` | NPS, lab ratings, feature requests kanban |
| 19 | Order Detail | `/admin/orders/[id]` | `6a6443b8f14c4d3494722d00a97d726f` | 2-col: provisioning timeline + customer + payment |

> All screens passed a consistency refinement edit enforcing: unified sidebar, header, card/button/badge styles, typography, and indigo-600 accent across all 19 screens.

---

## Design System

### Color Palette (replace current dark theme)

| Token | Value | Usage |
|-------|-------|-------|
| `bg-page` | `#FAFAFA` | Page background |
| `bg-card` | `#FFFFFF` | Card/panel background |
| `border` | `#E5E7EB` | Card borders, dividers |
| `text-primary` | `#111827` | Headlines |
| `text-secondary` | `#6B7280` | Subtitles, labels |
| `accent` | `#4F46E5` (indigo-600) | Primary buttons, active nav, links |
| `accent-light` | `#EEF2FF` (indigo-50) | Active nav bg, hover states |
| `sidebar-bg` | `#FFFFFF` | Sidebar background |
| `sidebar-border` | `#E5E7EB` | Sidebar right border |

### Status Badge System (consistent across all pages)

```tsx
// Replace current mixed badge styles with unified system
const badgeVariants = {
  active:       'bg-emerald-50 text-emerald-700 border border-emerald-200',
  provisioning: 'bg-sky-50 text-sky-700 border border-sky-200',
  failed:       'bg-red-50 text-red-700 border border-red-200',
  pending:      'bg-amber-50 text-amber-700 border border-amber-200',
  cancelled:    'bg-gray-100 text-gray-500 border border-gray-200',
  draft:        'bg-gray-100 text-gray-500 border border-gray-200',
}
// Base: text-xs font-medium px-2 py-0.5 rounded-full
```

### Typography Scale

```css
h1 (page title):    text-2xl font-semibold text-gray-900
h2 (card header):   text-base font-semibold text-gray-900
body:               text-sm text-gray-700
secondary:          text-sm text-gray-500
label:              text-xs font-medium text-gray-500 uppercase tracking-wide
```

### Spacing & Shadows

```css
Page padding:       px-8 py-6
Card padding:       p-5
Card style:         bg-white rounded-xl shadow-sm border border-gray-100
Grid gap:           gap-4 or gap-6
Hover (row/card):   hover:bg-gray-50 transition-colors duration-150
```

---

## Layout Architecture

### Sidebar (`/frontend/components/layout/Sidebar.tsx`)

**Changes from current:**
- Background: `#FFFFFF` (was `#040b1f`)
- Width: `240px` (keep 268px or reduce to 240px)
- Nav item active: `bg-indigo-50 text-indigo-600 font-medium` (was `bg-[#0d244e] text-[#2c7dff]`)
- Nav item hover: `hover:bg-gray-50 hover:text-gray-900`
- Nav groups with uppercase labels: OVERVIEW, CUSTOMERS, OPERATIONS, INFRASTRUCTURE, FINANCE, ADMIN
- Icons: keep lucide-react, size 16px, colored to match active state
- Bottom: admin avatar + name + role label

### Header (`/frontend/components/layout/DashboardLayout.tsx`)

**Changes:**
- Background: white with `border-b border-gray-100`
- Remove radial gradient background from main content area
- Main content: `bg-gray-50` (page-level), white cards on top

---

## Page-by-Page Redesign Plan

### 1. Dashboard (`/frontend/app/admin/dashboard/page.tsx`)

**Current issues:** 5-col KPI grid is cramped, gradient cards are heavy, tables lack breathing room.

**New layout:**
```
┌─────────────────────────────────────────────────────┐
│  Dashboard                         [Refresh] [👤]   │
│  Sunday March 15, 2026                              │
├─────┬─────┬─────┬─────┬─────────────────────────────┤
│ KPI │ KPI │ KPI │ KPI │ KPI                         │
├───────────────────────┬─────────────────────────────┤
│   Recent Orders (60%) │   Urgent Tickets (40%)       │
├───────────────────────┴─────────────────────────────┤
│   Quick Actions (8-col grid)                        │
└─────────────────────────────────────────────────────┘
```

**KPI Card component:**
```tsx
// Each card: icon in tinted 40px circle, large number, sub-label
<div className="bg-white rounded-xl shadow-sm border border-gray-100 p-5 flex justify-between">
  <div>
    <p className="text-sm text-gray-500">{label}</p>
    <p className="text-2xl font-bold text-gray-900 mt-1">{value}</p>
    <p className="text-xs text-{color}-600 mt-1">{subLabel}</p>
  </div>
  <div className="w-10 h-10 rounded-full bg-{color}-50 flex items-center justify-center">
    <Icon className="w-5 h-5 text-{color}-600" />
  </div>
</div>
```

### 2. Customers 360 (`/frontend/app/admin/customers/page.tsx`)

**New layout:**
- Full-width table in white card
- Avatar + name + email in first column
- Plan badge (Free/Pro/Enterprise) with consistent pill style
- Slide-in right panel for customer profile (replace full-page navigation for quick view)
- Tabs in panel: Orders | Tickets | Lab History

### 3. Support Inbox (`/frontend/app/admin/support/` views)

**New layout (3-column):**
- Left: Ticket list with priority dots + search
- Center: Message thread (bubble style, like Linear/Slack)
- Right: Metadata + SLA indicator + canned responses

### 4. Lab Inventory (`/frontend/app/admin/labs/page.tsx`)

**New layout:**
- Card grid (3-col) with lab thumbnail, category, price, subscriber count
- Edit slide-in form panel (no full-page navigation for edits)

---

## Component Library Additions

New shared components to create in `/frontend/components/ui/`:

| Component | File | Purpose |
|-----------|------|---------|
| `StatCard` | `stat-card.tsx` | KPI cards with icon + value + sub-label |
| `Badge` | `badge.tsx` | Unified status/priority/plan badges |
| `DataTable` | `data-table.tsx` | Consistent table with hover, pagination |
| `SlidePanel` | `slide-panel.tsx` | Right slide-in panel for detail views |
| `SectionHeader` | `section-header.tsx` | Card header with title + action link |
| `QuickActionCard` | `quick-action-card.tsx` | Icon + label cards for action grids |

---

## Key Files to Modify

| File | Change |
|------|--------|
| `frontend/components/layout/Sidebar.tsx` | Light theme, nav groups, updated active styles |
| `frontend/components/layout/DashboardLayout.tsx` | Remove dark gradient, light bg, white header |
| `frontend/app/admin/dashboard/page.tsx` | New KPI cards, table layout, quick actions |
| `frontend/app/admin/customers/page.tsx` | New table + slide panel |
| `frontend/app/admin/customers/[userId]/page.tsx` | Integrate with slide panel |
| `frontend/components/ui/Breadcrumbs.tsx` | Light theme breadcrumb styling |

---

## What Is NOT Changing

- All API calls, React Query hooks, data fetching logic
- Authentication and JWT handling
- Route structure (all 18 admin routes stay the same)
- Backend code (zero backend changes)
- Celery, provisioning, AWX integration

---

## Verification

1. Run `npm run dev` in `/frontend` and navigate to `/admin/dashboard`
2. Check each KPI card renders with correct data
3. Navigate to `/admin/customers` — verify table loads, filters work
4. Navigate to `/admin/support` — verify ticket list + thread view
5. Run `npm run lint` — no new ESLint errors
6. Run `npm run build` — clean production build

---

## Stitch Design Reference

Open the Stitch project to view all generated screens as visual reference during implementation:
- **Project ID:** `1306978525365306277`
- Screens: Dashboard · Customers 360 · Support Inbox · Lab Inventory
- Design tokens above are reflected in all generated screens
