# CloudMyLab — Agent Instructions (AGENTS.md)

This file is read by all AI coding agents (Codex, Gemini, Claude Code).
Follow every instruction here without exception.
Do not invent conventions not listed here.
When in doubt, re-read this file before writing any code.

---

## 0. What Is CloudMyLab

CloudMyLab is a **Lab-as-a-Service (LaaS) SaaS platform**. Customers book
time-slots for network/IT labs, pay via Stripe, and receive a fully provisioned
and QA-verified lab. Support staff verify the lab works before the customer
ever gets access.

The platform orchestrates EVE-NG, OpenStack, and Inuvika via AWX (Ansible Tower).
**Django never talks to EVE-NG, OpenStack, or Inuvika directly. Ever.**

Full specification: `docs/project-plan.md` — read this before implementing any feature.
AWX contract: Section 9 of this file + `awx/README.md`.

---

## 1. Session Start Checklist — Do This Before Writing Any Code

Every session, without exception, must begin with these steps in order:

```
Step 1. Read this file (AGENTS.md) fully
Step 2. Read PROGRESS.md — understand what week you are on and what is done
Step 3. Read the latest entry in SESSION_LOG.md — understand what the last agent left
Step 4. Skim docs/decisions/ — read any ADR relevant to your task
Step 5. Read the relevant week section in docs/project-plan.md
Step 6. Run: docker compose up -d
Step 7. Run: docker compose exec backend pytest          (must be green before you start)
Step 8. Run: docker compose exec backend ruff check .   (must be clean before you start)
```

If tests are failing when you arrive, fix them BEFORE adding any new code.
Never start implementing without completing steps 1-5.
If you do not understand what the last session left incomplete, read SESSION_LOG.md again.

---

## 2. Session End Checklist — Do This Before Ending Any Session

Every session, without exception, must end with these steps:

```
Step 1. Run: docker compose exec backend pytest --cov=apps   (must pass)
Step 2. Run: docker compose exec backend ruff check .        (must be clean)
Step 3. Run: cd frontend && npx tsc --noEmit                 (only if frontend was touched)
Step 4. Update PROGRESS.md:
          - Mark completed tasks ✅
          - Mark partial tasks 🔄 with a one-line note
          - Add new known issues to the Known Issues section
          - Add plan deviations to the Deviations section
          - Update the Quick Status Snapshot table at the top
Step 5. Create a new SESSION_LOG.md file for each session and add detailed sessions logs in it. Exact commands that should be run for validation and add validation command terminal outputs along with proofs.
Step 6. If you made a significant architectural decision, write an ADR in docs/decisions/
          using the template at docs/decisions/ADR-000-template.md
Step 7. Commit: git add -A && git commit -m "[<app>] <what was done>"
```

Leaving a session without updating PROGRESS.md and SESSION_LOG.md means the next
agent will waste the first 30 minutes re-discovering what you already figured out.
This is the most common cause of duplicated or inconsistent work across sessions.

---

## 3. How to Run the Project

```bash
# Start all services (backend, frontend, db, redis, celery worker, celery beat)
docker compose up

# Run in background
docker compose up -d

# Apply migrations
docker compose exec backend python manage.py migrate

# Seed dev data (products, QA templates, test users)
docker compose exec backend python manage.py seed_dev

# Run all backend tests
docker compose exec backend pytest

# Run tests for one app
docker compose exec backend pytest apps/orders/

# Run a specific test file
docker compose exec backend pytest apps/orders/tests/test_state_machine.py -v

# Run with coverage report
docker compose exec backend pytest --cov=apps --cov-report=term-missing

# Lint (must pass before committing)
docker compose exec backend ruff check .
docker compose exec backend ruff check . --fix

# Django shell
docker compose exec backend python manage.py shell_plus

# Create superuser
docker compose exec backend python manage.py createsuperuser

# Frontend type check
cd frontend && npx tsc --noEmit

# Frontend lint
cd frontend && npm run lint
```

---

## 4. Repository Layout

```
/cloudmylab
├── AGENTS.md                     ← this file
├── CLAUDE.md                     ← symlink / copy of AGENTS.md for Claude Code
├── docker-compose.yml
├── docker-compose.prod.yml
├── .env.example
├── .env                          ← never commit this
├── docs/
│   └── project-plan.md           ← full specification — read before every feature
├── backend/
│   ├── manage.py
│   ├── config/
│   │   ├── settings/
│   │   │   ├── base.py
│   │   │   ├── development.py
│   │   │   └── production.py
│   │   ├── urls.py
│   │   └── celery.py
│   ├── apps/
│   │   ├── accounts/             # User, auth, JWT, permissions
│   │   ├── products/             # Product, QAChecklistTemplate
│   │   ├── orders/               # Order, OrderItem, state machine
│   │   ├── billing/              # Stripe, webhooks, extensions
│   │   ├── qa/                   # QAChecklistItem, QA workflow
│   │   ├── awx/                  # AWXJob, AWXService, AWX webhook
│   │   ├── notifications/        # Email tasks
│   │   └── audit/                # AuditLog, write_audit()
│   ├── requirements/
│   │   ├── base.txt
│   │   ├── development.txt
│   │   └── production.txt
│   └── Dockerfile
├── frontend/
│   ├── app/
│   │   ├── (auth)/
│   │   ├── (customer)/
│   │   └── (admin)/
│   ├── components/
│   ├── lib/
│   │   ├── api.ts                # ALL API calls go through here
│   │   ├── auth.ts
│   │   └── types.ts              # TypeScript types mirroring Django models
│   └── next.config.js
└── awx/                          # Ansible playbooks — do not modify without reading awx/README.md
    ├── provision.yml
    ├── destroy.yml
    └── roles/
```

---

## 5. Backend Conventions (Python / Django)

### Python version and style
- Python 3.12+, Django 5.x, DRF 3.15+
- Type hints on **every** function and method — no exceptions
- `ruff` for linting. Config in `pyproject.toml`. Must pass before any commit.
- Follow PEP 8. Max line length: 100.

### Naming
| Thing | Convention | Example |
|---|---|---|
| Models | PascalCase | `OrderStateHistory` |
| Variables, functions | snake_case | `get_order_by_id` |
| Constants | UPPER_SNAKE_CASE | `MAX_EXTENSION_DAYS` |
| URL names | kebab-case | `order-detail` |
| Test functions | `test_<behaviour>_<condition>` | `test_transition_fails_when_cancelled` |

### All models must have
```python
id         = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
created_at = models.DateTimeField(auto_now_add=True)
updated_at = models.DateTimeField(auto_now=True)
```

### Datetime rule
Always `django.utils.timezone.now()`. NEVER `datetime.now()` or `datetime.utcnow()`.

### Money rule
Always `DecimalField(max_digits=10, decimal_places=2)`. NEVER `FloatField` for money.

### Credentials at rest
Use `EncryptedJSONField` from `django-encrypted-fields` for `lab_credentials`.
The encryption key is `FIELD_ENCRYPTION_KEY` in `.env`.

### Logging rule
```python
import structlog
logger = structlog.get_logger(__name__)
# then: logger.info("event", order_id=str(order.id), state=order.state)
```
NEVER use `print()`. NEVER use `logging.getLogger()`.

---

## 6. The State Machine — Most Critical Rule

**ALL order state transitions happen ONLY in:**
`backend/apps/orders/services/state_machine.py` — class `OrderStateMachine`

**NEVER transition state in:**
- Views
- Serializers
- Celery tasks (tasks call `OrderStateMachine`, they don't set `.state` directly)
- Django signals (don't use signals for state at all)
- The `billing` app
- The `awx` app
- The `qa` app

Every call to `OrderStateMachine.transition()` must:
1. Validate the guard condition — raise `InvalidStateTransitionError` if it fails
2. Update `Order.state`
3. Write a row to `OrderStateHistory`
4. Call `write_audit()` from `apps.audit.helpers`

The canonical happy path:
```
PENDING_PAYMENT → PAYMENT_CONFIRMED → PROVISIONING_SCHEDULED →
PROVISIONING → PROVISIONING_COMPLETE → SUPPORT_QA →
READY_FOR_DELIVERY → ACTIVE → DESTROYED
```

QA failure loop: `SUPPORT_QA → QA_FAILED → SUPPORT_QA → READY_FOR_DELIVERY`

Full guard table: `docs/project-plan.md` section 3.5.

---

## 7. Services Pattern — How to Structure Logic

```
View / Webhook handler
  └── calls service method (apps/<app>/services.py)
        └── calls OrderStateMachine (for state changes)
        └── calls AWXService (for AWX jobs)
        └── calls write_audit() (for audit log)
        └── enqueues Celery task (for async work)
```

- Views are thin: validate input → call service → return response
- Tasks are thin: call service method → handle exception → log result
- AWX is ONLY ever called via `apps.awx.services.AWXService`
- Stripe is ONLY ever called via `apps.billing.stripe_service.StripeService`

---

## 8. App Responsibility Boundaries

| App | Owns | Never crosses into |
|-----|------|--------------------|
| `accounts` | User, JWT, permissions | Order logic |
| `products` | Product, QAChecklistTemplate | Order creation |
| `orders` | Order, OrderItem, OrderStateHistory, **state machine** | AWX, Stripe, QA item status |
| `billing` | Stripe sessions, StripeWebhookLog | State transitions (uses state machine) |
| `qa` | QAChecklistItem, QA pass/fail/resolve | State transitions (uses state machine) |
| `awx` | AWXJob, AWXWebhookLog, AWXService, AWX webhook | State transitions (uses state machine) |
| `notifications` | Email sending, Celery email tasks | State transitions |
| `audit` | AuditLog, `write_audit()` helper | Business logic |

Cross-app calls are only through service method calls — never direct model queries across apps.

---

## 9. AWX Integration Contract

### Django → AWX (provision)
`AWXService.launch_provision_job(order_item)` POSTs to AWX job template.

`extra_vars` sent to AWX:
```json
{
  "order_item_id": "<uuid>",
  "username": "jdoe",
  "email": "jdoe@example.com",
  "lab_name": "cice_ei_bgp",
  "new_password": "<generated-secure-password>",
  "duration_days": 3,
  "start_time": "2026-03-10T15:00:00Z",
  "end_time":   "2026-03-13T15:00:00Z",
  "callback_url":    "<settings.AWX_CALLBACK_URL>",
  "callback_secret": "<settings.AWX_CALLBACK_SECRET>"
}
```

### AWX → Django (provision success callback)
`POST /api/v1/webhooks/awx` — header `X-AWX-Token: <secret>`
```json
{
  "order_item_id": "<uuid>",
  "awx_job_id": 1234,
  "job_type": "provision",
  "status": "success",
  "lab_access_url": "http://eveng.host/#/labs/<lab-uuid>",
  "vdi_session_url": "https://inuvika.host/ovd/client/start?login=jdoe",
  "lab_credentials": {
    "eveng_username": "jdoe",
    "eveng_password": "generated_password",
    "eveng_lab_url":  "http://eveng.host/#/labs/<lab-uuid>",
    "vdi_session_url": "https://inuvika.host/ovd/client/start?login=jdoe",
    "jumphost_ip": "172.16.14.x"
  },
  "infrastructure": {
    "vm_id":        "<openstack-vm-uuid>",
    "vm_ip":        "172.16.14.x",
    "shared_vm_ip": "172.16.14.y",
    "network_id":   "<uuid>",
    "router_id":    "<uuid>"
  },
  "steps_completed": {
    "eveng_user": {"status": "success", "message": "User jdoe created on EVE-NG"},
    "eveng_lab":  {"status": "success", "message": "Lab uploaded", "lab_uuid": "...", "lab_url": "..."},
    "openstack":  {"status": "success", "message": "VM provisioned", "vm_id": "...", "vm_ip": "..."},
    "inuvika":    {"status": "success", "message": "VDI tenant provisioned", "vdi_session_url": "..."}
  },
  "error_message": "",
  "failure_step": ""
}
```

### AWX → Django (failure callback)
```json
{
  "order_item_id": "<uuid>",
  "awx_job_id": 1234,
  "job_type": "provision",
  "status": "failure",
  "steps_completed": {
    "eveng_user": {"status": "success", "message": "..."},
    "eveng_lab":  {"status": "success", "message": "..."},
    "openstack":  {"status": "failed",  "message": "VM boot timeout after 600s"},
    "inuvika":    {}
  },
  "error_message": "OpenStack VM boot timeout after 600s",
  "failure_step": "openstack"
}
```

### Django → AWX (destroy)
`extra_vars` for destroy job (these come from `OrderItem` fields stored at provision time):
```json
{
  "order_item_id": "<uuid>",
  "username":   "jdoe",
  "lab_name":   "cice_ei_bgp",
  "vm_id":      "<openstack-vm-uuid>",
  "network_id": "<openstack-network-uuid>",
  "router_id":  "<openstack-router-uuid>",
  "callback_url":    "<settings.AWX_CALLBACK_URL>",
  "callback_secret": "<settings.AWX_CALLBACK_SECRET>"
}
```

### What Django stores from the provision callback
On success, store these on `OrderItem`:
- `lab_access_url` ← `callback.lab_access_url`
- `lab_credentials` ← `callback.lab_credentials` (encrypted with EncryptedJSONField)
- `vm_id`      ← `callback.infrastructure.vm_id`
- `network_id` ← `callback.infrastructure.network_id`
- `router_id`  ← `callback.infrastructure.router_id`

The `steps_completed` dict is stored on `AWXJob.callback_payload`.
When QA checklist is initialised on `SUPPORT_QA` entry, read `steps_completed`
to pre-flag any steps that failed.

---

## 10. Testing Standards

### Rule: test before you consider a feature done
A feature is not done until it has passing tests. No exceptions.

### Backend test structure
```
apps/<app>/tests/
  __init__.py
  factories.py           # factory_boy factories for all models in this app
  test_models.py         # model method tests (if any)
  test_state_machine.py  # (orders app only) one test per transition
  test_views.py          # one TestCase class per endpoint group
  test_services.py       # service layer unit tests
  test_tasks.py          # celery task tests
  test_<webhook>.py      # webhook handler tests (billing, awx)
```

### Factory pattern — follow exactly
```python
# apps/orders/tests/factories.py
import factory
from factory.django import DjangoModelFactory
from apps.orders.models import Order, OrderState

class OrderFactory(DjangoModelFactory):
    class Meta:
        model = Order

    customer   = factory.SubFactory("apps.accounts.tests.factories.UserFactory")
    state      = OrderState.PENDING_PAYMENT
    total_amount_usd = factory.Faker("pydecimal", left_digits=4, right_digits=2, positive=True)
```

### AWX mock pattern — follow exactly
```python
import responses as responses_lib

@responses_lib.activate
def test_launch_provision_job_creates_awx_job_record(order_item):
    responses_lib.add(
        responses_lib.POST,
        "https://awx.test/api/v2/job_templates/1/launch/",
        json={"job": 1234},
        status=201,
    )
    from apps.awx.services import AWXService
    job = AWXService().launch_provision_job(order_item)
    assert job.awx_job_id == 1234
```

### State machine test pattern — follow exactly
```python
def test_transition_to_cancelled_fails_when_already_destroyed(destroyed_order):
    with pytest.raises(InvalidStateTransitionError):
        OrderStateMachine(destroyed_order).transition(OrderState.CANCELLED)

def test_transition_to_support_qa_initialises_checklist(provisioning_complete_order):
    OrderStateMachine(provisioning_complete_order).transition(OrderState.SUPPORT_QA)
    assert QAChecklistItem.objects.filter(order=provisioning_complete_order).count() > 0
```

### Never do this in tests
```python
# ❌ BAD — raw model creation
order = Order.objects.create(customer=user, state="pending_payment")

# ✅ GOOD — use factories
order = OrderFactory(state=OrderState.PENDING_PAYMENT)
```

---

## 11. Environment Variables

See `.env.example` for the full list. All settings read from environment via `python-decouple`.

Variables that MUST exist before `docker compose up` works:
```
SECRET_KEY
DATABASE_URL
REDIS_URL
FIELD_ENCRYPTION_KEY
```

For development, Stripe and AWX can be mocked:
```
STRIPE_MOCK_MODE=true
AWX_MOCK_MODE=true
```

Generate `FIELD_ENCRYPTION_KEY`:
```bash
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

---

## 12. Git & Commit Conventions

```
Branch:  feature/w<week>-<description>     e.g. feature/w2-auth
Commit:  [<app>] <short description>       e.g. [orders] add state machine SUPPORT_QA guard
Hotfix:  fix/<description>                 e.g. fix/awx-callback-idempotency
```

Before every commit:
```bash
docker compose exec backend ruff check .
docker compose exec backend pytest
```

Never commit: `.env`, `*.pyc`, `node_modules/`, `__pycache__/`, secrets of any kind.

---

## 13. Hard Rules — Never Break These

```
❌ Never use datetime.now() — use django.utils.timezone.now()
❌ Never use float for money — use Decimal
❌ Never use print() — use structlog
❌ Never put business logic in views or serializers
❌ Never call AWX or Stripe directly from views or tasks
❌ Never change Order.state outside of OrderStateMachine
❌ Never hardcode QA checklist items — use QAChecklistTemplate
❌ Never make real HTTP calls in tests
❌ Never store credentials in plain text — use EncryptedJSONField
❌ Never use `any` type in TypeScript
❌ Never commit .env files
❌ Never use Django signals for state transitions
```

---

## 14. When Stuck

1. Read `docs/project-plan.md` section for the feature you're building.
2. Check state machine guard table: plan section 3.5.
3. Check app responsibility table: section 8 of this file.
4. AWX questions: read `awx/README.md` and section 9 of this file.
5. If a test is failing, check factories first — wrong initial state is the most common cause.
