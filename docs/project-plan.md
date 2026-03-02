# CloudMyLab — Full Stack Project Plan
**Solo Developer · Build From Scratch · Django + Next.js + PostgreSQL + AWX**
*Version 3.0 — Coding-Agent Ready*

---

## 0. Agent Context (Read This First)

This document is the single source of truth for implementing CloudMyLab. When in doubt, refer back here. Do not invent conventions not described in this document.

### Coding conventions

- **Python**: Django 5.x, DRF 3.15+, Python 3.12+. Use type hints everywhere. Follow PEP 8. Use `ruff` for linting.
- **JavaScript**: Next.js 14 App Router, TypeScript strict mode, Tailwind CSS, shadcn/ui components.
- **Never** put business logic in views or serializers. All state transitions live in `services/` only.
- **Never** call AWX directly from a view or Celery task. Always go through `AWXService`.
- **Never** hardcode checklist items. They come from `QAChecklistTemplate` records.
- **Never** use Django signals for state transitions. All transitions are explicit method calls.
- **All datetimes** are UTC, stored as `DateTimeField` with timezone-aware values. Use `django.utils.timezone.now()`, never `datetime.now()`.
- **All IDs** are UUIDs (`uuid4`). Use `UUIDField(primary_key=True, default=uuid.uuid4, editable=False)`.
- **All monetary values** are `DecimalField(max_digits=10, decimal_places=2)`. Never use floats for money.

### How to run the project

```bash
# Start everything
docker compose up

# Run migrations
docker compose exec backend python manage.py migrate

# Run tests
docker compose exec backend pytest

# Seed dev data
docker compose exec backend python manage.py seed_dev

# Django shell
docker compose exec backend python manage.py shell_plus
```

### Testing rules

- Use `pytest-django` with `factory_boy` for fixtures.
- Mock AWX with `responses` library — never make real AWX calls in tests.
- Mock Stripe with `stripe-mock` or `responses`.
- Every state transition must have a test: happy path + all guard violations.
- Place tests in `tests/` at app level: `apps/orders/tests/test_state_machine.py`.

---

## 1. What We're Building

CloudMyLab is a **Lab-as-a-Service (LaaS) SaaS platform**. Customers book time-slots for pre-built network/IT labs, pay via Stripe, and get access to a fully provisioned and quality-verified lab environment.

**The core differentiator:** Support staff QA-verify the lab physically works *after* it is provisioned and *before* the customer ever receives access. Customers are never delivered a broken lab.

### The Four Components

| Component | Tech | Role |
|-----------|------|------|
| Frontend | Next.js 14 (App Router) + TypeScript | Customer dashboard + Staff admin portal |
| Backend | Django 5 + DRF | API, state machine, auth, billing logic |
| Task Queue | Celery + Redis | Scheduling, webhooks, periodic processors |
| Orchestrator | AWX (Ansible Tower) | Lab provisioning & destruction via Ansible playbooks |

---

## 2. Architecture Overview

```
┌─────────────────────────────────────────────────┐
│                   FRONTEND                      │
│     Next.js — Customer Portal + Staff Admin     │
└──────────────────┬──────────────────────────────┘
                   │ REST API (JWT Bearer token)
┌──────────────────▼──────────────────────────────┐
│              DJANGO + DRF BACKEND               │
│   Auth · Orders · Billing · State Machine       │
│   Webhooks (Stripe + AWX) · Admin API           │
└───────┬───────────────┬────────────────┬────────┘
        │               │                │
┌───────▼──────┐ ┌──────▼──────┐ ┌──────▼────────┐
│  PostgreSQL  │ │    Redis    │ │    Celery     │
│  (Primary DB)│ │  (Broker +  │ │  Workers +   │
│              │ │   Cache)    │ │    Beat      │
└──────────────┘ └─────────────┘ └──────┬────────┘
                                        │ Launches AWX jobs
┌───────────────────────────────────────▼────────┐
│                AWX (Orchestrator)              │
│   Runs Ansible Playbooks (EVE-NG targets)      │
│   provision_lab · destroy_lab                  │
│   Callbacks → POST /api/v1/webhooks/awx        │
└────────────────────────────────────────────────┘
```

**Strict boundary rule:** Django never communicates with EVE-NG. AWX owns 100% of infrastructure execution. Django only calls AWX job templates via REST API and receives webhook callbacks from AWX when jobs complete.

---

## 3. State Machine (Complete Specification)

### 3.1 All Order States

```
PENDING_PAYMENT         Customer created order, awaiting payment
PAYMENT_CONFIRMED       Stripe confirmed payment
PROVISIONING_SCHEDULED  System scheduled provisioning job (waiting for trigger time)
PROVISIONING            AWX job is actively running
PROVISIONING_COMPLETE   AWX job succeeded, lab is up
SUPPORT_QA              Staff are verifying the lab works
QA_FAILED               Staff found an issue, manual fix in progress
READY_FOR_DELIVERY      All QA checks passed, ready to hand to customer
ACTIVE                  Customer has access to the lab
EXTENDED                Customer extended the lab duration (sub-state of active)
DESTROYED               Lab has been torn down (terminal)
FAILED                  Provisioning or critical error occurred (terminal unless retried)
CANCELLED               Admin or system cancelled the order (terminal)
```

**Terminal states:** `DESTROYED`, `CANCELLED`. These can never transition to any other state.
**Retry-eligible state:** `FAILED` can transition back to `PROVISIONING_SCHEDULED` via admin retry.

### 3.2 Happy Path

```
PENDING_PAYMENT
  ↓  trigger: Stripe webhook (payment_intent.succeeded)
  ↓  guard:   event not already processed (idempotency check)
PAYMENT_CONFIRMED
  ↓  trigger: system auto (synchronous, within same transaction)
  ↓  guard:   none
PROVISIONING_SCHEDULED
  ↓  trigger: Celery Beat periodic task fires when now() >= provision_trigger_time
  ↓  guard:   order not already in PROVISIONING or beyond
PROVISIONING
  ↓  trigger: AWX webhook callback (status=success)
  ↓  guard:   AWX job ID matches stored awx_job_id, not duplicate
PROVISIONING_COMPLETE
  ↓  trigger: system auto (synchronous, within same transaction)
  ↓  action:  initialize QA checklist from product template, notify staff via email
SUPPORT_QA
  ↓  trigger: staff marks all required checklist items as passed
  ↓  guard:   all items with is_required=True have status=passed
READY_FOR_DELIVERY
  ↓  trigger: staff clicks "Deliver to Customer" (POST /admin/orders/{id}/deliver)
  ↓  guard:   order is in READY_FOR_DELIVERY state
  ↓  action:  set delivered_by, delivered_at; email customer lab_access_url + credentials
ACTIVE
  ↓  trigger: Celery scheduled task fires at end_time
  ↓  action:  launch AWX destroy job
  ↓  AWX callback success
DESTROYED
```

### 3.3 QA Failure Loop

