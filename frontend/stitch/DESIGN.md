# Design System: CloudMyLab Premium SaaS Dashboard
**Project ID:** 15994102999124850561

## 1. Visual Theme and Atmosphere
The interface is mission-critical, high-performance, and premium. It follows a "Slate & Glow" aesthetic: deep dark surfaces inspired by Stripe and Linear, accented with vibrant semantic glows for real-time states. High density, technical precision, and minimalist elegance.

## 2. Color Palette and Roles
- **Primary Background**: `Slate 950` (#020617)
- **Surface Layer**: `Slate 900` / `Slate 800` for cards and modals.
- **Primary Accent**: `Indigo 600` / `Violet 500` for actions.
- **Typography**: `Gray 50` (Primary) / `Slate 400` (Secondary).
- **Semantic Glows**:
  - `ACTIVE`: Emerald 500 Glow
  - `PROVISIONING`: Indigo 600 Pulse
  - `QA_FAILED`: Amber 500 Outline
  - `FAILED`: Rose 500 Solid
  - `SUPPORT_QA`: Violet 400 Glow

## 3. Typography Rules
- **Sans**: Inter (Geometric) for all UI, inputs, and headings.
- **Mono**: JetBrains Mono for Technical IDs, timestamps, and Metadata.
- **Scale**: Minor Third (1.2x). Base 16px.

## 4. Component Stylings
- **Buttons**: `rounded-xl`, high contrast. Subtle scale shift on hover.
- **Cards**: `rounded-xl`, 1px subtle border, optional glassmorphism on dashboards.
- **Tables**: Maximum density, 14px Inter text, semantic status chips (pill-shaped).
- **Modals**: Semi-transparent backdrop, centered, focused hierarchy.
- **Glows**: 4px blur outer glow for "Active" or "Critical" high-interest items.

## 5. Layout Principles
- Persistent sidebar on both Customer and Staff views.
- Top header with role-badges and situational actions.
- KPI rows for instant snapshot of state.
- Vertical timelines for auditability.

## 6. Design System Notes for Stitch Generation
Use this exact block in Stitch prompts:

- Platform: Web, Desktop-first responsive.
- Mood: Ultra-premium dark mode (Slate 950), high-density, mission-critical.
- Aesthetic Target: Stripe/Linear level polish.
- Background: Slate 950. Surfaces: Slate 900 with subtle borders.
- Typography: Inter (UI/Headings), JetBrains Mono (Technical/Logs).
- Status Colors: Success Green (#10b981), Warning Amber (#f59e0b), Error Rose (#f43f5e), Info Indigo (#6366f1).
- Radius: rounded-xl (12px) for cards, rounded-lg (8px) for inputs.
- Elevation: 1px borders, subtle z-axis translate on hover, glow effects for active states.
- Accessibility: High contrast ratios, clear focus states, semantic HTML structure.
