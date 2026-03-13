# Cloud Instances Stitch Plan

## 1. Vision
Generate Cloud Instances screens as a native extension of CloudMyLab's existing customer/admin UX.

## 2. Stitch Project
- Preferred: dedicated Stitch project for Cloud Instances
- Config source: `stitch.json`
- Current fallback project ID: `15994102999124850561`

## 3. Scope (Cloud Instances Screens)
Customer
- [x] cloud-instances-marketplace
- [ ] cloud-instances-plan-detail
- [ ] cloud-instances-checkout-summary
- [ ] cloud-instances-provisioning-status
- [ ] cloud-instances-dashboard
- [ ] cloud-instances-expiry-warning
- [ ] cloud-instances-upgrade-flow

Admin
- [ ] admin-cloud-products
- [ ] admin-cloud-instances

## 4. API/Contract Guardrails
- Do not invent backend endpoints or mutating actions.
- Tag unsupported controls as `future/disabled`.
- Preserve role boundaries (customer vs admin).
- Keep status/state labels aligned to existing order lifecycle enums.

## 5. Generation Order
1. cloud-instances-marketplace
2. cloud-instances-plan-detail
3. cloud-instances-checkout-summary
4. cloud-instances-provisioning-status
5. cloud-instances-dashboard
6. cloud-instances-expiry-warning
7. cloud-instances-upgrade-flow
8. admin-cloud-products
9. admin-cloud-instances

## 6. Process Rule
- Use one screen per Stitch run.
- After each generation:
  - save artifacts into `queue/`
  - promote approved HTML to `site/public/`
  - update `next-prompt.md` for the next screen
