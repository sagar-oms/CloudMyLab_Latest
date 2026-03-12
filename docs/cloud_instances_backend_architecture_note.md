# Cloud Instances Backend Architecture Note

## Layering
- `apps.cloud_instances.constants`: shared contracts/enums used across all Cloud Instances modules.
- `apps.cloud_instances.models` (Phase 2): persistence layer for catalog, plans, subscriptions, resources, and deployment records.
- `apps.cloud_instances.services` (later phases): business orchestration for subscription lifecycle, provisioning triggers, power actions, and upgrades.
- `apps.cloud_instances.views/serializers/urls` (later phases): API boundary for customer/admin flows.

## Isolation Rule
- Keep existing Learning Labs / Virtual Labs flows unchanged (`orders`, `billing`, `qa`, `awx` behavior must remain backward-compatible).
- Integrate Cloud Instances through clear boundaries and additive changes only.

