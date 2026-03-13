# Google Stitch Prompts - Cloud Instances Screens

Use one prompt block at a time in Stitch.  
Each prompt is scoped to a single screen and aligned with current backend/API capability.

---

## Prompt 1 - Customer Marketplace Landing
```md
Design a single web screen for the existing CloudMyLab product.

Non-negotiable:
- Extend existing CloudMyLab UI language. Do not redesign brand/style.
- Match current dark premium patterns (dense layout, operational SaaS tone).
- Do not invent backend fields/actions/endpoints.
- Unsupported actions must appear as clearly disabled “Future” controls.
- Keep role boundaries strict (customer vs admin).

Design system:
- Platform: Web, desktop-first responsive.
- Theme: dark, high-density, operational.
- Background: Slate 950, surfaces Slate 900, subtle borders.
- Typography: Inter for UI text, JetBrains Mono for technical values/log data.
- Status colors: success #10b981, warning #f59e0b, error #f43f5e, info #6366f1.

Screen Name: Cloud Instances Marketplace Landing
Role: customer
Primary Goal: Let customer discover and choose Cloud Instance plans.
Route Context: /cloud-instances/marketplace

Data to show (map to current APIs):
- Family cards/filter options from GET /api/v1/cloud-instances/families
- Plan rows/cards from GET /api/v1/cloud-instances/plans
- Fields: family, size, billing_interval, vcpu, memory_gb, storage_gb, price_usd, currency, is_active

Enabled actions:
- Filter by family
- Filter by billing interval
- Subscribe CTA per plan

Future/disabled actions:
- Direct VM lifecycle controls (start/stop/reinstall) on marketplace screen

Required states:
- loading skeleton
- empty result state
- unavailable/inactive plan state
- error fetch state

Output required:
1) High-fidelity screen
2) React-friendly component breakdown
3) States: loading, empty, error, success, disabled
4) Interaction notes
```

## Prompt 2 - Customer Plan Configuration + Detail
```md
Design a single web screen for the existing CloudMyLab product.
Use the same CloudMyLab dark premium visual language and interaction behavior.

Screen Name: Cloud Instance Plan Detail and Configuration
Role: customer
Primary Goal: Select family, size, and billing interval before checkout.
Route Context: /cloud-instances/plans/{plan_or_family}

Data to show:
- Family information and description
- Plan options from GET /api/v1/cloud-instances/plans
- Selected plan summary: size, vcpu, memory_gb, storage_gb, price_usd, billing_interval
- Access model note: WebRDP / Jump Host via Inuvika

Enabled actions:
- switch size
- switch billing interval
- Continue to checkout CTA

Future/disabled actions:
- direct “provision now without payment”

Required states:
- loading while plan options fetch
- disabled CTA until selection complete
- error state if selected plan inactive/not found

Output required:
1) High-fidelity screen
2) Component breakdown
3) States and transitions
4) Notes on preserving existing CloudMyLab card/table hierarchy
```

## Prompt 3 - Customer Checkout Summary (Stripe Handoff)
```md
Design a single web screen for CloudMyLab, consistent with existing payment flow style.

Screen Name: Cloud Instance Checkout Summary
Role: customer
Primary Goal: Confirm subscription selection and hand off to Stripe checkout.
Route Context: /cloud-instances/checkout

Data to show:
- selected plan summary (family/size/billing)
- subtotal, taxes placeholder, total due now
- expected renewal amount
- cancellation/renewal notes

Backend alignment:
- Create checkout from POST /api/v1/cloud-instances/checkout/session
- Request body fields: plan_id, success_url, cancel_url
- Response fields: subscription_id, checkout_url, stripe_session_id

Enabled actions:
- Proceed to Stripe checkout
- Back to plan selection

Future/disabled actions:
- inline card capture in-app (not supported; Stripe hosted handoff is current flow)

Required states:
- submitting checkout request
- redirect pending
- API error and retry

Output required:
1) High-fidelity screen
2) Component breakdown
3) States (loading/success/error)
4) Interaction notes for Stripe handoff and return-path messaging
```

