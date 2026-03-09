# CloudMyLab AWX Playbooks

Ansible playbooks for provisioning and destroying CloudMyLab lab environments.
Orchestrates EVE-NG, OpenStack, and Inuvika — called by Django via AWX REST API.

---

## Structure

```
cloudmylab-awx/
├── provision.yml              # Main provision playbook (AWX job template)
├── destroy.yml                # Main destroy playbook (AWX job template)
├── files/
│   ├── config.yml.j2          # Rendered at runtime from AWX credential store
│   ├── windows_cloud_init.ps1 # Cloud-init for Windows jumphost
│   └── labs/                  # Lab topology zip files (one per product)
│       ├── cice_ei_bgp.zip
│       ├── cice_ei_ospf.zip
│       └── ...
├── library/
│   └── manage_pnets.py        # Custom module: allocate PNets in UNL topology
├── collections/
│   └── requirements.yml       # openstack.cloud, community.general
└── roles/
    ├── eveng/tasks/
    │   ├── main.yml           # Provision: create user, upload lab, start nodes
    │   └── destroy.yml        # Destroy: stop nodes, delete lab, delete user
    ├── openstack/tasks/
    │   ├── main.yml           # Provision: network, subnet, router, jumphost VM
    │   └── destroy.yml        # Destroy: VM → router → subnet → network
    ├── inuvika/tasks/
    │   ├── main.yml           # Provision: tenant, user, app group, VDI mapping
    │   └── destroy.yml        # Destroy: terminate sessions, delete tenant
    └── callback/tasks/
        └── main.yml           # Always runs: POST structured result to Django
```

---

## AWX Job Templates

Create two job templates in AWX:

### Template 1: `cloudmylab_provision_lab`
- **Playbook:** `provision.yml`
- **Credentials:** CloudMyLab Credential (see below)
- **Extra vars prompt:** enabled
- **Webhook:** not needed (playbook POSTs callback itself from an `always` block)

### Template 2: `cloudmylab_destroy_lab`
- **Playbook:** `destroy.yml`
- **Credentials:** CloudMyLab Credential (see below)
- **Extra vars prompt:** enabled

Both playbooks wrap orchestration in `block/rescue/always` so callback is attempted even when bootstrap/config tasks fail early.

---

## AWX Credential Store

Create a **Custom Credential Type** in AWX with these fields,
then create a credential of that type:

```
EVENG_HOST
EVENG_USERNAME
EVENG_PASSWORD
EVENG_BASE_URL            # optional, defaults to https://<EVENG_HOST>
EVENG_CERT_VERIFY         # optional bool, defaults false
EVENG_SKIP_NODE_START     # optional bool, defaults true (mock mode; set false for real node start)

INUVIKA_HOST
INUVIKA_ADMIN_USER
INUVIKA_ADMIN_PASSWORD
INUVIKA_BASE_API          # optional, defaults to https://<INUVIKA_HOST>/ovd/service/admin
INUVIKA_CERT_VERIFY       # optional bool, defaults false
INUVIKA_TENANT_DOMAIN     # optional, fallback uses shared_vm_ip/vm_ip/EVENG_HOST
INUVIKA_SERVER_ESG_ID
INUVIKA_SERVER_WAS_ID
INUVIKA_SERVER_FS_ID

OPENSTACK_AUTH_URL
OPENSTACK_APP_CRED_ID
OPENSTACK_APP_CRED_SECRET
OPENSTACK_PROJECT_NAME
OPENSTACK_PROJECT_DOMAIN_NAME
OPENSTACK_REGION_NAME
OPENSTACK_EXTERNAL_NETWORK_ID
OPENSTACK_IMAGE_NAME
OPENSTACK_FLAVOR_NAME
OPENSTACK_FIND_NETWORK
```

---

## extra_vars from Django

Django's `AWXService.launch_provision_job()` passes these:

