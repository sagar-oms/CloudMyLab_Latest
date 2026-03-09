# CloudMyLab Live Verification Report (Ansible Runner Backend)

## Run Metadata
- UTC run time: 2026-03-05 18:05 to 18:07
- Scope: Real order retry path with direct Ansible runner (no AWX launch)
- Trigger type: Admin retry provisioning (`FULL_RETRY`)
- Order: `4147888f-cee8-436a-b414-d9be1c947489` (customer `kochar.gurpreet@gmail.com`)
- Product: Demo Network Lab / Cisco Firepower Lab

## Preconditions Check
1. Containers up: `backend`, `celery_worker`, `celery_beat`, `ansible_worker`, `db`, `redis`, `frontend`.
2. Integrations status:
   - `stripe.mode = real`
   - `awx.launch_mode = ansible`
   - `awx.real_awx_ready = true`

## Actions Executed
1. Retried failed order via service path (`retry_provisioning(..., strategy='FULL_RETRY')`).
2. New provision job launched: `awx_job_id=1772734897`.
3. Observed immediate transition sequence:
   - `FAILED -> PROVISIONING_SCHEDULED` (staff)
   - `PROVISIONING_SCHEDULED -> PROVISIONING` (system)
   - `PROVISIONING -> FAILED` (runner callback mapped through AWX webhook handler)

## Result
- Final order state: `FAILED`
- Final order item state: `FAILED`
- Job status: `FAILURE`
- Failure step: `ansible_playbook`

## Failure Evidence
- Runner log artifact: `runner/logs/1772734897.log`
- Error excerpt:
  - `Error in vault password file loading (default): Problem running vault password script /playbooks/projects/virtual-labs ([Errno 13] Permission denied)`
- DB callback evidence:
  - `AWXWebhookLog` entry exists for `awx_job_id=1772734897` with `status=failure`

## Interpretation
- Direct runner execution path is functioning end-to-end (queue dispatch -> ansible execution -> callback handling -> lifecycle state transition).
- Provisioning is blocked before playbook tasks begin due to vault password config behavior (`ANSIBLE_VAULT_PASSWORD_FILE` interpreted as executable/script target).

## Required Fix Before Next Live Run
1. Ensure `ANSIBLE_VAULT_PASSWORD_FILE` is not exported when unused (unset, not blank).
2. Harden runner task environment to remove empty `ANSIBLE_VAULT_PASSWORD_FILE` before invoking `ansible-playbook`.
3. Re-run same order retry after fix and verify playbook reaches first real infrastructure step.