## Prompt 4 - Customer Post-Purchase Provisioning Status
```md
Design a single status-tracking screen matching CloudMyLab lifecycle patterns.

Screen Name: Cloud Instance Provisioning Status
Role: customer
Primary Goal: Show subscription lifecycle progression after payment.
Route Context: /cloud-instances/subscriptions/{id}/status

Data source:
- GET /api/v1/cloud-instances/subscriptions
- Use fields: status, display_status, is_expiring_soon, is_expired, days_until_expiry, cancel_at_period_end

Allowed lifecycle labels:
PENDING_PAYMENT, PAYMENT_CONFIRMED, PROVISIONING, READY, ERROR, EXPIRING_SOON, EXPIRED, DECOMMISSIONED

Enabled actions:
- Refresh status
- Open instance dashboard when ready

Future/disabled actions:
- real-time event stream indicator if websocket/push not available

Required states:
- provisioning in-progress
- ready
- error with support CTA

Output required:
1) High-fidelity screen
2) Stepper/timeline component structure
3) Status mapping rules
4) Empty/error/loading variants
```

## Prompt 5 - Customer Instance Dashboard
```md
Design a single Cloud Instances dashboard screen for customer role.

Screen Name: Customer Cloud Instances Dashboard
Role: customer
Primary Goal: Manage owned instances and subscription actions from one place.
Route Context: /cloud-instances/dashboard

Data sources:
- GET /api/v1/cloud-instances/subscriptions
- GET /api/v1/cloud-instances/resources

Per instance/subscription row:
- instance_name, family, size, billing interval, status/display_status
- private IP, cpu/memory/storage
- renewal/expiry and warning indicators

Enabled actions:
- Start: POST /api/v1/cloud-instances/resources/{resource_id}/power/start
- Stop: POST /api/v1/cloud-instances/resources/{resource_id}/power/stop
- Cancel subscription: POST /api/v1/cloud-instances/subscriptions/{id}/cancel
- Renew subscription: POST /api/v1/cloud-instances/subscriptions/{id}/renew
- Upgrade preview/apply entry points

Future/disabled actions:
- actions requiring not-yet-wired provider integration should remain visibly disabled with “Integration pending”

Required states:
- loading rows
- no instances empty state
- per-row action pending and action error

Output required:
1) High-fidelity dashboard
2) Component map (table/cards, action cells, status chips)
3) Responsive behavior notes
4) State variants
```

## Prompt 6 - Customer Access Details + Metrics
```md
Design a single customer screen focused on secure access instructions and technical details.

Screen Name: Cloud Instance Access and Metrics
Role: customer
Primary Goal: Show access path and telemetry placeholders without exposing secrets.
Route Context: /cloud-instances/resources/{resource_id}

Data sources:
- GET /api/v1/cloud-instances/resources/{resource_id}/access
- GET /api/v1/cloud-instances/resources/{resource_id}/metrics

Access fields:
- instance_name, access_mode, jump_host_details, inuvika_username, private_ip, power_state, provisioned_at, has_credentials
- Do not display credential_reference value directly

Metrics fields:
- source, cpu_usage_percent, memory_usage_percent, storage_usage_percent, network_rx_kbps, network_tx_kbps, collected_at
- Currently placeholder-capable data shape

Enabled actions:
- copy username / copy host info
- open access link if present in jump_host_details

Future/disabled actions:
- live charting stream if only placeholder metrics are available

Required states:
- masked/secure credential handling
- metrics unavailable placeholder
- access unavailable error state

Output required:
1) High-fidelity screen
2) Component breakdown for secure detail panel + metric cards
3) Interaction notes for copy/reveal behavior
4) All required UI states
```

## Prompt 7 - Customer Subscription Management (Cancel/Renew/Warnings)
```md
Design a single customer subscription management screen aligned to existing CloudMyLab patterns.

Screen Name: Cloud Subscription Management
Role: customer
Primary Goal: Manage cancel/renew decisions with clear expiry risk messaging.
Route Context: /cloud-instances/subscriptions/{id}/manage

Data source:
- GET /api/v1/cloud-instances/subscriptions

Fields to emphasize:
- display_status, is_expiring_soon, is_expired, days_until_expiry
- cancel_at_period_end
- decommission_scheduled_at

Enabled actions:
- POST /api/v1/cloud-instances/subscriptions/{id}/cancel
- POST /api/v1/cloud-instances/subscriptions/{id}/renew

UX requirements:
- prominent expiring-soon warning
- explicit decommission/data-loss warning copy when relevant
- clear post-action confirmation banners

Future/disabled actions:
- prorated mid-cycle downgrade (not supported)

Required states:
- expiring soon
- expired
- canceled at period end
- reactivation requested (202 placeholder flow)

Output required:
1) High-fidelity screen
2) Component breakdown
3) Warning hierarchy and CTA priority notes
4) State variants
```

