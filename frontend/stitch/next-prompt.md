---
page: customer-order-detail
---

Design a premium, high-fidelity "Order Detail / Lab Explorer" page for CloudMyLab Customers.

**DESIGN SYSTEM (REQUIRED):**
- Platform: Web, Desktop-first responsive.
- Mood: Ultra-premium dark mode (Slate 950), high-density, mission-critical.
- Aesthetic Target: Stripe/Linear level polish.
- Background: Slate 950. Surfaces: Slate 900 with subtle borders.
- Typography: Inter (UI/Headings), JetBrains Mono (Technical/Logs).
- Status Colors: Success Green (#10b981), Warning Amber (#f59e0b), Error Rose (#f43f5e), Info Indigo (#6366f1).
- Radius: rounded-xl (12px) for cards, rounded-lg (8px) for inputs.
- Elevation: 1px borders, subtle z-axis translate on hover, glow effects for active states.
- Accessibility: High contrast ratios, clear focus states, semantic HTML structure.

**Page Structure & Features:**
1. **Header**: Breadcrumbs [Dashboard > Order #ID], Status Badge (e.g., ACTIVE, PROVISIONING).
2. **Main Content Grid**:
   - **Lab Info Card**: Product thumbnail, name, booked duration (countdown).
   - **Connection Panel**: Visible only if state is ACTIVE. Shows URL and Credentials (masked with copy icons).
   - **Resource Metadata**: Displays VM ID, IP, and Network details from the `infrastructure` schema.
3. **Actions Sidebar**:
   - "Extend Lab Time" (CTA).
   - "Download VPN Config".
   - "Open Console/Terminal" (Primary CTA).
4. **Bottom Section**:
   - "Session Timeline": Detailed audit log for this specific order.

**Integration Mapping**:
- `GET /api/v1/orders/{order_id}`
- `POST /api/v1/orders/{order_id}/extend`
- Handle state transitions visually (e.g., show a pulse during `PROVISIONING`).
