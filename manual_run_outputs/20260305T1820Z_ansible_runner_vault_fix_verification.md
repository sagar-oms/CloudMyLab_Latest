# Ansible Runner Vault/Callback Fix Verification

## Code Changes Validated
1. `run_ansible_job` now unsets empty `ANSIBLE_VAULT_PASSWORD_FILE` for subprocess execution.
2. `run_ansible_job` now respects already-received callback outcomes (does not overwrite terminal callback result).
3. `AWXService` now injects `awx_job_id`/`tower_job_id` into launch payload so playbook callback can correlate to the correct job.

## Automated Tests
- `apps/awx/tests/test_tasks_ansible_runner.py` (2 tests): PASS
- `apps/awx/tests/test_webhook_awx.py` + `test_tasks_ansible_runner.py`: PASS

## Live Verification (Real Order)
- Order: `e14f5aa6-579a-4604-8fef-0005b12c049c`
- Retry launched job: `1772735502`
- Observed result:
  - `AWXWebhookLog.status = failure`
  - `AWXJob.status = FAILURE`
  - `Order.state = FAILED`
  - `OrderItem.state = FAILED`
- Runner log confirms vault-script error is gone.
- Current failure is now the next real gate: missing credential config (`EVENG_HOST` etc.).

## Key Outcome
- Original vault env issue is resolved.
- Lifecycle now reflects callback truth correctly.
- Remaining blocker is infrastructure credential/config availability, not runner orchestration.