## Prompt 8 - Customer Upgrade Size Flow
```md
Design a single upgrade flow screen (or modal-like page) for customer subscriptions.

Screen Name: Cloud Subscription Upgrade
Role: customer
Primary Goal: Preview and confirm valid size upgrades safely.
Route Context: /cloud-instances/subscriptions/{id}/upgrade

Backend alignment:
- Preview: POST /api/v1/cloud-instances/subscriptions/{id}/upgrade/preview
- Apply: POST /api/v1/cloud-instances/subscriptions/{id}/upgrade
- Request field: target_plan_id
- Response fields include current/target plans, proration_charge_usd, effective_at

Allowed upgrade direction:
- Small -> Medium/Large
- Medium -> Large

Disallowed and must show validation messaging:
- Downgrades
- Cross-family upgrades

Enabled actions:
- Select target plan
- Preview upgrade quote
- Confirm upgrade

Future/disabled actions:
- exact Stripe real-time proration breakdown if not available in API response

Required states:
- preview loading
- validation error
- confirmation success

Output required:
1) High-fidelity screen
2) Component structure for comparison + quote + confirm
3) Validation/error state UI
4) Interaction notes
```

## Prompt 9 - Admin Catalog Management
```md
Design a single admin screen for Cloud product catalog and pricing management.

Screen Name: Admin Cloud Catalog Management
Role: admin
Primary Goal: Manage families/plans/pricing/active state.
Route Context: /admin/cloud-instances/catalog

Data and actions:
- Families:
  - GET /api/v1/admin/cloud-instances/families
  - POST /api/v1/admin/cloud-instances/families
  - PATCH /api/v1/admin/cloud-instances/families/{family_id}
- Plans:
  - GET /api/v1/admin/cloud-instances/plans
  - POST /api/v1/admin/cloud-instances/plans
  - PATCH /api/v1/admin/cloud-instances/plans/{plan_id}

Fields:
- family code/name/active
- plan size, billing interval, price_usd, currency, stripe_price_id, vcpu/memory/storage, active

Enabled actions:
- create/edit family
- create/edit plan
- activate/deactivate plan

Future/disabled actions:
- bulk import/export if not implemented

Required states:
- editable table rows/forms
- validation errors
- empty catalog

Output required:
1) High-fidelity admin screen
2) Component map (table, edit drawer/modal, filters)
3) State variants
4) Notes for consistency with existing admin console patterns
```

## Prompt 10 - Admin Instance Operations and Observability
```md
Design a single admin operations screen for Cloud Instance lifecycle control and diagnostics.

Screen Name: Admin Cloud Instance Operations Console
Role: admin
Primary Goal: Operate instances and inspect deployment/audit/log context safely.
Route Context: /admin/cloud-instances/instances

Data sources:
- GET /api/v1/admin/cloud-instances/instances
- GET /api/v1/admin/cloud-instances/subscriptions/{id}/deployments
- GET /api/v1/admin/cloud-instances/subscriptions/{id}/audit
- GET /api/v1/admin/cloud-instances/resources/{resource_id}/logs

Action endpoints:
- POST /api/v1/admin/cloud-instances/resources/{resource_id}/force-stop
- POST /api/v1/admin/cloud-instances/subscriptions/{id}/extend
- POST /api/v1/admin/cloud-instances/subscriptions/{id}/change-size
- POST /api/v1/admin/cloud-instances/resources/{resource_id}/reinstall
- POST /api/v1/admin/cloud-instances/resources/{resource_id}/delete

UX requirements:
- confirmation-required UI for reinstall/delete
- action history pane (audit + deployment logs)
- clearly separate destructive vs non-destructive actions

Enabled actions:
- all listed admin action endpoints

Future/disabled actions:
- provider-native terminal/console log streaming (if not available)

Required states:
- loading table
- action pending/success/failure
- confirmation modal with typed reason

Output required:
1) High-fidelity admin operations screen
2) Component breakdown for table + detail drawer + action panel
3) Confirmation UX and guardrail notes
4) Full state variants
```
