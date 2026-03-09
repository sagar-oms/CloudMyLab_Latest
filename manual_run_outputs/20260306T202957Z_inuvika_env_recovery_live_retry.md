# CloudMyLab Live Verification Report (Post .env Recovery)

## UTC Timestamp
- Generated: 20260306T202957Z

## Scope
- Verify restored `.env` is usable.
- Verify Inuvika admin API authentication from `ansible_worker`.
- Verify real provisioning execution with new runner pipeline and callback processing.

## Environment Checks
- `.env` restored from running backend container env and reloaded via container recreate.
- Inuvika API probe:
  - Endpoint: `/ovd/service/admin/organizations_list`
  - Result: `HTTP 200`

## Live Provisioning Test
- Target order: `e3b62627-eac6-4aae-8179-35d1d84c5b18` (`#CML-C5B18`)
- Target item: `55c814b3-5ad7-4611-b0c9-4a3c83cc58ad`
- Legacy stuck job: `awx_job_id=3492` (pre-runtime-credential payload)
- Fresh launched job:
  - DB id: `a706e3f4-632e-409b-924a-0c294b8449f4`
  - AWX/runner id: `1772829202`

## Observed Result
- Job status: `SUCCESS`
- Callback processed: yes
- Order state moved to: `SUPPORT_QA`
- Item state moved to: `PROVISIONING_COMPLETE`
- Step statuses:
  - `eveng_user: success`
  - `eveng_lab: success`
  - `openstack: success`
  - `inuvika: success`
- Runner log path: `/tmp/ansible-job-logs/1772829202.log`
- Log evidence includes full Inuvika task chain (`organization_add`, `organization_select`, `user_add`, group/app publish, final success).

## State History Evidence (latest)
- `PROVISIONING -> PROVISIONING_COMPLETE` with note `AWX provision success (1772829202)`
- `PROVISIONING_COMPLETE -> SUPPORT_QA` with note `QA checklist initialized after provisioning completion`

## Notes
- There are additional historical `PROVISIONING` items with stale RUNNING jobs launched before runtime credentials were attached.
- Recommended cleanup path: relaunch fresh provisioning jobs per affected item using current pipeline.
