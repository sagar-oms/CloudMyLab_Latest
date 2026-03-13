# CloudMyLab — Codebase Knowledge Base
_Generated: 2026-03-13 | Update when architecture changes_

---

## Stack

| Layer | Tech |
|---|---|
| Backend | Django 5, DRF, Celery, PostgreSQL, Redis |
| Frontend | Next.js 14 App Router, React Query, React Hook Form, Zod, Tailwind CSS, Axios |
| Provisioning | AWX / direct Ansible (configurable); mock mode available |
| Payments | Stripe (checkout sessions, webhooks) |
| Auth | JWT stored in localStorage (`access_token`, `user`) |

---

## Frontend Routes

| Route | File | Notes |
|---|---|---|
| `/` | `app/page.tsx` | Landing |
| `/marketplace` | `app/marketplace/page.tsx` | Browse + book labs |
| `/dashboard` | `app/dashboard/page.tsx` | User overview, recent orders |
| `/orders/history` | `app/orders/history/page.tsx` | Full order list + detail tabs |
| `/orders/[id]/payment` | `app/orders/[id]/payment/` | Stripe redirect after order create |
| `/custom-lab` | `app/custom-lab/page.tsx` | Custom lab request form |
| `/support` | `app/support/page.tsx` | Ticket list + chat + KB |
| `/settings` | `app/settings/page.tsx` | Profile / security / billing / notifications |
| `/cloud-instances` | `app/cloud-instances/` | Cloud instance plans |
| `/admin/*` | `app/admin/` | Admin panel (orders, labs, stripe, queue, health, logs, qa-templates) |
| `/auth/*` | `app/auth/` | Login, register, verify-email, forgot-password, staff-login |

---

## Backend Apps (`backend/apps/`)

| App | Responsibility |
|---|---|
| `accounts` | User auth, JWT, profile |
| `products` | Lab product catalog |
| `orders` | Order lifecycle, provisioning orchestration |
| `billing` | Stripe integration |
| `cloud_instances` | Plans, flavors, marketplace, upgrades |
| `awx` | AWX API integration |
| `notifications` | User notifications |
| `audit` | Audit logging |
| `qa`, `support` | QA templates, support tickets |
| `core` | Shared utilities |

---

## Key API Endpoints

```
GET    /api/v1/products/                         List products
GET    /api/v1/products/{id}/schedule-slots      Available booking slots
POST   /api/v1/orders                            Create order
GET    /api/v1/orders/                           List user orders
POST   /api/v1/orders/{id}/extend               Extension checkout (Stripe)
GET    /api/v1/profile                           User profile
PATCH  /api/v1/profile                           Update profile
POST   /api/v1/profile/change-password
GET    /api/v1/profile/billing                   Billing summary + transactions
POST   /api/v1/support/custom-lab-requests       Submit custom lab request
GET/POST /api/v1/support/tickets/               Ticket CRUD
GET    /api/v1/notifications/                    User notifications
GET    /api/v1/scheduler/status                  Provisioning scheduler status
```

OpenAPI docs: `/api/v1/` (Swagger), `/api/v1/redoc/`

---

## Order State Machine

```
PAYMENT_CONFIRMED
  → PROVISIONING_SCHEDULED
  → PROVISIONING
  → PROVISIONING_COMPLETE
  → SUPPORT_QA
  → READY_FOR_DELIVERY
  → ACTIVE
  → EXTENDED
  → EXPIRED / CANCELLED
```

`ATTENTION_STATES`: orders needing user action (payment, etc.)
`UPCOMING_STATES`: labs starting soon

---

## Frontend Architecture Patterns

- **API client**: `frontend/lib/api.ts` (Axios instance with JWT header injection)
- **Auth**: JWT from `localStorage.access_token`; user object from `localStorage.user`
- **Data fetching**: React Query (`useQuery`, `useMutation`) throughout
- **Layout**: `DashboardLayout` wraps all authenticated pages; `role="CUSTOMER"` prop
- **UI primitives**: `StatusBadge`, `DashboardLayout`, `Sidebar`, `Header` — minimal component library; mostly inline Tailwind
- **Error extraction**: `extractApiErrorMessage()` from `lib/marketplace.ts`
- **Order ref formatting**: `formatOrderRef()` from `lib/orderRef.ts`

---

## Celery

- 8 scheduled beat tasks in `config/celery.py`
- Two queues: `default` (concurrency 4), `ansible` (concurrency 1, for provisioning)

---

## Settings Tabs

`profile` | `security` | `billing` | `notifications`

Profile fields: `first_name`, `last_name`, `phone`, `timezone`
Notification toggles: `notification_order_updates`, `notification_product_updates`, `notification_security_alerts`

---

## Custom Lab Form Fields

- `lab_objective` (dropdown: Certification, Enterprise Validation, Security, MSP, PoC)
- `estimated_node_count` (slider 1–120)
- `specific_technologies` (multi-select: Cisco, Juniper, Arista, Palo Alto, Fortinet, Nokia, VMware, Linux)
- `team_size` (optional number)
- `estimated_duration` (2 weeks / 1 month / 2 months / 3+ months)
- `additional_requirements` (textarea)
- `attachment_files` (up to 5, metadata only: name, size_bytes, mime_type)

Submits to: `POST /api/v1/support/custom-lab-requests` → creates a support ticket

---

## Support Ticket Statuses

`OPEN` → `IN_PROGRESS` → `SUPPORT_PENDING` → `PENDING_CUSTOMER` → `RESOLVED` → `CLOSED`

Priorities: `LOW`, `MEDIUM`, `HIGH`, `URGENT`

Sender roles in chat: `CUSTOMER`, `L1_SUPPORT`, `L2_SUPPORT`, `ADMIN`

---

## Docker Services

```
backend          Django + DRF
celery_worker    Celery worker
celery_beat      Celery scheduler
frontend         Next.js dev server
postgres         PostgreSQL
redis            Redis (broker + cache)
```

---

## Dev Commands

```bash
# Backend tests
cd backend && pytest
pytest apps/cloud_instances/
pytest -k "test_upgrade"

# Linting
ruff check . && ruff format .

# Frontend
cd frontend && npm run dev
npm run build && npm run lint
```

---

## Known Hardcoded / Stub Areas (from code review)

- Knowledge base articles in `/support` are static arrays hardcoded in the page component — not CMS-driven
- Video guide items also hardcoded, all linked to `/orders/history` as placeholder hrefs
- Bookmark icon in marketplace has no backend wiring
- `TIMEZONE_OPTIONS` in settings is a hardcoded list of 8 timezones only
