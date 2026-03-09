# Ansible Projects Layout

This directory is the canonical home for Ansible automation projects used by CloudMyLab provisioning.

Project convention:

- `virtual-labs` — current lab provisioning playbooks (`provision.yml`, `destroy.yml`)
- `physical-labs` — future physical lab workflows
- `cloud-edge-labs` — future hosted EVE-NG / GNS scenarios

Runtime mount strategy:

- Containers mount project roots to `/playbooks/projects/<project-name>`
- `ANSIBLE_PROJECTS_ROOT` points to `/playbooks/projects`
- Product metadata can select `ansible_project` for routing

Current canonical structure:

- `automation/projects/virtual-labs/` (real directory; source of truth)
- `awx -> automation/projects/virtual-labs` (compatibility symlink for legacy paths)

Container mount exposes:

- `/playbooks/projects` (project root)

This keeps current playbooks intact while enabling multi-project expansion without AWX.