```
SUPPORT_QA
  ↓  trigger: staff marks any checklist item as failed
  ↓  action:  record failure_reason, notify other staff
QA_FAILED
  ↓  trigger: staff marks the failed item as resolved (after manual external fix)
  ↓  action:  reset that item to pending, keep other passed items as-is
SUPPORT_QA   ← re-enters QA; staff must re-verify only the reset items
  ↓  (when all items passed again)
READY_FOR_DELIVERY
```

### 3.4 Failure and Recovery Paths

```
PROVISIONING
  ↓  AWX webhook (status=failure)
  ↓  action: store error message, notify admin
FAILED
  ↓  admin: POST /admin/orders/{id}/retry-provisioning
  ↓  guard: order is in FAILED state
  ↓  action: create new AWXJob record, re-launch AWX
PROVISIONING_SCHEDULED  (then normal flow continues)

Any non-terminal state
  ↓  admin: POST /admin/orders/{id}/cancel (with reason)
  ↓  guard: state not in [DESTROYED, CANCELLED]
  ↓  action: if AWX job running, call AWX cancel API; launch destroy job if lab exists
CANCELLED
```

### 3.5 Guard Conditions (Full Table)

Every state transition must validate these guards BEFORE executing. Raise `InvalidStateTransitionError` if guard fails.

| Transition | Guard Conditions |
|------------|-----------------|
| → PAYMENT_CONFIRMED | Stripe event_id not in StripeWebhookLog |
| → PROVISIONING_SCHEDULED | Order is in PAYMENT_CONFIRMED |
| → PROVISIONING | Order is in PROVISIONING_SCHEDULED; AWX job launched successfully |
| → PROVISIONING_COMPLETE | AWX job_id matches; AWX callback not duplicate (check AWXWebhookLog) |
| → SUPPORT_QA | Order is in PROVISIONING_COMPLETE |
| → QA_FAILED | Order is in SUPPORT_QA; checklist item exists and is in pending/passed status |
| → READY_FOR_DELIVERY | Order is in SUPPORT_QA; ALL is_required checklist items have status=passed |
| → ACTIVE | Order is in READY_FOR_DELIVERY |
| → EXTENDED | Order is in ACTIVE or EXTENDED; extension payment confirmed |
| → DESTROYED | AWX destroy job callback received; order is in ACTIVE, EXTENDED, or CANCELLED |
| → FAILED | Order is in PROVISIONING |
| → CANCELLED | Order not in terminal state (DESTROYED, CANCELLED) |
| Retry → PROVISIONING_SCHEDULED | Order is in FAILED |

### 3.6 State Machine Implementation Pattern

```python
# apps/orders/services/state_machine.py
# ALL state transitions go through this class. No exceptions.

class OrderStateMachine:

    def __init__(self, order: Order, actor: User | None = None):
        self.order = order
        self.actor = actor  # who/what triggered this (user, system, stripe, awx)

    def transition(self, new_state: OrderState, **kwargs) -> Order:
        """
        Central method. Validates guard, executes transition,
        writes OrderStateHistory, writes AuditLog.
        Raises InvalidStateTransitionError on guard failure.
        """
        self._validate_guard(new_state, **kwargs)
        old_state = self.order.state
        self.order.state = new_state
        self._apply_side_effects(old_state, new_state, **kwargs)
        self.order.save(update_fields=["state", "updated_at"])
        self._write_history(old_state, new_state)
        self._write_audit(old_state, new_state, **kwargs)
        return self.order

    def _validate_guard(self, new_state, **kwargs):
        # Raises InvalidStateTransitionError if conditions not met
        ...

    def _apply_side_effects(self, old_state, new_state, **kwargs):
        # Non-transactional side effects: emails, QA init, etc.
        # These run AFTER the DB save. Use post-commit hooks for emails.
        ...
```

---

## 4. Data Models (Complete)

### 4.1 App: `accounts`

```python
class User(AbstractBaseUser, PermissionsMixin):
    id              = UUIDField(primary_key=True, default=uuid.uuid4)
    email           = EmailField(unique=True)
    first_name      = CharField(max_length=100)
    last_name       = CharField(max_length=100)
    phone           = CharField(max_length=30, blank=True)
    role            = CharField(choices=UserRole.choices, max_length=20)
    # UserRole: CUSTOMER, L1_SUPPORT, L2_SUPPORT, ADMIN
    email_verified  = BooleanField(default=False)
    is_active       = BooleanField(default=True)
    is_staff        = BooleanField(default=False)  # Django admin access
    created_at      = DateTimeField(auto_now_add=True)
    updated_at      = DateTimeField(auto_now=True)

class EmailVerificationToken(Model):
    id          = UUIDField(primary_key=True, default=uuid.uuid4)
    user        = OneToOneField(User, on_delete=CASCADE)
    token       = CharField(max_length=64, unique=True)  # secrets.token_urlsafe(32)
    expires_at  = DateTimeField()  # now + 24 hours
    used_at     = DateTimeField(null=True, blank=True)
```

### 4.2 App: `products`

```python
class Product(Model):
    id                          = UUIDField(primary_key=True, default=uuid.uuid4)
    name                        = CharField(max_length=200)
    description                 = TextField(blank=True)
    product_type                = CharField(max_length=100)  # e.g. "network_lab", "cloud_lab"
    per_day_cost_usd            = DecimalField(max_digits=10, decimal_places=2)
    default_duration_days       = PositiveIntegerField(default=1)
    max_duration_days           = PositiveIntegerField(default=14)
    is_active                   = BooleanField(default=True)
    awx_provision_template_id   = PositiveIntegerField()  # AWX job template ID
    awx_destroy_template_id     = PositiveIntegerField()  # AWX job template ID
    resource_metadata           = JSONField(default=dict)
    # resource_metadata is passed as extra_vars to AWX.
    # Example: {"lab_type": "cisco_ccie", "node_count": 5}
    created_at                  = DateTimeField(auto_now_add=True)
    updated_at                  = DateTimeField(auto_now=True)

class QAChecklistTemplate(Model):
    """
    Defines the QA checklist for a product.
    When an order enters SUPPORT_QA, QAChecklistItem records
    are created from these templates for that product.
    """
    id              = UUIDField(primary_key=True, default=uuid.uuid4)
    product         = ForeignKey(Product, on_delete=CASCADE, related_name="qa_templates")
    checklist_key   = CharField(max_length=100)
    # e.g. "verify_awx_job_output", "verify_lab_accessible", "verify_lab_login"
    label           = CharField(max_length=255)
    description     = TextField(blank=True)  # guidance for support staff
    is_required     = BooleanField(default=True)
    order           = PositiveIntegerField(default=0)  # display order

    class Meta:
        unique_together = [("product", "checklist_key")]
        ordering = ["order"]
```

### 4.3 App: `orders`

