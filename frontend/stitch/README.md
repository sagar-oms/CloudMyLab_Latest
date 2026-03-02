# Stitch Workspace

This folder is prepared for the Stitch build loop workflow.

## Files
- `SITE.md`: sitemap, API mapping, and generation roadmap.
- `DESIGN.md`: canonical design language and Stitch generation constraints.
- `next-prompt.md`: baton file for the next Stitch-generated screen.

## Source Contracts
- `docs/api/openapi.json`
- `docs/api/ui-api-contract-summary.md`
- `docs/project-plan.md`

## Notes
- Keep pages strictly mapped to real backend endpoints.
- Do not add fields, actions, or flows not present in API contract/tests.
- Update `next-prompt.md` each iteration to continue loop-based generation.
