# Design System: CloudMyLab Premium SaaS Dashboard (Cloud Instances Workspace)

## 1. Visual Theme and Atmosphere
Mission-critical, high-performance premium interface. Keep the existing "Slate & Glow" look from CloudMyLab: dark technical surfaces, semantic status emphasis, and dense enterprise layout.

## 2. Color Palette and Roles
- Primary Background: Slate 950 (#020617)
- Surface Layer: Slate 900 / Slate 800
- Primary Accent: Indigo/Violet action accents
- Typography: Gray 50 primary, Slate 400 secondary
- Semantic States:
  - Success: #10b981
  - Warning: #f59e0b
  - Error: #f43f5e
  - Info: #6366f1

## 3. Typography Rules
- Sans: Inter for all UI text and headings.
- Mono: JetBrains Mono for technical values, IDs, timestamps, and logs.
- Density: desktop-first, high information density.

## 4. Component Styling
- Cards: rounded-xl, subtle border, dark surface.
- Buttons: rounded-xl primary actions, high contrast.
- Inputs: rounded-lg, clear focus ring.
- Tables: dense enterprise rows with status chips.
- Status Chips: pill style, uppercase compact labels.

## 5. Layout Principles
- Role-specific navigation and page structure.
- Strong left-to-right hierarchy for data-heavy workflows.
- Keep actions close to related data rows/cards.
- Preserve existing CloudMyLab spacing cadence and alignment.

## 6. Stitch Prompt Block (Copy Into Every Screen Prompt)
- Platform: Web, Desktop-first responsive.
- Mood: Ultra-premium dark mode (Slate 950), high-density, mission-critical.
- Aesthetic Target: Stripe/Linear level polish.
- Background: Slate 950. Surfaces: Slate 900 with subtle borders.
- Typography: Inter (UI/Headings), JetBrains Mono (Technical/Logs).
- Status Colors: Success Green (#10b981), Warning Amber (#f59e0b), Error Rose (#f43f5e), Info Indigo (#6366f1).
- Radius: rounded-xl (12px) for cards, rounded-lg (8px) for inputs.
- Elevation: 1px borders, subtle hover depth, restrained glow for active states.
- Accessibility: high contrast, clear focus states, semantic structure.