```python
class Order(Model):
    id                      = UUIDField(primary_key=True, default=uuid.uuid4)
    customer                = ForeignKey(User, on_delete=PROTECT, related_name="orders")
    state                   = CharField(choices=OrderState.choices, max_length=30,
                                        default=OrderState.PENDING_PAYMENT)
    # Billing
    stripe_session_id       = CharField(max_length=200, null=True, blank=True)
    stripe_payment_intent_id= CharField(max_length=200, null=True, blank=True, db_index=True)
    total_amount_usd        = DecimalField(max_digits=10, decimal_places=2, default=Decimal("0"))
    payment_confirmed_at    = DateTimeField(null=True, blank=True)
    # Delivery
    delivered_by            = ForeignKey(User, null=True, blank=True, on_delete=SET_NULL,
                                         related_name="delivered_orders")
    delivered_at            = DateTimeField(null=True, blank=True)
    # Cancellation / Failure
    cancellation_reason     = TextField(blank=True)
    created_at              = DateTimeField(auto_now_add=True)
    updated_at              = DateTimeField(auto_now=True)

    # NOTE: No approved_by/approved_at fields — the new flow has no manual approval step.
    # QA verification is tracked via QAChecklistItem. Delivery is tracked via delivered_by/at.

class OrderItem(Model):
    id                      = UUIDField(primary_key=True, default=uuid.uuid4)
    order                   = ForeignKey(Order, on_delete=CASCADE, related_name="items")
    product                 = ForeignKey(Product, on_delete=PROTECT)
    start_time              = DateTimeField()
    end_time                = DateTimeField()  # computed: start_time + duration_days
    duration_days           = PositiveIntegerField()
    provision_trigger_time  = DateTimeField()  # computed: start_time - PROVISIONING_LEAD_TIME
    unit_price_usd          = DecimalField(max_digits=10, decimal_places=2)
    # computed: per_day_cost_usd * duration_days, snapshotted at order creation
    state                   = CharField(choices=OrderState.choices, max_length=30)
    # AWX
    current_awx_job         = ForeignKey("awx.AWXJob", null=True, blank=True,
                                          on_delete=SET_NULL, related_name="+")
    provisioning_error      = TextField(blank=True)
    failure_step            = CharField(max_length=50, blank=True)
    # Which AWX step failed: eveng_user | eveng_lab | openstack | inuvika

    # Lab access — populated from AWX success callback
    lab_access_url          = CharField(max_length=500, blank=True)
    # Lab credentials — encrypted at rest using django-encrypted-fields
    # Stores: {eveng_username, eveng_password, eveng_lab_url,
    #          vdi_session_url, jumphost_ip}
    lab_credentials         = EncryptedJSONField(null=True, blank=True)

    # OpenStack resource IDs — stored at provision time, required for destroy job
    # These are passed back to AWX as extra_vars when launching the destroy job
    vm_id                   = CharField(max_length=100, blank=True)
    network_id              = CharField(max_length=100, blank=True)
    router_id               = CharField(max_length=100, blank=True)
    vm_ip                   = CharField(max_length=50, blank=True)

    created_at              = DateTimeField(auto_now_add=True)
    updated_at              = DateTimeField(auto_now=True)

class OrderStateHistory(Model):
    """
    Immutable append-only record of every state transition.
    Never update or delete rows in this table.
    """
    id              = UUIDField(primary_key=True, default=uuid.uuid4)
    order           = ForeignKey(Order, on_delete=CASCADE, related_name="state_history")
    from_state      = CharField(max_length=30, blank=True)  # blank for initial state
    to_state        = CharField(max_length=30)
    triggered_by    = CharField(max_length=20)
    # ENUM: customer, staff, system, stripe, awx
    actor           = ForeignKey(User, null=True, blank=True, on_delete=SET_NULL)
    notes           = TextField(blank=True)
    created_at      = DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]

class OrderExtension(Model):
    id                          = UUIDField(primary_key=True, default=uuid.uuid4)
    order                       = ForeignKey(Order, on_delete=CASCADE, related_name="extensions")
    extension_days              = PositiveIntegerField()
    cost_usd                    = DecimalField(max_digits=10, decimal_places=2)
    stripe_session_id           = CharField(max_length=200)
    stripe_payment_intent_id    = CharField(max_length=200, null=True, blank=True, db_index=True)
    paid_at                     = DateTimeField(null=True, blank=True)
    created_at                  = DateTimeField(auto_now_add=True)
```

### 4.4 App: `qa`

```python
class QAChecklistItem(Model):
    """
    Per-order QA checklist. Created from QAChecklistTemplate
    when order transitions to SUPPORT_QA.
    """
    id              = UUIDField(primary_key=True, default=uuid.uuid4)
    order           = ForeignKey("orders.Order", on_delete=CASCADE, related_name="qa_items")
    checklist_key   = CharField(max_length=100)
    label           = CharField(max_length=255)
    description     = TextField(blank=True)
    is_required     = BooleanField(default=True)
    display_order   = PositiveIntegerField(default=0)
    status          = CharField(choices=QAItemStatus.choices, max_length=20,
                                default=QAItemStatus.PENDING)
    # QAItemStatus: PENDING, PASSED, FAILED, RESOLVED
    # RESOLVED means: was FAILED, issue fixed externally, reset for re-check
    checked_by      = ForeignKey("accounts.User", null=True, blank=True,
                                  on_delete=SET_NULL, related_name="qa_checks")
    checked_at      = DateTimeField(null=True, blank=True)
    notes           = TextField(blank=True)
    failure_reason  = TextField(blank=True)

    class Meta:
        ordering = ["display_order"]
        unique_together = [("order", "checklist_key")]
```

### 4.5 App: `awx`

```python
class AWXJob(Model):
    id              = UUIDField(primary_key=True, default=uuid.uuid4)
    order_item      = ForeignKey("orders.OrderItem", on_delete=CASCADE, related_name="awx_jobs")
    awx_job_id      = PositiveIntegerField(db_index=True)  # AWX's internal job ID
    job_type        = CharField(choices=AWXJobType.choices, max_length=20)
    # AWXJobType: PROVISION, DESTROY
    status          = CharField(choices=AWXJobStatus.choices, max_length=20,
                                default=AWXJobStatus.PENDING)
    # AWXJobStatus: PENDING, RUNNING, SUCCESS, FAILURE
    launched_at     = DateTimeField(auto_now_add=True)
    completed_at    = DateTimeField(null=True, blank=True)
    launch_payload  = JSONField(default=dict)  # what we sent to AWX
    callback_payload= JSONField(default=dict)  # what AWX sent back
    failure_step    = CharField(max_length=50, blank=True)
    error_message   = TextField(blank=True)

class AWXWebhookLog(Model):
    """
    Idempotency log for AWX callbacks.
    Before processing any AWX callback, check this table.
    """
    awx_job_id      = PositiveIntegerField(unique=True)
    order_item_id   = UUIDField()
    received_at     = DateTimeField(auto_now_add=True)
    status          = CharField(max_length=20)
```

### 4.6 App: `billing`

```python
class StripeWebhookLog(Model):
    """
    Idempotency log for Stripe events.
    Before processing any Stripe webhook, check this table.
    """
    stripe_event_id = CharField(max_length=200, unique=True, primary_key=True)
    event_type      = CharField(max_length=100)
    processed_at    = DateTimeField(auto_now_add=True)
    payload         = JSONField(default=dict)
```

