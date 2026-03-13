---
page: cloud-instances-marketplace
---
Design a high-fidelity **single screen** for CloudMyLab: **Cloud Instances Marketplace Landing**.

**DESIGN SYSTEM (REQUIRED):**
- Platform: Web, Desktop-first responsive.
- Mood: Ultra-premium dark mode (Slate 950), high-density, mission-critical.
- Aesthetic Target: Stripe/Linear level polish.
- Background: Slate 950. Surfaces: Slate 900 with subtle borders.
- Typography: Inter (UI/Headings), JetBrains Mono (Technical/Logs).
- Status Colors: Success Green (#10b981), Warning Amber (#f59e0b), Error Rose (#f43f5e), Info Indigo (#6366f1).
- Radius: rounded-xl (12px) for cards, rounded-lg (8px) for inputs.
- Elevation: 1px borders, subtle hover depth, restrained glow for active states.
- Accessibility: high contrast, clear focus states, semantic structure.

**Role:** Customer
**Goal:** Let customer discover/select Cloud Instance plans quickly.

**Page Structure:**
1. Header region: title + short operational subtitle.
2. Filter bar:
   - Product family/platform
   - Billing frequency
   - Sort selector
3. Main listing region (dense table or card grid consistent with current CloudMyLab style):
   - family icon/logo
   - product family
   - size (Small/Medium/Large)
   - vCPU, RAM, storage
   - billing frequency
   - price
   - availability/status chip
   - CTA: Subscribe/Deploy
4. Support states:
   - loading skeleton
   - empty filtered result
   - unavailable/offline plans

**Product Families:** EVE-NG Community, EVE-NG Professional, Cisco CML, GNS3

**Sizing:**
- Small: 8 vCPU, 16 GB RAM, 80 GB SSD/NVMe
- Medium: 16 vCPU, 32 GB RAM, 160 GB SSD/NVMe
- Large: 20 vCPU, 64 GB RAM, 200 GB SSD/NVMe

**Pricing Examples:**
- EVE-NG Professional:
  - Weekly: Small $40, Medium $60, Large $70
  - Monthly: Small $100, Medium $180, Large $220
  - Yearly: Small $965, Medium $1765, Large $2165
- GNS3:
  - Monthly: Small $90, Medium $170, Large $210
- Other combinations can use explicit placeholders.

**Rules:**
- Design this single screen only.
- Do not add direct VM lifecycle controls here (start/stop/reinstall).
- Keep copy concise and infrastructure-focused.
