# Ansible Runner Issue Resolution Report

## Issue
Order provisioning failed immediately with:
- vault password script error due to empty `ANSIBLE_VAULT_PASSWORD_FILE` env var.

## Fixes Applied
1. Runner task now removes empty `ANSIBLE_VAULT_PASSWORD_FILE` from subprocess env.
2. Runner task now respects pre-existing webhook callback outcomes and does not overwrite callback-driven status.
3. Launch payload now includes `awx_job_id` and `tower_job_id` for callback correlation in runner mode.
4. Runtime credential vars are now injected from environment into ansible extra vars.

## Automated Verification
- `pytest /app/apps/awx/tests/test_tasks_ansible_runner.py` => PASS
- `pytest /app/apps/awx/tests/test_webhook_awx.py /app/apps/awx/tests/test_tasks_ansible_runner.py` => PASS

## Live Verification
Retried real order `e14f5aa6-579a-4604-8fef-0005b12c049c`.
- New job: `1772735118`
- Vault error: **not present**
- Callback correlation: **working**
- Final state: `FAILED` (accurate)
- Failure cause now advanced to next gate:
  - missing `OPENSTACK_AUTH_URL` (credential assertion in playbook)

## Required User Action
Populate missing provisioning credentials in `.env` and restart `backend` + `ansible_worker`:
- OpenStack:
  - `OPENSTACK_AUTH_URL`
  - `OPENSTACK_APP_CRED_ID`
  - `OPENSTACK_APP_CRED_SECRET`
  - `OPENSTACK_PROJECT_NAME`
  - `OPENSTACK_PROJECT_DOMAIN_NAME` (optional if Default)
  - `OPENSTACK_REGION_NAME` (optional if RegionOne)
- Inuvika:
  - `INUVIKA_HOST`
  - `INUVIKA_ADMIN_USER`
  - `INUVIKA_ADMIN_PASSWORD`

After that, re-run retry provisioning; flow should move past credential validation into real infrastructure steps.
