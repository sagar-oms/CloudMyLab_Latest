Design a new CloudMyLab product experience for an existing web platform. The platform already has a working design language, marketplace flow, customer portal, and admin operations console. The new product offering is called "Cloud Instances".

GOAL:
Generate high-fidelity desktop-first responsive UI designs that feel like a native extension of the current CloudMyLab app, not a redesign.

MANDATORY VISUAL ALIGNMENT (DO NOT VIOLATE):
- Reuse the same visual language and interaction patterns already present in the product.
- Preserve current spacing rhythm, typography hierarchy, card/table structure, status chips, and action hierarchy.
- Do not introduce a new brand direction, color philosophy, or component style family.

DESIGN SYSTEM (REQUIRED):
- Platform: Web, Desktop-first responsive.
- Mood: Ultra-premium dark mode (Slate 950), high-density, mission-critical.
- Aesthetic Target: Stripe/Linear level polish.
- Background: Slate 950. Surfaces: Slate 900 with subtle borders.
- Typography: Inter (UI/Headings), JetBrains Mono (Technical/Logs).
- Status Colors: Success Green (#10b981), Warning Amber (#f59e0b), Error Rose (#f43f5e), Info Indigo (#6366f1).
- Radius: rounded-xl (12px) for cards, rounded-lg (8px) for inputs.
- Elevation: 1px borders, subtle z-axis translate on hover, glow effects for active states.
- Accessibility: High contrast ratios, visible focus states, semantic structure.

IMPLEMENTATION CONTEXT:
- Existing app stack: React frontend + Django backend.
- Existing customer portal contains marketplace, checkout handoff, order detail, and access details patterns.
- Existing admin portal contains queue/ops style data tables and lifecycle tooling patterns.
- Reuse existing component patterns wherever possible.

CONTRACT GUARDRAILS (REQUIRED):
- Do not invent backend fields, actions, or API behavior that is not currently implemented.
- If a requested action is not currently implemented, show it as "future/disabled" UI with clear note.
- Follow current API list/table conventions (`count`, `next`, `previous`, `results`) where applicable.
- Preserve role separation: customer views vs admin/support views.

ORDER/LIFECYCLE LANGUAGE (REQUIRED):
Use existing state vocabulary and transitions:
- PENDING_PAYMENT
- PAYMENT_CONFIRMED
- PROVISIONING_SCHEDULED
- PROVISIONING
- PROVISIONING_COMPLETE
- SUPPORT_QA
- READY_FOR_DELIVERY
- ACTIVE
- EXTENDED
- FAILED
- QA_FAILED
- CANCELLED
- DESTROY_FAILED
- DESTROYED

PRODUCT MODEL:
Cloud Instances product families:
- EVE-NG Community
- EVE-NG Professional
- Cisco CML
- GNS3

Sizes (same shape across families):
- Small: 8 vCPU, 16 GB RAM, 80 GB SSD/NVMe
- Medium: 16 vCPU, 32 GB RAM, 160 GB SSD/NVMe
- Large: 20 vCPU, 64 GB RAM, 200 GB SSD/NVMe

Billing options:
- Monthly
- Quarterly
- Yearly
- Optional Weekly only when explicitly configured for a specific plan

ACCESS MODEL:
- Customer does not access VM directly.
- VM remains in private networking context.
- Access is provided via WebRDP or Windows Jump Host.
- Jump host integrates with Inuvika access domain.
- Customer-facing access section must follow existing Virtual Labs access-detail conventions (credentials + copy actions + gated visibility by lifecycle state).

REQUIRED CUSTOMER PAGES:

1) Cloud Instances Marketplace Landing
- Dedicated marketplace page for Cloud Instances.
- Top filter bar with:
  - Platform/OS selector
  - Billing frequency selector
  - Sort by selector
- Main list supports either:
  - dense table pattern matching existing marketplace/admin table styling, or
  - responsive card grid that still matches existing component language.
- Each item shows:
  - family logo/icon
  - product name
  - size
  - vCPU / memory / storage
  - price
  - primary CTA: Subscribe / Deploy
- Include loading, empty, and offline/unavailable states.

2) Product Detail / Plan Selection
- User selects family, then size, then billing frequency.
- Right-side or sticky summary panel with selected configuration and price.
- Include provisioning expectation text as dynamic estimate label (not hardcoded SLA copy).
- Feature block:
  - isolated VM tenancy model
  - hosted/shared infra context
  - access via WebRDP / Jump Host
  - private networking