### 4.7 App: `audit`

```python
class AuditLog(Model):
    """
    Append-only audit trail. Never update or delete rows.
    """
    id              = UUIDField(primary_key=True, default=uuid.uuid4)
    order           = ForeignKey("orders.Order", null=True, blank=True,
                                  on_delete=SET_NULL, related_name="audit_logs")
    actor           = ForeignKey("accounts.User", null=True, blank=True, on_delete=SET_NULL)
    event_type      = CharField(max_length=100, db_index=True)
    # Examples: order_created, state_transitioned, qa_item_passed,
    #           qa_item_failed, order_delivered, awx_job_launched, awx_callback_received
    triggered_by    = CharField(max_length=20)
    # ENUM: customer, staff, system, stripe, awx
    before_state    = CharField(max_length=30, blank=True)
    after_state     = CharField(max_length=30, blank=True)
    metadata        = JSONField(default=dict)  # extra context, varies by event_type
    created_at      = DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]
```

---

## 5. API Specification

### 5.1 URL Versioning

All endpoints prefixed with `/api/v1/`. Use DRF routers + custom actions. API versioning via URL prefix (not headers).

### 5.2 Authentication

```
JWT Bearer token in Authorization header: "Authorization: Bearer <access_token>"
Refresh token: HttpOnly cookie named "refresh_token"
Access token expiry: 15 minutes
Refresh token expiry: 7 days
```

### 5.3 Customer Endpoints

```
POST   /api/v1/auth/register
       Body: {email, password, first_name, last_name, phone}
       Returns: 201 {user_id, message: "Verification email sent"}

POST   /api/v1/auth/verify-email
       Body: {email, token}
       Returns: 200 {message: "Email verified"}

POST   /api/v1/auth/login
       Body: {email, password}
       Guard: role must be CUSTOMER (reject STAFF with 403)
       Returns: 200 {access_token, user: {id, email, role}}
       Side effect: sets refresh_token HttpOnly cookie

POST   /api/v1/auth/staff-login
       Body: {email, password}
       Guard: role must be in [L1_SUPPORT, L2_SUPPORT, ADMIN]
       Returns: 200 {access_token, user: {id, email, role}}

POST   /api/v1/auth/refresh
       Reads refresh_token from cookie
       Returns: 200 {access_token}

POST   /api/v1/auth/logout
       Clears refresh_token cookie
       Returns: 200

GET    /api/v1/profile
       Returns: current user's profile

GET    /api/v1/products
       Query: ?product_type=&page=&per_page=
       Returns: paginated list of active products

GET    /api/v1/products/{id}/schedule-slots
       Query: ?start_date=YYYY-MM-DD&duration_days=N
       Returns: available hourly slots within booking window
       Window: [now + PROVISIONING_LEAD_TIME, now + BOOKING_HORIZON_DAYS]

POST   /api/v1/orders
       Auth: CUSTOMER only
       Body: {items: [{product_id, start_time, duration_days}]}
       Validation:
         - start_time >= now + PROVISIONING_LEAD_TIME_MINUTES
         - start_time <= now + BOOKING_HORIZON_DAYS
         - product must be active
       Returns: 201 Order object
       State: PENDING_PAYMENT

GET    /api/v1/orders
       Auth: CUSTOMER (own orders only)
       Returns: paginated order list with current state

GET    /api/v1/orders/{id}
       Auth: CUSTOMER (own orders only)
       Returns: full order detail including state_history, qa_summary (status only, not items)

POST   /api/v1/checkout/apply-coupon
       Body: {order_id, coupon_code}
       Guard: order in PENDING_PAYMENT
       Returns: 200 {discount_amount, new_total}

POST   /api/v1/checkout/session
       Body: {order_id, success_url, cancel_url}
       Guard: order in PENDING_PAYMENT
       Returns: 201 {checkout_url, stripe_session_id}

POST   /api/v1/orders/{id}/extend
       Auth: CUSTOMER (own orders only)
       Body: {extension_days, success_url, cancel_url}
       Guard: order in [ACTIVE, EXTENDED]
       Returns: 201 {checkout_url, extension_id, cost_usd}

GET    /api/v1/notifications/expiry
       Query: ?within_hours=24
       Returns: list of ACTIVE orders expiring within given window
```

### 5.4 Webhook Endpoints

```
POST   /api/v1/webhooks/stripe
       Header: Stripe-Signature (required, validate with STRIPE_WEBHOOK_SECRET)
       Timestamp tolerance: 300 seconds
       Handles:
         payment_intent.succeeded (payment_scope=order)   → PAYMENT_CONFIRMED
         payment_intent.succeeded (payment_scope=extension) → extend order
         payment_intent.payment_failed                    → log only
       Idempotency: check StripeWebhookLog before processing
       Returns: 200 always (Stripe retries on non-200)

POST   /api/v1/webhooks/awx
       Header: X-AWX-Token (required, validate against AWX_CALLBACK_SECRET)
       Body: {order_item_id, awx_job_id, job_type, status, lab_access_url?,
              lab_credentials?, infrastructure?, steps_completed?,
              failure_step?, error_message?, output_summary?}
       Idempotency: check AWXWebhookLog before processing
       Handles:
         job_type=provision + status=success → PROVISIONING_COMPLETE → SUPPORT_QA
         job_type=provision + status=failure → FAILED
         job_type=destroy   + status=success → DESTROYED
         job_type=destroy   + status=failure → log error, alert admin
       Returns: 200 always (AWX retries on non-200)

GET    /api/v1/health
       Returns: 200 {status: "operational", db: "ok", redis: "ok"}

GET    /api/v1/integrations/status
       Returns: {
         stripe: {mode: "real|mock"},
         awx:    {launch_mode: "awx|mock", real_awx_ready: bool, base_url},
         scheduler: {provisioning_lead_time_minutes, booking_horizon_days}
       }
```

### 5.5 Staff/Admin Endpoints

