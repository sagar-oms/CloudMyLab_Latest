# AWX Smoke Report (UTC 2026-03-03T18:26Z)

## Scope
- Validate real AWX launch path from backend scheduler.
- Validate callback processing and order lifecycle transition.

## Preconditions
- `STRIPE_MOCK_MODE=false`
- `AWX_MOCK_MODE=false`
- `AWX_BASE_URL=http://192.168.68.151`
- `AWX_DEFAULT_PROVISION_TEMPLATE_ID=65`
- `AWX_DEFAULT_DESTROY_TEMPLATE_ID=66`
- `AWX_CALLBACK_URL=http://192.168.68.91:8000/api/v1/webhooks/awx`

## Runtime checks
- `/api/v1/integrations/status` showed AWX ready (`launch_mode=awx`, `real_awx_ready=true`).
- AWX templates reachable:
  - `65` -> `cml-gkochar-provision` (`provision.yml`)
  - `66` -> `cml-gkochar-destroy` (`destroy.yml`)
- Callback endpoint reachable and accepting POST with AWX token.

## Smoke execution
- Created test order: `b40a7781-5cef-4204-a3f2-1dde9eef6684`
- Item: `27891365-b112-4099-b02e-1a004cc1d989`
- Product: `Demo Network Lab`
- Forced due provisioning and triggered scheduler task.
- AWX job created: `3484`

## Observed result
- AWX launch succeeded.
- AWX external job status became `failed`.
- Backend AWX job row stayed `RUNNING` and no webhook log entry was created.
- Order remained `PROVISIONING`.

## Root-cause evidence
- AWX stdout tail:
  - `AnsibleUndefinedVariable: 'EVENG_HOST' is undefined`
  - Failure occurred in playbook task `Render config from credential store vars`.
- Attached AWX credential injectors currently expose lower-case keys:
  - EVE-NG: `eveng_ip`, `eveng_api_user`, `eveng_api_pass`
  - Inuvika: `inuvika_host`, `inuvika_admin_user`, `inuvika_admin_password`
  - OpenStack: `auth_url`, `app_cred_id`, `app_cred_secret`
- Existing playbook config expected upper-case keys (`EVENG_HOST`, etc.), causing hard fail before callback role.

## Corrective changes prepared in workspace
- Added compatibility mapping in `awx/files/config.yml.j2` so it accepts both upper-case and current lower-case credential keys.
- Added EVE-NG topology resolution hardening in `awx/roles/eveng/tasks/main.yml`:
  - supports `files/labs/<lab_name>.zip` and `files/<lab_name>.zip`
  - auto-discovers `.unl` inside extracted zip.

## Next verification
- Sync AWX Project so AWX uses updated playbook files from this workspace/repo revision.
- Re-run same smoke. Expected next likely failure category (if any): missing lab zip/topology mapping rather than credential var undefined.
