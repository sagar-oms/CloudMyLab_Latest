# Design System: CloudMyLab SaaS Dashboard
**Project ID:** TBD

## 1. Visual Theme and Atmosphere
The interface should feel precision-engineered, calm, and premium. Use a clean enterprise rhythm with clear visual hierarchy, disciplined density, and subtle depth. Prioritize legibility and trust over decoration. The style target is modern SaaS quality similar to Stripe, Linear, and Vercel.

## 2. Color Palette and Roles
- Deep Ink Blue (`#0E1320`) for primary text and high-contrast heading content.
- Cloud White (`#FFFFFF`) for elevated surfaces such as cards and modals.
- Mist Gray (`#F7F8FA`) for app background and low-noise canvas regions.
- Steel Border (`#D9DFEA`) for separators, table dividers, and input outlines.
- Signal Blue (`#0A66FF`) for primary actions, active states, and key interactive elements.
- Teal Accent (`#0FB5A8`) for supporting emphasis, secondary highlights, and selected data markers.
- Success Green (`#1F9D63`) for successful states and positive outcomes.
- Warning Amber (`#D08A00`) for caution and pending attention.
- Critical Red (`#D14343`) for destructive actions, failures, and blocking errors.
- Info Blue (`#2C7EF8`) for neutral informational notices.

Dark mode equivalents:
- Night Base (`#0B0F17`), Night Surface (`#121826`), Night Subtle (`#1B2435`)
- Night Text Primary (`#E8EDF8`), Night Text Secondary (`#9AA7BE`)
- Night Border (`#2A3650`)
- Primary Accent (`#5B8CFF`), Secondary Accent (`#2ED3C5`)

## 3. Typography Rules
- Display and section headlines: Space Grotesk, semibold to bold.
- Body, labels, table text: IBM Plex Sans, regular to medium.
- Diagnostics and IDs: JetBrains Mono, regular.
- Scale: 12, 14, 16, 18, 20, 24, 30, 36.
- Use compact letter spacing for large headings and neutral spacing for body text.

## 4. Component Stylings
- Buttons: Subtly rounded corners, high contrast, no heavy gradients, precise hover lift.
- Cards and containers: Softly rounded panels with low-noise shadows and clean borders.
- Inputs and forms: Quiet background with clear focus ring in primary accent.
- Tables: Dense but readable rows, sticky headers, clear status chips, explicit empty states.
- Modals and drawers: Focused hierarchy, strong title zone, low-distraction body spacing.
- Badges: Pill-shaped status indicators mapped directly to backend enum values.
- Skeleton loaders: Light pulse and block-level placeholders matching final layout geometry.

## 5. Layout Principles
- Use a consistent 4-point spacing grid.
- Favor strong top-level hierarchy: page title, key actions, metrics, then details.
- Use asymmetry only where it improves scanning, not for novelty.
- Keep navigation persistent and role-specific.
- Maintain responsive behavior from desktop to mobile without dropping critical actions.

## 6. Design System Notes for Stitch Generation
Use this exact block in Stitch prompts:

- Platform: Web, desktop-first responsive.
- Mood: Premium enterprise SaaS, minimal, high clarity, calm confidence.
- Background: Mist Gray (`#F7F8FA`) with elevated Cloud White (`#FFFFFF`) surfaces.
- Primary action color: Signal Blue (`#0A66FF`), hover slightly darker.
- Secondary accent: Teal Accent (`#0FB5A8`) for supporting highlights only.
- Text: Deep Ink Blue (`#0E1320`) primary, muted gray for secondary text.
- Borders: Steel Border (`#D9DFEA`) thin and consistent.
- Status colors: Success `#1F9D63`, Warning `#D08A00`, Error `#D14343`, Info `#2C7EF8`.
- Typography: Space Grotesk for headings, IBM Plex Sans for UI/body, JetBrains Mono for IDs.
- Radius: 6px inputs, 10px cards, 14px modals, pill chips for status.
- Elevation: subtle shadows only, never heavy/glassy effects.
- Components to favor: data tables, KPI cards, timeline/activity feed, structured forms, tabbed detail views.
- Accessibility: maintain strong contrast, visible focus states, readable type size, clear error messaging.
- Style guardrails: avoid template-looking layouts, avoid generic bootstrap visuals, avoid decorative clutter.