```
GET    /api/v1/admin/orders/queue
       Auth: STAFF or ADMIN
       Query: ?state=SUPPORT_QA (default) | ALL | any valid state
       Returns: paginated orders with qa_progress summary, can_deliver flag

GET    /api/v1/admin/orders/{id}
       Auth: STAFF or ADMIN
       Returns: full order detail:
         - customer snapshot (email, name)
         - state_history (full)
         - qa_items (full checklist with status per item)
         - awx_jobs (summary list)
         - latest audit entries (last 20)

GET    /api/v1/admin/orders/{id}/awx-jobs
       Returns: all AWXJob records for this order's items, with payload/output

GET    /api/v1/admin/orders/{id}/audit
       Query: ?page=&per_page=
       Returns: full audit log for this order

POST   /api/v1/admin/orders/{id}/qa/complete-item
       Auth: STAFF or ADMIN
       Body: {checklist_key, notes?}
       Guard: order in [SUPPORT_QA]; item exists and is PENDING or RESOLVED
       Action: set item status=PASSED, checked_by, checked_at
       Side effect: if all required items now PASSED → auto-transition to READY_FOR_DELIVERY
       Returns: 200 {qa_progress, can_deliver, order_state}

POST   /api/v1/admin/orders/{id}/qa/fail-item
       Auth: STAFF or ADMIN
       Body: {checklist_key, failure_reason}
       Guard: order in [SUPPORT_QA]; item is PENDING or PASSED
       Action: set item status=FAILED; transition order to QA_FAILED; notify admin
       Returns: 200 {qa_item, order_state}

POST   /api/v1/admin/orders/{id}/qa/resolve-item
       Auth: STAFF or ADMIN
       Body: {checklist_key, notes?}
       Guard: order in [QA_FAILED]; item is FAILED
       Action: set item status=RESOLVED (resets for re-verification); transition order to SUPPORT_QA
       Returns: 200 {qa_item, order_state}

POST   /api/v1/admin/orders/{id}/deliver
       Auth: STAFF or ADMIN
       Guard: order in READY_FOR_DELIVERY
       Action: transition to ACTIVE; set delivered_by + delivered_at;
               email customer with lab_access_url + credentials
       Returns: 200 {order_state, delivered_at}

POST   /api/v1/admin/orders/{id}/retry-provisioning
       Auth: ADMIN only
       Guard: order in FAILED
       Action: create new AWXJob; launch provision job immediately;
               transition to PROVISIONING_SCHEDULED then PROVISIONING
       Returns: 200 {order_state, awx_job_id}

POST   /api/v1/admin/orders/{id}/cancel
       Auth: ADMIN only
       Body: {reason}
       Guard: order not in terminal state
       Action: cancel running AWX job if applicable;
               launch destroy AWX job if lab exists;
               transition to CANCELLED; store cancellation_reason
       Returns: 200 {order_state}

GET    /api/v1/admin/customers/{user_id}
       Auth: STAFF or ADMIN
       Returns: user profile + order history summary

GET    /api/v1/admin/integrations/awx-templates
       Auth: ADMIN only
       Returns: list of job templates fetched live from AWX API

GET    /api/v1/admin/logs/audit
       Auth: ADMIN only
       Query: ?event_type=&triggered_by=&from=&to=&page=
       Returns: paginated audit log across all orders
```

### 5.6 Dev/Test Endpoints (ENABLE_ADMIN_DEV_ENDPOINTS=true only)

```
POST   /api/v1/admin/dev/trigger-provisioning
       Query: ?order_id= (optional, else processes all due)
       Force-fires the provisioning scheduler immediately

POST   /api/v1/admin/dev/mock-awx-callback
       Body: {order_item_id, job_type, status}
       Simulate an AWX callback without real AWX

POST   /api/v1/admin/dev/trigger-destroy
       Query: ?order_id=
       Force-fires the destroy scheduler immediately
```

---

## 6. AWX Integration Specification

### 6.1 AWXService class

Location: `apps/awx/services.py`

```python
class AWXService:
    """
    All AWX communication goes through this class.
    Never import this in views — only in Celery tasks and
    the order state machine service.
    """

    def launch_provision_job(self, order_item: OrderItem) -> AWXJob:
        """
        POST to AWX /api/v2/job_templates/{template_id}/launch/
        Creates AWXJob record, transitions order_item state to PROVISIONING.
        Returns the created AWXJob.
        Raises AWXLaunchError on failure.
        """

    def launch_destroy_job(self, order_item: OrderItem) -> AWXJob:
        """
        POST to AWX /api/v2/job_templates/{template_id}/launch/
        for the product's destroy template.
        """

    def cancel_job(self, awx_job: AWXJob) -> bool:
        """
        POST to AWX /api/v2/jobs/{awx_job_id}/cancel/
        Used when order is cancelled mid-provisioning.
        Returns True if cancelled, False if already completed.
        """

    def get_job_templates(self) -> list[dict]:
        """
        GET /api/v2/job_templates/
        Used by admin integrations endpoint.
        """
```

### 6.2 AWX extra_vars payload (provision job)

```json
{
  "order_item_id": "<uuid>",
  "product_type": "cisco_ccie",
  "duration_days": 3,
  "start_time": "2026-03-10T15:00:00Z",
  "end_time": "2026-03-13T15:00:00Z",
  "callback_url": "https://api.cloudmylab.com/api/v1/webhooks/awx",
  "callback_secret": "<AWX_CALLBACK_SECRET>",
  "<any keys from product.resource_metadata>": "..."
}
```

### 6.3 AWX callback payload (what AWX sends back)

```json
{
  "order_item_id": "<uuid>",
  "awx_job_id": 1234,
  "job_type": "provision",
  "status": "success",
  "lab_access_url": "https://eveng.cloudmylab.com/lab/abc123",
  "lab_credentials": {
    "username": "labuser",
    "password": "generated_password",
    "enable_password": "enable_secret"
  },
  "output_summary": "All nodes up. Topology verified."
}
```

On failure:
```json
{
  "order_item_id": "<uuid>",
  "awx_job_id": 1234,
  "job_type": "provision",
  "status": "failure",
  "error_message": "Node csr1 failed to boot after 3 attempts"
}
```

---

## 7. Celery Tasks Specification

Location: `apps/orders/tasks.py` and `apps/awx/tasks.py`

**Never** give a Celery task a name that conflicts with a method name. Always use explicit `name=` in the decorator.

```python
# Task: scan PROVISIONING_SCHEDULED orders and fire AWX
@shared_task(name="orders.trigger_due_provisioning_jobs")
def trigger_due_provisioning_jobs():
    """
    Runs every 2 minutes via Celery Beat.
    Finds all OrderItems where:
      - order.state == PROVISIONING_SCHEDULED
      - provision_trigger_time <= now()
    For each: calls AWXService.launch_provision_job()
    """

# Task: scan ACTIVE/EXTENDED orders past end_time and fire destroy
@shared_task(name="orders.trigger_due_destroy_jobs")
def trigger_due_destroy_jobs():
    """
    Runs every 5 minutes via Celery Beat.
    Finds all OrderItems where:
      - order.state in [ACTIVE, EXTENDED]
      - end_time <= now()
    For each: calls AWXService.launch_destroy_job()
    """

# Task: send customer "lab is ready" email
@shared_task(name="notifications.send_lab_ready_email")
def send_lab_ready_email(order_id: str):
    """
    Called after order transitions to ACTIVE.
    Sends email with lab_access_url and decrypted credentials.
    """

# Task: notify staff of new QA item
@shared_task(name="notifications.notify_staff_qa_ready")
def notify_staff_qa_ready(order_id: str):
    """
    Called when order enters SUPPORT_QA.
    Emails all L1_SUPPORT + L2_SUPPORT + ADMIN users.
    """

# Task: send expiry warning
@shared_task(name="notifications.send_expiry_warning")
def send_expiry_warnings():
    """
    Runs every hour via Celery Beat.
    Sends warning email to customers with labs expiring in 24h and 2h.
    """
```

