# EVE-NG Destroy: Admin Lab Delete Before User Delete

## Context
The current EVE-NG destroy flow stops nodes as the lab user, then authenticates as admin and deletes the user. It does not explicitly delete the lab via the admin API. In practice, user deletion can fail when labs are still running or present.

## Goal
Ensure the lab is deleted by admin after node stop and admin auth, then delete the user. Use the same lab identifier as import: `/api/labs/{{ import_lab_unl_name }}`.

## Requirements
- Delete the lab using admin credentials after admin login.
- Use `DELETE {{ config.EVENG_BASE_URL }}/api/labs/{{ import_lab_unl_name }}`.
- Treat `200` and `404` as success (lab already gone should not block teardown).
- Preserve existing user deletion step and continue to run it after lab deletion.
- Keep behavior non-blocking where the current flow already tolerates failure.

## Non-Goals
- No change to lab import or naming scheme.
- No additional lab lookup or user-path deletion endpoints.

## Proposed Changes
- Add a new admin task in `automation/projects/virtual-labs/roles/eveng/tasks/destroy.yml` right after admin auth and before user deletion:
  - `ansible.builtin.uri` DELETE to `/api/labs/{{ import_lab_unl_name }}`
  - headers: admin cookie
  - `status_code: [200, 404]`
  - `changed_when: result.status == 200`
  - `failed_when: false`
  - `retries/delay/until` consistent with existing delete patterns (3 retries, 20s delay)
- Keep existing `EVE-NG — delete customer user account` task after lab deletion.
- Update success message if needed to reflect lab delete step (optional).

## Data Flow
1. Stop nodes as user (existing).
2. Admin login (existing).
3. Delete lab via `/api/labs/{{ import_lab_unl_name }}` (new).
4. Delete user via `/api/users/{{ username }}` (existing).

## Error Handling
- Lab delete:
  - `200` = deleted.
  - `404` = lab not found; treated as success.
  - Other statuses: do not fail the whole destroy flow (consistent with current approach).
- User delete remains unchanged.

## Testing / Verification
- Run destroy playbook for a known lab and confirm:
  - Lab deletion call returns `200` or `404`.
  - User deletion runs after lab deletion.
  - No failures in destroy flow due to missing lab.
