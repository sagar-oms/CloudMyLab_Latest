# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

CloudMyLab is a cloud lab provisioning platform. Users browse a marketplace, place orders for virtual/cloud labs, and the system provisions them via Ansible/AWX. It includes billing (Stripe), notifications, and an admin panel.

## Stack

- **Backend**: Django 5 + Django REST Framework, Celery (worker + beat), PostgreSQL, Redis
- **Frontend**: Next.js 14 (App Router), React Query, React Hook Form, Zod, Tailwind CSS, Axios
- **Provisioning**: AWX or direct Ansible (configurable); mock mode available
- **Infrastructure**: Docker Compose for local dev

## Commands

### Docker (primary dev workflow)
```bash
docker-compose up                        # Start all services
docker-compose up backend celery_worker  # Start subset
docker-compose logs -f backend           # Follow logs
```

### Backend (run inside container or with venv)
```bash
cd backend
python manage.py migrate
python manage.py runserver 0.0.0.0:8000
python manage.py shell

# Tests (from /backend directory)
pytest                                   # All tests
pytest apps/cloud_instances/             # Single app
pytest apps/cloud_instances/tests/test_admin_phase4.py  # Single file
pytest -m "not slow"                     # Exclude slow tests
pytest -k "test_upgrade"                 # Filter by name

# Linting
ruff check .
ruff format .
```

### Frontend (from /frontend)
```bash
npm run dev      # Dev server on port 3000
npm run build    # Production build
npm run lint     # ESLint via Next.js
```

## Architecture

### Backend (`backend/`)

- `config/` — Django settings (base/development/production), URLs, Celery config
- `apps/` — Django apps:
  - `core` — shared utilities
  - `accounts` — user auth (JWT)
  - `products` — lab product catalog
  - `orders` — order lifecycle and provisioning orchestration
  - `billing` — Stripe integration
  - `cloud_instances` — cloud instance plans, flavors, marketplace, upgrades
  - `awx` — AWX API integration
  - `notifications` — user notifications
  - `audit` — audit logging
  - `qa`, `support` — QA templates and support tickets

API is versioned at `/api/v1/`. OpenAPI docs available at `/api/v1/` (Swagger) and `/api/v1/redoc/`.

**Celery**: 8 scheduled beat tasks defined in `config/celery.py`. Two queues: `default` (concurrency 4) and `ansible` (concurrency 1, for provisioning).

**Settings**: Use `DJANGO_SETTINGS_MODULE=config.settings.development` for tests and local dev. Key env vars: `DATABASE_URL`, `REDIS_URL`, `CELERY_BROKER_URL`.

### Frontend (`frontend/`)

Next.js 14 App Router. Routes:
- `/` — landing/home
- `/marketplace` — browse lab products
- `/dashboard`, `/orders`, `/cloud-instances`, `/settings`, `/support` — user area
- `/admin/*` — admin panel (orders, labs, stripe, watchdog, queue, health, logs, qa-templates, cloud-instances)
- `/auth/*` — login, register, verify-email, forgot-password, staff-login

API calls go through `frontend/lib/` (e.g., `cloudInstances.ts`). Auth uses JWT stored client-side; `staff-login` provides admin access.

### Automation (`automation/`)

Ansible roles organized under `automation/projects/`:
- `virtual-labs` — VM provisioning roles
- `physical-labs` — bare-metal
- `cloud-edge-labs` — cloud/edge

### Utility Scripts (`scripts/`)

Shell scripts for common admin tasks: trigger provisioning/destruction, manage users/orders, run Stripe webhook listener locally.
