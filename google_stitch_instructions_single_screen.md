Single-Screen Stitch Prompt (Cloud Instances)

Use this prompt format to generate one screen at a time for CloudMyLab "Cloud Instances".
Do not generate multiple pages in one run.

NON-NEGOTIABLE CONSTRAINTS:
- Must look like a native extension of the existing CloudMyLab app.
- Keep current dark premium design language and component behavior.
- Do not invent backend fields, actions, or endpoints.
- Unsupported actions must be shown as disabled/future UI.
- Keep customer and admin role experiences separate.

DESIGN SYSTEM (REQUIRED):
- Platform: Web, desktop-first responsive.
- Mood: Ultra-premium dark mode (Slate 950), high-density, mission-critical.
- Background: Slate 950. Surfaces: Slate 900 with subtle borders.
- Typography: Inter (UI), JetBrains Mono (technical/log values).
- Status Colors: Success #10b981, Warning #f59e0b, Error #f43f5e, Info #6366f1.
- Radius: rounded-xl (cards), rounded-lg (inputs).
- Elevation: subtle borders, minimal glow for active/high-interest states.

LIFECYCLE LABELS (USE EXACTLY):
PENDING_PAYMENT, PAYMENT_CONFIRMED, PROVISIONING_SCHEDULED, PROVISIONING,
PROVISIONING_COMPLETE, SUPPORT_QA, READY_FOR_DELIVERY, ACTIVE, EXTENDED,
FAILED, QA_FAILED, CANCELLED, DESTROY_FAILED, DESTROYED.

OUTPUT FORMAT (REQUIRED):
1. High-fidelity single page design
2. Component breakdown (React-friendly)
3. State variants (hover/loading/empty/error/disabled/success)
4. Interaction notes
5. Explicit "future/disabled" tagging for unsupported actions

--------------------------------------------------
SCREEN TEMPLATE (EDIT THIS BLOCK PER ITERATION)
--------------------------------------------------
Screen Name: <one screen only>
Role: <customer|admin>
Primary Goal: <what user needs to complete>
Route Context: <target route name/path concept>

Data/Fields to show:
- <field 1>
- <field 2>

Allowed Actions:
- <action 1>
- <action 2>

Future/Disabled Actions:
- <action A>
- <action B>

Required States:
- loading
- empty
- success
- error
- disabled

Copy Tone:
- concise, operational, infrastructure-focused

--------------------------------------------------
READY-TO-RUN: ITERATION 1
--------------------------------------------------
Screen Name: Cloud Instances Marketplace Landing
Role: customer
Primary Goal: Let customer discover and select a Cloud Instance plan quickly.
Route Context: customer marketplace area for Cloud Instances

Data/Fields to show:
- Product family (EVE-NG Community, EVE-NG Professional, Cisco CML, GNS3)
- Size (Small/Medium/Large)
- vCPU, RAM, storage
- Billing frequency
- Price
- Availability/status chip

Allowed Actions:
- Filter by platform/family
- Filter by billing frequency
- Sort results
- Primary CTA: Subscribe/Deploy (for available plans)

Future/Disabled Actions:
- Any direct VM lifecycle controls (start/stop/reinstall) on this page

Required States:
- loading skeleton for list
- empty state for no matching filters
- unavailable/offline plan state
- hover/focus states for cards/rows and CTAs

Copy Tone:
- clear, concise, operational
- labels like "Cloud Instances", "Provisioning", "Ready", "Expiring soon", "Access via Inuvika"

Pricing to render where defined:
- EVE-NG Professional:
  - Weekly: Small $40, Medium $60, Large $70
  - Monthly: Small $100, Medium $180, Large $220
  - Yearly: Small $965, Medium $1765, Large $2165
- GNS3:
  - Monthly: Small $90, Medium $170, Large $210
- Use configurable placeholders for unspecified combinations.

Responsive behavior:
- Desktop: dense table or card-grid matching current style
- Tablet/mobile: stacked cards or controlled horizontal scroll preserving readability

Final instruction to Stitch:
Design this single screen only. Keep it fully consistent with the existing CloudMyLab UI language and implementation constraints.
