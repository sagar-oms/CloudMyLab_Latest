# Cloud Instances Stitch Workspace

Dedicated Stitch-loop workspace for Cloud Instances UI generation.

## Purpose
Use this folder to iterate screen-by-screen for Cloud Instances without mixing prompts/artifacts with the existing Stitch workspace.

## Files
- `SITE.md`: Cloud Instances sitemap, API mapping notes, and generation order.
- `DESIGN.md`: canonical visual constraints (must be embedded in every prompt).
- `next-prompt.md`: baton file for the next single screen to generate.
- `stitch.json`: Stitch project bootstrap config (`projectId` required by loop tooling).
- `queue/`: staging for generated HTML/screenshots.
- `site/public/`: promoted pages after review/integration.

## Quick Start
1. Authenticate Stitch MCP in your Codex environment.
2. Create or choose a Stitch project.
3. Set `stitch.json.projectId`.
4. Run generation using `next-prompt.md` (single screen only).
5. Save generated HTML to `queue/`, then promote to `site/public/`.
6. Update `next-prompt.md` for the next screen.

## Note
Automatic project creation from this session failed with `Auth required` from Stitch MCP.
