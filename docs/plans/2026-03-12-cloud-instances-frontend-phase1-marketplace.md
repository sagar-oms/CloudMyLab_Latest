# Cloud Instances Frontend - Phase 1 (Marketplace) Implementation

## Scope
- Implement the Cloud Instances marketplace screen from approved reference design.
- Keep existing `/marketplace` (Learning/Virtual Labs) unchanged.
- Connect live Cloud Instances customer APIs for catalog and checkout handoff.

## Implemented
- New customer marketplace route: `/cloud-instances/marketplace`.
- New index redirect: `/cloud-instances` -> `/cloud-instances/marketplace`.
- API wiring for:
  - `GET /api/v1/cloud-instances/families`
  - `GET /api/v1/cloud-instances/plans`
  - `POST /api/v1/cloud-instances/checkout/session`
- Subscribe CTA now creates checkout session and redirects to Stripe `checkout_url`.
- Added customer navigation entry for Cloud Instances in sidebar and mobile nav.
- Added route header metadata for `/cloud-instances*`.

## Files Changed
- `frontend/lib/cloudInstances.ts`
- `frontend/app/cloud-instances/page.tsx`
- `frontend/app/cloud-instances/marketplace/page.tsx`
- `frontend/components/layout/Sidebar.tsx`
- `frontend/components/layout/Header.tsx`
- `frontend/stitch/cloudinstances/SITE.md`
- `docs/plans/2026-03-12-cloud-instances-frontend-phase1-marketplace.md`

## UX States Delivered
- Auth-required gate (prompt to login if token missing)
- Loading skeleton rows
- Empty filtered result
- API error state
- Checkout status banner (`?checkout=success` / `?checkout=cancelled`)
- In-row action pending state for Subscribe button

## Contract/Behavior Notes
- Billing tab defaults to monthly and auto-falls back to available interval if missing.
- Search filters client-side across family/name/size/description.
- Success/cancel URLs currently route back to marketplace query-state banners.
- Scheduler lead-time and booking-window badges are shown from `GET /api/v1/integrations/status`.

## Verification
Commands run in containerized environment:
- `docker compose exec frontend npm run lint` -> pass
- `docker compose exec frontend npm run build` -> pass

## Risks / Assumptions
- Checkout success currently returns user to marketplace with status banner; dedicated post-purchase provisioning/status screen is still pending.
- Row-level plan availability is based on active plan feed (`active=true`), so inactive plans are not currently rendered as disabled rows.
- Plan sorting is by ascending price within selected billing interval.

## Next Logical Step
- Implement `/cloud-instances/subscriptions` status dashboard using:
  - `GET /api/v1/cloud-instances/subscriptions`
  - `GET /api/v1/cloud-instances/resources`
  - power/cancel/renew actions where applicable.

## Revision - UX Filter Alignment (Follow-up)
- Updated top family filters to fixed categories (always visible):
  - EVE-NG Community
  - EVE-NG Professional
  - GNS3
  - Cisco CML
- Updated billing filter tabs to:
  - Weekly
  - Monthly
  - Yearly
- Updated table behavior to always render three flavor rows for selected family + billing:
  - Small
  - Medium
  - Large
- If a plan combo is missing from backend data, row remains visible with placeholder pricing and disabled `Coming Soon` action.
- Family tab labels now source from `GET /api/v1/cloud-instances/families` so admin family display-name edits reflect on customer marketplace.
