# Admin Lab Marketplace Management Design

## Goal
Enable admin-side management of marketplace lab content and availability so that labs can remain visible in customer marketplace while being marked offline and blocked from scheduling/checkout.

## Scope
- Admin can manage for each lab/product:
  - Live/offline marketplace status
  - Price per day
  - Default duration days
  - About this lab
  - Technical specs
  - What you will learn
  - Category
  - Label
  - Level
  - Image (upload and URL)
  - Auto-generate image (open-source hosted provider)
- Customer marketplace shows offline labs with offline badge and blocks scheduling/checkout.

## Data Model
Extend `apps.products.models.Product` with explicit marketplace fields:
- `marketplace_status` (`LIVE` / `OFFLINE`)
- `display_category`
- `display_label`
- `skill_level`
- `about`
- `technical_specs` (JSON array of strings)
- `learning_outcomes` (JSON array of strings)
- `thumbnail_url` (optional)
- `thumbnail_image` (uploaded file)
- `thumbnail_focus_x`, `thumbnail_focus_y` (for fit/crop targeting)

`is_active` remains the hard catalog visibility gate:
- `is_active = false`: hidden from customer marketplace.
- `is_active = true` + `marketplace_status = OFFLINE`: visible but non-orderable.

## API Changes
- Extend existing product serializers for customer/admin responses with new marketplace fields.
- Add admin endpoints:
  - `PATCH /api/v1/admin/products/<product_id>`
  - `POST /api/v1/admin/products/<product_id>/image-upload` (multipart)
  - `POST /api/v1/admin/products/<product_id>/image-autogenerate`
- Offline enforcement:
  - `GET /api/v1/products/<product_id>/schedule-slots` returns `409` when offline.
  - Order creation rejects offline products in order service.

## Image Pipeline
For upload and generated images:
- Validate file type and size.
- Normalize to required ratio (16:9) and output quality.
- Save processed file to product media path.
- Persist URL reference usable by frontend.

Auto-generate image:
- Use hosted open-source model provider (Hugging Face Inference API).
- Build prompt from product fields (name/category/level/about/specs/outcomes).
- Store generated image through same normalization pipeline.

## Frontend Changes
Admin:
- New inventory page: `/admin/labs`
  - Search, quick status toggle, key columns, manage action.
- New editor page: `/admin/labs/[productId]`
  - Full content editing and image controls.
  - Live marketplace preview card.

Customer:
- Marketplace list: show `OFFLINE` badge when applicable.
- Detail page: show offline banner; disable schedule checks and checkout actions.

## Validation & Error Handling
- Backend validates positive price/duration and non-empty list entries for specs/outcomes.
- Offline errors use explicit message for UI display.
- Image endpoints return structured errors on validation/generation failures.

## Verification
- Backend tests for:
  - Admin patch/update success
  - Offline visible but blocked behavior
  - Image upload processing
  - Image auto-generation integration path
- Frontend verification:
  - Admin edit/persist flow
  - Offline badges and disabled customer actions