### Celery Beat Schedule

```python
# config/celery.py
CELERY_BEAT_SCHEDULE = {
    "trigger-provisioning-jobs": {
        "task": "orders.trigger_due_provisioning_jobs",
        "schedule": crontab(minute="*/2"),  # every 2 minutes
    },
    "trigger-destroy-jobs": {
        "task": "orders.trigger_due_destroy_jobs",
        "schedule": crontab(minute="*/5"),  # every 5 minutes
    },
    "send-expiry-warnings": {
        "task": "notifications.send_expiry_warnings",
        "schedule": crontab(minute=0),  # every hour
    },
}
```

---

## 8. Django App Responsibilities

Each app owns its models, serializers, views, services, and tests. **No cross-app imports of models except via FK.** Use service classes to cross app boundaries.

| App | Owns | Does NOT own |
|-----|------|--------------|
| `accounts` | User, EmailVerificationToken, JWT logic | Any order logic |
| `products` | Product, QAChecklistTemplate | Order creation |
| `orders` | Order, OrderItem, OrderStateHistory, OrderExtension | AWX calls, QA item status |
| `billing` | Stripe session creation, webhook handling, StripeWebhookLog | Order state transitions |
| `qa` | QAChecklistItem, QA state logic | Order state transitions |
| `awx` | AWXJob, AWXWebhookLog, AWXService | Order state transitions |
| `notifications` | Email sending, expiry logic | State transitions |
| `audit` | AuditLog model, write helpers | Reading audit logs (done via API) |

**State transitions always happen in `apps/orders/services/state_machine.py`**, called from the relevant app's service when needed.

---

## 9. Project Structure

```
/cloudmylab
├── backend/
│   ├── manage.py
│   ├── config/
│   │   ├── settings/
│   │   │   ├── base.py          # shared settings
│   │   │   ├── development.py   # DEBUG=True, mock services
│   │   │   └── production.py    # real services, no DEBUG
│   │   ├── urls.py
│   │   └── celery.py
│   ├── apps/
│   │   ├── accounts/
│   │   │   ├── models.py
│   │   │   ├── serializers.py
│   │   │   ├── views.py
│   │   │   ├── services.py      # auth logic, token generation
│   │   │   ├── permissions.py   # IsCustomer, IsStaff, IsAdmin
│   │   │   └── tests/
│   │   ├── products/
│   │   ├── orders/
│   │   │   ├── models.py
│   │   │   ├── services/
│   │   │   │   ├── state_machine.py   # ALL state transitions
│   │   │   │   └── order_service.py   # order creation, validation
│   │   │   └── tasks.py
│   │   ├── billing/
│   │   │   ├── stripe_service.py
│   │   │   └── webhook_handler.py
│   │   ├── qa/
│   │   │   ├── models.py
│   │   │   └── services.py      # checklist init, item pass/fail/resolve
│   │   ├── awx/
│   │   │   ├── models.py
│   │   │   ├── services.py      # AWXService class
│   │   │   └── webhook_handler.py
│   │   ├── notifications/
│   │   │   ├── email_service.py
│   │   │   └── tasks.py
│   │   └── audit/
│   │       ├── models.py
│   │       └── helpers.py       # write_audit() helper function
│   ├── requirements/
│   │   ├── base.txt
│   │   ├── development.txt
│   │   └── production.txt
│   └── Dockerfile
│
├── frontend/
│   ├── app/
│   │   ├── (auth)/
│   │   │   ├── login/page.tsx
│   │   │   ├── register/page.tsx
│   │   │   └── verify/page.tsx
│   │   ├── (customer)/
│   │   │   ├── products/page.tsx
│   │   │   ├── orders/page.tsx
│   │   │   └── orders/[id]/page.tsx
│   │   └── (admin)/
│   │       ├── queue/page.tsx
│   │       └── orders/[id]/page.tsx
│   ├── components/
│   │   ├── ui/                  # shadcn/ui components
│   │   ├── order-state-badge.tsx
│   │   ├── qa-checklist.tsx
│   │   └── state-timeline.tsx
│   ├── lib/
│   │   ├── api.ts               # typed fetch wrapper
│   │   ├── auth.ts              # NextAuth config
│   │   └── types.ts             # shared TypeScript types (mirrors Django models)
│   └── next.config.js
│
├── orchestrator/
│   ├── docker-compose.yml
│   ├── docker-compose.prod.yml
│   └── scripts/
│       ├── deploy.sh
│       ├── migrate.sh
│       └── seed_dev.sh          # creates demo products + QA templates
│
└── .github/
    └── workflows/
        ├── ci.yml               # ruff, eslint, pytest on PR
        └── deploy.yml           # deploy on merge to main
```

---

## 10. Key Python Dependencies

```
# requirements/base.txt
Django==5.0.*
djangorestframework==3.15.*
djangorestframework-simplejwt==5.*
psycopg[binary]==3.*
redis==5.*
celery==5.*
django-celery-beat==2.*
stripe==8.*
requests==2.*
django-encrypted-fields==0.2.*   # for lab_credentials encryption
django-structlog==8.*
sentry-sdk[django]==2.*
django-cors-headers==4.*
dj-database-url==2.*
python-decouple==3.*             # env var management

# requirements/development.txt
pytest-django==4.*
factory-boy==3.*
responses==0.25.*                # mock HTTP calls (AWX + Stripe)
django-extensions==3.*           # shell_plus
```

---

## 11. Environment Variables

```bash
# Django core
DJANGO_SETTINGS_MODULE=config.settings.production
SECRET_KEY=
DEBUG=false
ALLOWED_HOSTS=api.cloudmylab.com
DATABASE_URL=postgresql://user:pass@host:5432/cloudmylab
REDIS_URL=redis://host:6379/0

# JWT
JWT_ACCESS_TOKEN_EXPIRY_MINUTES=15
JWT_REFRESH_TOKEN_EXPIRY_DAYS=7

# Encryption (lab credentials at rest)
FIELD_ENCRYPTION_KEY=   # generate with: python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"

# Stripe
STRIPE_SECRET_KEY=sk_live_...
STRIPE_PUBLISHABLE_KEY=pk_live_...
STRIPE_WEBHOOK_SECRET=whsec_...

# AWX
AWX_BASE_URL=https://awx.internal
AWX_TOKEN=                         # AWX OAuth2 token
AWX_CALLBACK_URL=https://api.cloudmylab.com/api/v1/webhooks/awx
AWX_CALLBACK_SECRET=               # shared secret validated in X-AWX-Token header

# Scheduling
PROVISIONING_LEAD_TIME_MINUTES=120
BOOKING_HORIZON_DAYS=14

# Email
EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend
EMAIL_HOST=smtp.resend.com
EMAIL_PORT=587
EMAIL_HOST_USER=resend
EMAIL_HOST_PASSWORD=
DEFAULT_FROM_EMAIL=noreply@cloudmylab.com

# Observability
SENTRY_DSN=

# Feature flags
ENABLE_ADMIN_DEV_ENDPOINTS=false
STRIPE_MOCK_MODE=false    # true in development, uses Stripe test keys
AWX_MOCK_MODE=false       # true in development, skips real AWX calls
```

