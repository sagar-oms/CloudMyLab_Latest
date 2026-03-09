# 🧪 Virtual Lab Automation Platform

This project automates the **end-to-end lifecycle of virtual lab environments** using:

- 🔬 **EVE-NG** – Lab topology orchestration  
- ☁️ **OpenStack** – VM and network provisioning  
- 🖥 **Inuvika OVD** – Application & session virtualization  
- 🗄 **MongoDB API** – Order & resource tracking  
- 🤖 **Ansible / AWX** – Central orchestration engine  

The platform provisions and tears down complete lab environments safely and idempotently.

---

# 🏗 Architecture Overview

User Order → Supersaas Trigger → MongoDB API → API Script → AWX Schedule → AWX Job (Create and Delete) → Ansible Playbook

---

# 🚀 Features

## 🔹 EVE-NG Automation
- API authentication
- User creation & deletion
- Lab upload & removal
- Node startup & graceful shutdown
- Safe topology cleanup

## 🔹 OpenStack Automation
- Server provisioning & teardown
- Network / Subnet / Router lifecycle
- IP extraction
- Idempotent infrastructure cleanup

## 🔹 Inuvika Automation
- Tenant creation & deletion
- Session termination (disconnect/kill)
- Application group provisioning
- Server registration
- Organization context switching

## 🔹 MongoDB Integration
- Fetch user/order details
- Store VM/network/router metadata
- Update lab lifecycle status

---

# 🔄 Lab Lifecycle Flow

## 🟢 CREATE WORKFLOW

1. Fetch order details from MongoDB
2. Authenticate to EVE-NG
3. Create EVE user
4. Upload & modify UNL topology
5. Allocate PNets
6. Start nodes
7. Provision OpenStack infrastructure
8. Configure Inuvika tenant & applications
9. Store resource metadata

---

## 🔴 DELETE WORKFLOW

1. Fetch user details
2. Gracefully stop EVE-NG nodes
3. Delete EVE lab
4. Delete EVE user (if safe)
5. Terminate Inuvika sessions
6. Delete Inuvika tenant
7. Delete OpenStack VM
8. Delete router → subnet → network

---

# ⚙️ Requirements

- Ansible 2.14+
- AWX / Automation Controller
- openstacksdk
- pymongo
- EVE-NG API access
- OpenStack application credentials
- Inuvika OVD admin credentials

---

# 🔐 Configuration

All environment values are provided via:

- `config.yml`
- AWX credential store
- Environment variables (recommended)

Sensitive credentials:
- OpenStack App Credential ID & Secret
- Inuvika Admin Password
- EVE-NG API credentials
- MongoDB API token

---

# 📊 Optimization Highlights

- Removed duplicate API calls
- Eliminated repeated YAML parsing
- Reduced login calls via cookie reuse
- Collapsed nested `block/rescue` logic
- ~60–70% reduction in execution overhead

---

# 🛡 Safety Controls

- Graceful node shutdown before deletion
- Session drain verification before tenant removal
- Retry loops for API stabilization
- Idempotent OpenStack teardown
- Structured error logging

# 🧾 Logging Structure

success_messages:
openstack:
eveng_lab:
eveng_user:
inuvika:
lab_created:

failed_messages:
openstack:
eveng_lab:
eveng_user:
inuvika:
