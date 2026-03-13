You are working inside an existing production project.

STACK
- Frontend: React
- Backend: Django
- Database: PostgreSQL
- Auth: JWT
- Payments: Stripe
- Provisioning: Ansible
- Infra target for this feature: OpenStack

IMPORTANT RULES
- Do not break any existing Learning Labs / Virtual Labs functionality.
- Do not refactor unrelated code.
- Keep all existing working flows intact.
- Make small, reviewable changes.
- Stop after each phase and provide:
  1. files changed
  2. migrations added
  3. endpoints added/changed
  4. how to test manually
  5. sample request/response
  6. risks / assumptions
- Do not start the next phase until the current phase is verified.
- Prefer feature flags or isolated modules if needed.
- Reuse existing project conventions.

FEATURE TO BUILD
Add a new product offering called Cloud Instances.

PRODUCT FAMILIES
- EVE-NG Community
- EVE-NG Professional
- Cisco CML
- GNS3

SIZES
- Small = 8 vCPU, 16 GB RAM, 80 GB SSD/NVMe
- Medium = 16 vCPU, 32 GB RAM, 160 GB SSD/NVMe
- Large = 20 vCPU, 64 GB RAM, 200 GB SSD/NVMe

BILLING
- Subscription-based
- Monthly
- Quarterly
- Yearly
- Keep model extensible for weekly if needed later

BEHAVIOR
- Auto provision after successful Stripe payment
- Provision through Ansible on OpenStack
- One isolated VM per customer on shared infrastructure
- Access is not direct to VM
- Access is via WebRDP or Windows Jump Host
- Show/store Inuvika access details similar to Virtual Labs
- Customer can renew, cancel, and upgrade size
- Upgrade should support prorated charge
- Show expiry warnings starting 7 days before expiry
- If not renewed, instance is decommissioned and data is lost

STATUSES
- Payment Pending
- Payment Confirmed
- Provisioning
- Ready
- Error
- Expiring Soon
- Expired
- Decommissioned

KNOWN PRICING TO SEED
EVE-NG Professional
- Weekly: Small 40, Medium 60, Large 70
- Monthly: Small 100, Medium 180, Large 220
- Yearly: Small 965, Medium 1765, Large 2165

GNS3
- Monthly: Small 90, Medium 170, Large 210

Keep pricing editable in admin.
Keep schema extensible for missing combinations.

GOAL
Build backend in tiny phases with verification points.

========================
PHASE 0 - DISCOVERY ONLY
========================
First, inspect the existing backend and tell me:
- current Django app structure
- existing payment architecture
- current product/catalog models if any
- current provisioning flow if any
- current async/job mechanism if any
- current admin/API conventions
- best place to add Cloud Instances without disturbing existing code

Output only:
- proposed implementation plan
- affected modules/apps
- dependency/risk notes
- no code changes yet

========================
PHASE 1 - ENUMS, CONSTANTS, AND DATA CONTRACT
========================
Implement only the minimal shared backend constants and contracts needed for Cloud Instances.

Add:
- product type enum/value for cloud_instance
- family enum/value set
- size enum/value set
- billing interval enum/value set
- status enum/value set
- any shared constants module needed

Also add:
- a short architecture note in code comments or docs for how this feature will be layered

Do NOT add Stripe/webhooks/provisioning yet.

Verification goals:
- code imports cleanly
- no existing tests broken
- enums/constants are ready for later phases

Stop and report.

========================
PHASE 2 - DATABASE SCHEMA (MINIMAL SAFE MODELS)
========================
Add the smallest safe set of models and migrations.

Create models for:
1. Cloud product family/catalog entry
2. Cloud instance plan
3. Customer cloud subscription
4. Cloud instance resource
5. Deployment/provisioning record
6. Audit log (reuse existing if available, only extend if necessary)

Guidelines:
- keep model design clean and extensible for future Baremetal
- do not over-engineer
- add indexes/constraints where obviously needed
- make migrations safe
- keep existing tables untouched unless absolutely necessary
- reuse existing product model if suitable, otherwise isolate in new app/module

At this phase, model fields can include placeholders for future Stripe/OpenStack details.

Verification goals:
- migrations apply cleanly
- admin shell can create/read records
- relationships are sane
- no business logic yet

Stop and report with example ORM objects.

========================
PHASE 3 - READ-ONLY CUSTOMER/APPLICATION APIs
========================
Implement read-only APIs first.

Add JWT-protected endpoints for:
- GET cloud instance product families
- GET cloud instance plans
- GET current user cloud subscriptions
- GET current user cloud instances
- GET current user cloud instance detail

Requirements:
- serializers
- filtering by family / billing interval / active state where appropriate
- permissions aligned to current project patterns
- clear response shapes for frontend use
- no purchase flow yet

Verification goals:
- endpoints return seeded/sample data
- authenticated user only sees own subscriptions/instances
- response shapes are stable for frontend

Stop and report with sample curl examples.

========================
PHASE 4 - ADMIN CRUD FOR PRODUCT CATALOG AND PRICING
========================
Implement admin-side management for:
- product families/catalog entries
- plans
- price metadata
- activate/deactivate plan

Requirements:
- use Django admin if project uses it, or project’s existing admin API pattern
- seed known pricing
- keep prices editable
- keep Stripe price id nullable for now

Verification goals:
- admin can create/edit/deactivate plans
- plans appear in read-only customer APIs correctly
- known pricing exists in DB

Stop and report with exact seeded records.

========================
PHASE 5 - STRIPE SUBSCRIPTION FOUNDATION
========================
Implement the smallest safe Stripe subscription foundation.

Add:
- create checkout session endpoint for a selected plan
- internal record creation strategy
- webhook endpoint skeleton
- handlers for:
  - checkout completed
  - invoice paid
  - invoice payment failed
  - subscription updated
  - subscription deleted/canceled

Requirements:
- do not trigger provisioning yet
- idempotency protection for webhook handling
- keep existing one-time payment flows untouched
- map Stripe customer/subscription ids to internal records

Verification goals:
- checkout session creation works
- webhook can update subscription status safely
- repeated webhook delivery does not duplicate records

Stop and report with test payload examples.

========================
PHASE 6 - SUBSCRIPTION ACTIVATION LOGIC
========================
After Stripe confirms a successful subscription, activate internal subscription records.

Implement:
- transition from payment pending to payment confirmed / active subscription state
- persist billing period dates
- cancel-at-period-end support
- expiration calculation fields
- decommission scheduling placeholder fields

Do NOT trigger real provisioning yet.

Verification goals:
- successful Stripe flow creates usable internal subscription
- failed payment updates state correctly
- cancel flow metadata works

Stop and report.

========================
PHASE 7 - PROVISIONING ORCHESTRATION SKELETON
========================
Implement only the backend orchestration skeleton for provisioning.

Add:
- service layer for provisioning
- deployment record creation
- status transitions:
  - payment confirmed
  - provisioning
  - ready
  - error
- stub/integration boundary for Ansible + OpenStack
- idempotent trigger logic

Do NOT implement full Ansible details yet unless necessary.
Use placeholder adapter/service methods where needed.

Verification goals:
- successful subscription can create one deployment job
- duplicate triggers do not create duplicate provisioning
- status transitions are persisted correctly

Stop and report with mocked execution path.

========================
PHASE 8 - INSTANCE RESOURCE CREATION + ACCESS DETAILS
========================
Implement persistence for provisioned instance details.

Add support for:
- instance name
- openstack instance id
- private ip
- cpu
- memory
- storage
- access mode
- jump host reference/details
- Inuvika username
- secure credential reference placeholder
- provision timestamps

Also add read APIs for:
- access details
- instance metrics placeholder

Verification goals:
- after mocked provisioning success, instance resource record exists
- customer API returns expected instance/access data
- no secrets exposed recklessly

Stop and report.

========================
PHASE 9 - POWER ACTION ENDPOINTS
========================
Implement backend endpoints for:
- start instance
- stop instance

Requirements:
- permission checked
- only owner or admin according to project rules
- invoke service boundary, not direct provider logic in views
- update power/status fields safely
- log actions

Verification goals:
- endpoints validate state transitions
- action recorded in audit log
- mocked provider integration works

Stop and report.

========================
PHASE 10 - RENEW / CANCEL / EXPIRY WARNING FOUNDATION
========================
Implement subscription management backend for:
- cancel subscription
- renew / reactivate path placeholder if applicable
- expiry warning calculation
- expiring soon marker starting 7 days before expiry

Requirements:
- align with Stripe subscription behavior
- preserve future frontend needs
- include dashboard-friendly fields in read APIs

Verification goals:
- a subscription within 7 days is marked correctly
- cancel-at-period-end behavior is visible in API
- expired state is represented cleanly

Stop and report.

========================
PHASE 11 - UPGRADE SIZE FOUNDATION
========================
Implement backend support for upgrading plan size.

Requirements:
- allow same family size upgrade:
  - Small -> Medium
  - Small -> Large
  - Medium -> Large
- use Stripe-supported prorated billing behavior where possible
- record:
  - previous plan
  - new plan
  - proration charge
  - effective date
- do not implement downgrade yet
- validate illegal upgrades

Verification goals:
- preview/quote endpoint if appropriate
- confirm upgrade endpoint
- internal records and subscription reflect new plan safely

Stop and report.

========================
PHASE 12 - ADMIN INSTANCE ACTIONS
========================
Implement admin actions for:
- view instances
- force stop
- extend subscription
- change size
- reinstall OS
- delete instance
- inspect deployment logs
- inspect audit logs
- inspect instance logs placeholder

Requirements:
- keep actions permission-aware
- use service layer
- log every admin action

Verification goals:
- admin actions work on test data
- all actions create audit records
- destructive actions require confirmation-friendly backend shape

Stop and report.

========================
PHASE 13 - BACKGROUND TASKS / SCHEDULED CHECKS
========================
Implement minimal recurring backend jobs using the project’s existing async mechanism if present.

Add jobs for:
- sync Stripe subscription status
- compute expiring-soon flags
- schedule decommission for expired instances
- decommission placeholder executor
- monitoring snapshot ingestion placeholder

Verification goals:
- jobs can run safely multiple times
- no duplicate decommission scheduling
- logs are written

Stop and report.

========================
PHASE 14 - TESTS
========================
Add focused tests only for what has been built.

At minimum test:
- plan listing API
- customer instance isolation by user
- checkout session creation
- webhook idempotency
- subscription activation
- provisioning trigger idempotency
- expiry warning logic
- valid upgrade path
- invalid upgrade rejection

Verification goals:
- tests pass
- existing tests remain green

Stop and report.

========================
PHASE 15 - FINAL BACKEND REVIEW
========================
Provide:
- summary of all files changed
- migration list
- endpoints list
- env vars needed
- Stripe setup checklist
- admin seed/setup steps
- known gaps intentionally left for frontend/full infra wiring
- rollout order for staging

Do not make more code changes in this phase unless necessary for obvious cleanup.

========================
WORKING STYLE
========================
For every phase:
- make only the code needed for that phase
- keep diffs small
- explain manual verification steps
- show example API payloads
- call out assumptions explicitly
- wait after each phase for approval to continue

Begin with PHASE 0 only.