---

## 12. Sprint Plan (12 Weeks)

### MONTH 1 — Foundation

#### Week 1: Dev Environment & Skeleton
- [ ] Monorepo init, `.gitignore`, pre-commit hooks (`ruff`, `eslint`)
- [ ] Docker Compose: Django, Postgres, Redis, Celery worker, Celery Beat, Next.js
- [ ] Django project structure: all apps created (empty), settings split
- [ ] `python-decouple` for env var loading from `.env`
- [ ] `GET /api/v1/health` — checks DB + Redis connections
- [ ] `GET /api/v1/integrations/status` — reads env flags
- [ ] GitHub Actions CI: run `ruff` + `pytest` on every PR
- [ ] `seed_dev.sh` skeleton (populated per week)

**Deliverable:** `docker compose up` → all services healthy, health check returns 200

---

#### Week 2: Authentication
- [ ] `User` model + custom `UserManager`
- [ ] `EmailVerificationToken` model
- [ ] JWT via `djangorestframework-simplejwt`: access + refresh tokens
- [ ] `POST /auth/register` → creates user, sends verification email (console backend in dev)
- [ ] `POST /auth/verify-email`
- [ ] `POST /auth/login` — customer only (403 for staff)
- [ ] `POST /auth/staff-login` — staff only (403 for customers)
- [ ] `POST /auth/refresh` — from cookie
- [ ] `POST /auth/logout` — clears cookie
- [ ] Permission classes: `IsCustomer`, `IsStaffOrAdmin`, `IsAdminOnly`
- [ ] Tests: register, verify, login (customer + staff + wrong role), refresh, logout

**Deliverable:** Full auth flow working end-to-end with test coverage

---

#### Week 3: Products & Scheduling
- [ ] `Product` model with `awx_provision_template_id`, `awx_destroy_template_id`, `resource_metadata`
- [ ] `QAChecklistTemplate` model
- [ ] `GET /api/v1/products` — paginated, active only
- [ ] `GET /api/v1/products/{id}/schedule-slots` — slot calculation logic
- [ ] Seed: create 2-3 demo products with QA checklist templates via `seed_dev.sh`
- [ ] Django admin: products manageable at `/django-admin/`
- [ ] Tests: slot window calculation, lead time enforcement, horizon enforcement

**Deliverable:** Products browseable, slots return correctly windowed results

---

#### Week 4: Orders & Stripe Checkout
- [ ] `Order`, `OrderItem`, `OrderStateHistory`, `OrderExtension` models
- [ ] `OrderStateMachine` class skeleton (all methods, no business logic yet)
- [ ] `AuditLog` model + `write_audit()` helper
- [ ] `StripeWebhookLog` model
- [ ] `POST /api/v1/orders` — validation + creation → PENDING_PAYMENT
- [ ] `POST /checkout/session` — Stripe Checkout session creation
- [ ] `POST /checkout/apply-coupon`
- [ ] `POST /webhooks/stripe` — handles `payment_intent.succeeded` → PAYMENT_CONFIRMED → PROVISIONING_SCHEDULED
- [ ] `GET /orders`, `GET /orders/{id}` with `state_history`
- [ ] Tests: order creation guards, Stripe webhook (mock), idempotency

**Deliverable:** Customer can pay, order reaches PROVISIONING_SCHEDULED

---

### MONTH 2 — Core: AWX + QA + Lifecycle

#### Week 5: Celery Scheduling + AWX Provisioning
- [ ] `AWXJob`, `AWXWebhookLog` models
- [ ] `AWXService` class: `launch_provision_job()`, `cancel_job()`
- [ ] Celery Beat task: `trigger_due_provisioning_jobs` (every 2 min)
- [ ] State transition: PROVISIONING_SCHEDULED → PROVISIONING (on AWX launch success)
- [ ] `POST /webhooks/awx` — handles provision success → PROVISIONING_COMPLETE → SUPPORT_QA
- [ ] On SUPPORT_QA entry: initialize `QAChecklistItem` rows from `QAChecklistTemplate`
- [ ] Celery task: `notify_staff_qa_ready` — email all staff when QA queue gets new item
- [ ] AWX mock mode: if `AWX_MOCK_MODE=true`, skip real AWX call, return fake job ID
- [ ] Tests: scheduling task, AWX webhook (mock success + failure), QA init

**Deliverable:** Full automated pipeline: PROVISIONING_SCHEDULED → (Celery) → AWX → SUPPORT_QA

---

#### Week 6: Support QA Workflow
- [ ] `QAChecklistItem` model + service methods: `pass_item()`, `fail_item()`, `resolve_item()`
- [ ] Auto-transition: all required items PASSED → READY_FOR_DELIVERY (in `pass_item()`)
- [ ] `GET /admin/orders/queue` — filterable by state
- [ ] `POST /admin/orders/{id}/qa/complete-item`
- [ ] `POST /admin/orders/{id}/qa/fail-item` → QA_FAILED
- [ ] `POST /admin/orders/{id}/qa/resolve-item` → back to SUPPORT_QA
- [ ] `POST /admin/orders/{id}/deliver` → ACTIVE
  - Sets `delivered_by`, `delivered_at`
  - Triggers `send_lab_ready_email` Celery task
- [ ] `GET /admin/orders/{id}` — full order detail (checklist, AWX jobs, state history, audit)
- [ ] Tests: each QA transition, auto-delivery gate, deliver endpoint

**Deliverable:** Staff can QA-verify and deliver labs; complete QA loop tested

---

#### Week 7: Lab Lifecycle (Destroy + Extend)
- [ ] `AWXService.launch_destroy_job()`
- [ ] Celery Beat task: `trigger_due_destroy_jobs` (every 5 min)
- [ ] AWX destroy callback → DESTROYED
- [ ] Extension flow: `POST /orders/{id}/extend` + Stripe session
- [ ] Stripe webhook: extension paid → extend `end_time`, reschedule destroy, → EXTENDED
- [ ] `GET /notifications/expiry`
- [ ] Celery task: `send_expiry_warnings` (hourly, 24h and 2h warnings)
- [ ] `POST /admin/orders/{id}/cancel` — cancels AWX if running, destroys if provisioned
- [ ] Tests: destroy scheduling, extension payment, cancel at each stage

**Deliverable:** Labs destroy on schedule; extensions work; cancel is safe at any state

---

#### Week 8: Admin Observability + Retry
- [ ] `GET /admin/orders/{id}/awx-jobs` — full AWX job detail
- [ ] `GET /admin/orders/{id}/audit` — paginated
- [ ] `GET /admin/logs/audit` — global with filters
- [ ] `GET /admin/customers/{user_id}`
- [ ] `POST /admin/orders/{id}/retry-provisioning` — re-launch from FAILED
- [ ] `GET /admin/integrations/awx-templates` — live from AWX API
- [ ] Dev endpoints (ENABLE_ADMIN_DEV_ENDPOINTS flag)
- [ ] Tests: retry from FAILED, audit log query, AWX template fetch (mocked)

