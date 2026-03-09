# AWX End-to-End Smoke Report (UTC 2026-03-03T19:01:36Z)

## Skill Used
- cml-e2e-real-workflow

## Readiness
- /api/v1/integrations/status: stripe.mode=real, awx.launch_mode=awx, awx.real_awx_ready=true
- Scheduler lead time: 120 minutes

## Execution Summary (latest run)
- Customer login: success (customer@example.com)
- Staff login: success (support@example.com)
- Order created: 5e3b623b-c875-4c25-a81d-59bed83aa55b
- Order item: a7e44bdb-bf55-485c-a0ab-0c68254a955f
- Checkout session created: success
- Stripe CLI trigger: succeeded, but no order state transition observed during initial 2-minute poll.
- Signed Stripe webhook fallback (valid signature): {"received":true}
- Payment confirmed at: 2026-03-03T18:53:41.586960Z
- Provisioning launched at: 2026-03-03T18:54:00.198123Z

## Final Outcome
- order_id: 5e3b623b-c875-4c25-a81d-59bed83aa55b
- order_number: N/A (not modeled)
- final_state: PROVISIONING
- activation_pending_due_future_start: yes
- lab_start_time: 2026-03-03T20:52:38Z

## AWX Evidence
- Backend AWX job row: awx_job_id=3488, status=RUNNING
- AWX API job status: id=3488, name=cml-gkochar-provision, status=failed, finished=2026-03-03T18:54:14.428837Z, elapsed=5.44s
- AWX stdout tail shows failure before callback role:
  - AnsibleUndefinedVariable: 'EVENG_HOST' is undefined
- Backend webhook ingestion evidence for this order item:
  - AWXWebhookLog count = 0

## Reproduction Consistency
- Prior run in same session (order e05777d2-1f32-4547-8e8e-d3b1e547ce20) showed same pattern:
  - AWX external job 3486 failed in AWX.
  - Backend order remained PROVISIONING.
  - Backend AWX job row remained RUNNING.
  - No webhook rows ingested.

## Conclusion
- End-to-end flow is partially working through payment and AWX launch.
- AWX callback completion path is not reached because the AWX playbook fails early on missing EVENG_HOST.
- Backend remains stuck in PROVISIONING when callback is absent.

## Evidence Files
- /tmp/cml_e2e_20260303T185138Z/integrations.json
- /tmp/cml_e2e_20260303T185138Z/order_create.json
- /tmp/cml_e2e_20260303T185138Z/final_order.json
- /tmp/cml_e2e_20260303T185138Z/awx_jobs.json
- /tmp/cml_e2e_20260303T185138Z/order_audit.json
- /tmp/cml_e2e_20260303T185138Z/awx_job_3488_raw.json
- /tmp/cml_e2e_20260303T185138Z/awx_job_3488_stdout.txt