- CTA to continue to checkout summary.

3) Checkout / Subscription Summary (Stripe Handoff Pattern)
- Summary rows:
  - product family
  - size
  - billing frequency
  - subtotal
  - taxes placeholder
  - total due now
- Include Stripe hosted checkout handoff area consistent with current payment page style.
- Include subscription terms, cancellation note, and renewal policy copy region.
- Emphasize successful payment return path and pending callback state handling.

4) Post-Purchase Provisioning Status
- Visual stepper/timeline aligned to existing provisioning status pattern.
- Status progression should reflect current lifecycle vocabulary.
- Show estimated provisioning duration label and current state chip.
- Error path includes support CTA.
- Success path includes CTA to open instance dashboard.

5) Customer Cloud Instance Dashboard
Per instance card/row show:
- instance name
- lifecycle status chip
- IP address
- CPU / memory / storage
- product family
- size
- billing frequency
- renewal/expiry date
- actions:
  - Console (primary)
  - Renew Subscription
  - Start / Stop as disabled future controls unless backend action exists
- secondary actions:
  - Cancel subscription
  - Upgrade size (enabled only if supported; otherwise disabled/future)
- Access instructions panel:
  - Inuvika login portal link
  - Inuvika username
  - password masked/reveal pattern
  - WebRDP / Jump Host step list
- Monitoring widgets:
  - CPU usage
  - RAM usage
  - uptime
  (Render as UI placeholders if telemetry APIs are not available.)

6) Subscription Expiry Warning State
- Prominent but tasteful warning banner in dashboard.
- Should support configurable warning windows (existing product commonly uses hour-window warnings).
- Message must clearly state decommission and data loss risk if not renewed.
- Primary CTA: Renew now
- Secondary CTA: Manage subscription

7) Upgrade Size Flow
- Modal or dedicated flow for Small->Medium/Large and Medium->Large.
- Must show:
  - current plan
  - target plan
  - prorated due now
  - next recurring amount
- Require explicit confirmation before payment handoff.
- If backend upgrade endpoint is unavailable, show this as future-disabled UX with clear annotation.

REQUIRED ADMIN PAGES:

8) Admin Cloud Product Management
- Table/list consistent with existing admin inventory pages.
- Filters: family, size, frequency, active/inactive.
- Editable pricing UI treatment.
- Enable/disable plan controls.
- Metadata panel prepared for future Baremetal product type extension.

9) Admin Cloud Instance Management
- List/search/filter customer instances.
- Instance detail drawer/panel.
- Instance + subscription status.
- Actions block:
  - force stop
  - extend subscription
  - change size
  - reinstall OS
  - delete instance
- Actions without existing backend support must be rendered as disabled/future pattern.
- Log tabs/drawer:
  - audit logs
  - instance logs
  - deployment logs

RESPONSIVE BEHAVIOR:
- Preserve desktop data density and readability.
- Tablet/mobile: convert wide tables to stacked cards or controlled horizontal scroll based on current product behavior.
- Keep consistent spacing, hierarchy, and tap target sizing.

COPY DIRECTION:
- Clear, concise, operational SaaS tone.
- Infrastructure language, not consumer lifestyle tone.
- Prefer labels such as:
  - Cloud Instances
  - Renew Subscription
  - Upgrade Size
  - Provisioning
  - Ready
  - Expiring soon
  - Decommission scheduled on expiry
  - Access via Inuvika

PRICING FOR MOCKUPS (USE WHERE DEFINED):
EVE-NG Professional:
- Weekly: Small $40, Medium $60, Large $70
- Monthly: Small $100, Medium $180, Large $220
- Yearly: Small $965, Medium $1765, Large $2165

GNS3:
- Monthly: Small $90, Medium $170, Large $210

For unspecified combinations, use placeholder values and design pricing components to be clearly configurable.

EXPECTED OUTPUT:
- High-fidelity page designs for all required customer + admin views.
- Reusable component suggestions mapped to React-friendly implementation.
- State variations for hover, loading, disabled, success, empty, and error.
- Interaction notes for stepper transitions, checkout handoff, and access-credential reveal/copy behavior.
- Clear distinction between currently supported actions and future/disabled actions.