### Provision job
```json
{
  "order_item_id": "<uuid>",
  "username": "jdoe",
  "email": "jdoe@example.com",
  "lab_name": "cice_ei_bgp",
  "new_password": "<generated>",
  "duration_days": 3,
  "start_time": "2026-03-10T15:00:00Z",
  "end_time": "2026-03-13T15:00:00Z",
  "callback_url": "https://api.cloudmylab.com/api/v1/webhooks/awx",
  "callback_secret": "<AWX_CALLBACK_SECRET>"
}
```

### Destroy job
```json
{
  "order_item_id": "<uuid>",
  "username": "jdoe",
  "lab_name": "cice_ei_bgp",
  "vm_id": "<openstack-vm-uuid>",
  "network_id": "<openstack-network-uuid>",
  "router_id": "<openstack-router-uuid>",
  "callback_url": "https://api.cloudmylab.com/api/v1/webhooks/awx",
  "callback_secret": "<AWX_CALLBACK_SECRET>"
}
```

---

## Callback Payload (what Django receives)

### Provision success
```json
{
  "order_item_id": "<uuid>",
  "awx_job_id": 1234,
  "job_type": "provision",
  "status": "success",
  "lab_access_url": "http://eveng.host/#/labs/<lab-uuid>",
  "vdi_session_url": "https://inuvika.host/ovd/client/start?login=jdoe",
  "lab_credentials": {
    "eveng_username": "jdoe",
    "eveng_password": "generated_password",
    "eveng_lab_url": "http://eveng.host/#/labs/<lab-uuid>",
    "vdi_session_url": "https://inuvika.host/ovd/client/start?login=jdoe",
    "jumphost_ip": "172.16.14.x"
  },
  "infrastructure": {
    "vm_id": "<openstack-vm-uuid>",
    "vm_ip": "172.16.14.x",
    "shared_vm_ip": "172.16.14.y",
    "network_id": "<uuid>",
    "router_id": "<uuid>"
  },
  "steps_completed": {
    "eveng_user": {"status": "success", "message": "..."},
    "eveng_lab":  {"status": "success", "message": "...", "lab_uuid": "...", "lab_url": "..."},
    "openstack":  {"status": "success", "message": "...", "vm_id": "...", "vm_ip": "..."},
    "inuvika":    {"status": "success", "message": "...", "vdi_session_url": "..."}
  },
  "error_message": "",
  "failure_step": ""
}
```

### Provision failure
```json
{
  "order_item_id": "<uuid>",
  "awx_job_id": 1234,
  "job_type": "provision",
  "status": "failure",
  "steps_completed": {
    "eveng_user": {"status": "success", "message": "..."},
    "eveng_lab":  {"status": "success", "message": "..."},
    "openstack":  {"status": "failed", "message": "OpenStack provisioning failed..."},
    "inuvika":    {}
  },
  "error_message": "OpenStack provisioning failed for user jdoe",
  "failure_step": "openstack"
}
```

---

## Adding New Lab Topologies

1. Add the `.zip` file to `files/labs/<lab_name>.zip`
2. Create a `Product` in Django with `lab_name` matching the filename (without `.zip`)
3. The `lab_name` extra_var from Django tells the playbook which file to use

---

## Installing Collections

```bash
ansible-galaxy collection install -r collections/requirements.yml
```

---

## Local Dev / Smoke Test

Use `AWX_MOCK_MODE=true` in Django to skip real AWX calls.
To test the callback contract without a full AWX run:

```bash
ansible-playbook provision.yml \
  -e order_item_id=test-uuid-1234 \
  -e username=testuser \
  -e email=test@example.com \
  -e lab_name=cice_ei_bgp \
  -e new_password=TestPass123 \
  -e callback_url=http://localhost:8000/api/v1/webhooks/awx \
  -e callback_secret=dev_secret \
  -e EVENG_HOST=eveng.internal \
  ... (other creds)
```