**Deliverable:** Staff have full visibility and recovery capability

---

### MONTH 3 — Frontend + Production

#### Week 9: Customer Frontend
- [ ] Auth pages: login, register, email verification
- [ ] Product listing with slot picker calendar UI
- [ ] Order creation → Stripe Checkout redirect
- [ ] Customer dashboard: order list with color-coded state badges
- [ ] Order detail: state history timeline, lab access card (visible only in ACTIVE/EXTENDED)
- [ ] Extension flow: days selector + Stripe redirect
- [ ] Expiry warning banner (from `/notifications/expiry`)
- [ ] TypeScript types in `lib/types.ts` matching Django serializer output

**Deliverable:** Complete customer journey usable in browser

---

#### Week 10: Staff Admin Frontend
- [ ] Staff login (routes to `/admin/` layout)
- [ ] QA work queue: table with filters (SUPPORT_QA, QA_FAILED, READY_FOR_DELIVERY)
- [ ] Order detail: QA checklist component — pass/fail/resolve per item
- [ ] AWX job log viewer: status + output accordion
- [ ] State history timeline
- [ ] Deliver button (disabled unless READY_FOR_DELIVERY)
- [ ] Retry + Cancel action buttons with confirmation modal

**Deliverable:** Staff can run entire QA → Delivery workflow from browser

---

#### Week 11: Security, Observability & Production
- [ ] Sentry DSN wired in Django (`sentry-sdk`) and Next.js
- [ ] `django-structlog` — structured JSON logs on every request + state transition
- [ ] CORS whitelist (`django-cors-headers`)
- [ ] Content Security Policy headers
- [ ] Rate limiting on auth endpoints (`django-ratelimit`)
- [ ] Stripe webhook signature validation (enforce in production)
- [ ] AWX webhook token validation (enforce in production)
- [ ] `lab_credentials` encrypted at rest (`django-encrypted-fields` with `FIELD_ENCRYPTION_KEY`)
- [ ] Docker Compose prod: gunicorn, non-root user, no `DEBUG`
- [ ] GitHub Actions deploy pipeline (on merge to `main`)
- [ ] Postgres automated backup strategy documented

**Deliverable:** Production-hardened, encrypted, observable, deployable

---

#### Week 12: Testing, Load & Launch
- [ ] Full test suite: all state machine transitions (happy + guard violations)
- [ ] Integration tests: Stripe webhook → state change (mocked Stripe)
- [ ] Integration tests: AWX webhook → state change (mocked AWX)
- [ ] `factory_boy` factories for all models
- [ ] Locust load test: auth + order creation + webhook handling
- [ ] Seed script: demo products + QA templates + test customer account
- [ ] End-to-end smoke test checklist (manual, documented)
- [ ] 🚀 Deploy to production

---

## 13. Key Design Decisions

**Why QA after provisioning?**
The old model required support sign-off before provisioning. A perfectly approved order could still produce a broken lab. Now support only signs off on a running, verified lab. Customers never receive broken environments.

**Why `QAChecklistTemplate` instead of hardcoded checklists?**
Different lab products (Cisco vs Cloud vs Security) need different QA steps. Templates are per-product, seeded via migrations, and manageable in Django admin. The coding agent should never hardcode checklist keys.

**Why `OrderStateHistory` as a separate model?**
The order's `state` field is the current truth. History is append-only and never modified. Keeping it separate prevents any possibility of history being overwritten and makes audit queries fast.

**Why Celery Beat polling (not `apply_async(eta=)`)?**
`apply_async(eta=)` stores the ETA in Redis — if Redis restarts, all scheduled jobs are lost. Beat polling queries PostgreSQL every 2 minutes, which is durable and cancellable: on order cancellation, we simply update the order state; the next Beat run skips it because the state check fails.

**Why Django over FastAPI?**
Django ORM + migrations, Django Admin for product/template management, DRF's permission system, and a large ecosystem of production-grade packages (`structlog`, `encrypted-fields`, `ratelimit`) make it faster to build a complete, secure product solo.

---

*CloudMyLab Project Plan v3.0 — March 2026*
*Stack: Django 5 + DRF · Next.js 14 + TypeScript · PostgreSQL · Redis · Celery · AWX*

---

## 14. AWX Callback Contract (v3 — Synced with awx/ playbooks)

> **This section supersedes the AWX payload examples in section 6.**
> The AWX playbooks in `awx/` implement this exact contract.

### provision success callback fields stored on OrderItem
After a successful provision callback, Django stores:
- `lab_access_url`  ← `callback.lab_access_url`
- `lab_credentials` ← `callback.lab_credentials` (EncryptedJSONField)
  - keys: `eveng_username`, `eveng_password`, `eveng_lab_url`, `vdi_session_url`, `jumphost_ip`
- `vm_id`       ← `callback.infrastructure.vm_id`
- `network_id`  ← `callback.infrastructure.network_id`
- `router_id`   ← `callback.infrastructure.router_id`
- `vm_ip`       ← `callback.infrastructure.vm_ip`

### destroy job extra_vars
The destroy job requires `vm_id`, `network_id`, `router_id` stored on `OrderItem`.
`AWXService.launch_destroy_job()` reads these from the `OrderItem` directly.

### OrderItem additional fields (add to model in section 4.3)
```python
# Infrastructure IDs — populated from provision callback, needed for destroy
vm_id       = CharField(max_length=100, blank=True)
network_id  = CharField(max_length=100, blank=True)
router_id   = CharField(max_length=100, blank=True)
vm_ip       = CharField(max_length=50, blank=True)
failure_step = CharField(max_length=50, blank=True)
# which AWX step failed: eveng_user | eveng_lab | openstack | inuvika
```

### AWXJob additional fields (add to model in section 4.5)
```python
failure_step = CharField(max_length=50, blank=True)
# mirrors failure_step on OrderItem, stored for audit visibility
```

### QA checklist initialisation on SUPPORT_QA entry
When the order transitions to SUPPORT_QA, the state machine reads
`AWXJob.callback_payload.steps_completed` to pre-flag any steps that reported
failure. This gives support staff immediate visibility into what went wrong
before they even open the checklist.

```python
# In OrderStateMachine._apply_side_effects, on SUPPORT_QA entry:
steps = awx_job.callback_payload.get("steps_completed", {})
for item in qa_checklist_items:
    step_result = steps.get(item.checklist_key, {})
    if step_result.get("status") == "failed":
        item.status = QAItemStatus.FAILED
        item.failure_reason = step_result.get("message", "")
        item.save()
```

### lab_name convention
`lab_name` in `extra_vars` must match a `.zip` filename in `awx/files/labs/`.
Store `lab_name` on the `Product` model as a required field.
When creating a new lab product in Django admin, `lab_name` must exactly match
the zip filename (without `.zip`) in the AWX playbook repo.
