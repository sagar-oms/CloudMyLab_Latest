# Order Lifecycle & Tracing Guide

This document provides a comprehensive overview of the order lifecycle in CloudMyLab and SQL queries for tracing orders.

## Overview

When a customer purchases a lab from the marketplace, the order goes through the following stages:

```
PENDING_PAYMENT → PAYMENT_CONFIRMED → PROVISIONING_SCHEDULED 
    → PROVISIONING → PROVISIONING_COMPLETE → SUPPORT_QA 
    → READY_FOR_DELIVERY → ACTIVE → EXTENDED → DESTROYED
```

## Key Components

| Component | Location | Purpose |
|-----------|----------|---------|
| Frontend API | `frontend/app/marketplace/page.tsx` | Order submission UI |
| Order API | `backend/apps/orders/views.py` | Order creation endpoint |
| Order Service | `backend/apps/orders/services/order_service.py` | Business logic |
| State Machine | `backend/apps/orders/services/state_machine.py` | State transitions |
| Billing Webhook | `backend/apps/billing/views.py` | Stripe payment handling |
| Celery Tasks | `backend/apps/orders/tasks.py` | Provisioning triggers |
| AWX Service | `backend/apps/awx/services.py` | Ansible job launching |
| AWX Views | `backend/apps/awx/views.py` | Job completion handling |

## Database Schema

### Main Tables

```sql
-- Orders table
orders_order (
    id              UUID,           -- Primary key (UUID, displayed as CML-XXXXXX)
    state           VARCHAR(30),    -- Current order state
    customer_id     UUID,           -- FK to accounts_user
    total_amount_usd NUMERIC(10,2), -- Order total
    stripe_session_id VARCHAR(200), -- Stripe checkout session
    stripe_payment_intent_id VARCHAR(200), -- Stripe payment intent
    payment_confirmed_at TIMESTAMP, -- When payment was confirmed
    created_at      TIMESTAMP,
    updated_at      TIMESTAMP
)

-- Order items (individual labs in an order)
orders_orderitem (
    id                  UUID,
    order_id            UUID,       -- FK to orders_order
    product_id          UUID,       -- FK to products_product
    start_time          TIMESTAMP,  -- When lab should start
    end_time            TIMESTAMP,  -- When lab should end
    duration_days       INT,
    provision_trigger_time TIMESTAMP, -- When provisioning should start
    state               VARCHAR(30), -- Item-level state
    current_awx_job_id  UUID,       -- FK to awx_awxjob
    vm_id               VARCHAR,
    lab_access_url      VARCHAR,
    lab_credentials     JSONB,
    created_at          TIMESTAMP,
    updated_at          TIMESTAMP
)

-- AWX jobs (provisioning/destroy jobs)
awx_awxjob (
    id              UUID,
    awx_job_id      INT,          -- AWX/AWX job ID
    job_type        VARCHAR(20),  -- 'provision' or 'destroy'
    status          VARCHAR(20),   -- 'RUNNING', 'SUCCESSFUL', 'FAILED'
    launch_payload  JSONB,         -- Variables passed to Ansible
    callback_payload JSONB,
    order_item_id   UUID,          -- FK to orders_orderitem
    created_at      TIMESTAMP,
    completed_at    TIMESTAMP
)

-- State history (audit trail)
orders_orderstatehistory (
    id              UUID,
    order_id        UUID,
    from_state      VARCHAR(30),
    to_state        VARCHAR(30),
    triggered_by   VARCHAR(20),   -- 'customer', 'stripe', 'system', 'staff'
    notes           TEXT,
    created_at      TIMESTAMP
)
```

## Quick SQL Queries

### Find Order by Display ID (e.g., CML-55EBEBE2)

```bash
# Get UUID from partial ID (first 8 chars)
docker exec cloudmylab_latest-db-1 psql -U cloudmylab -d cloudmylab -c \
  "SELECT id, state, total_amount_usd, created_at FROM orders_order WHERE id::text LIKE '%55ebebe2%';"
```

### Get Full Order Details

```sql
SELECT * FROM orders_order 
WHERE id = '55ebebe2-e97c-4a0d-a032-1d51219fd271';
```

### Get Order Items

```sql
SELECT * FROM orders_orderitem 
WHERE order_id = '55ebebe2-e97c-4a0d-a032-1d51219fd271';
```

### Get AWX Job for Order Item

```sql
SELECT * FROM awx_awxjob 
WHERE id = 'f4782cdf-7c9f-4a19-a221-f907aa5d199f';
```

### Get State History

```sql
SELECT from_state, to_state, triggered_by, notes, created_at 
FROM orders_orderstatehistory 
WHERE order_id = '55ebebe2-e97c-4a0d-a032-1d51219fd271' 
ORDER BY created_at;
```

### List Recent Orders

```sql
SELECT id, state, total_amount_usd, created_at 
FROM orders_order 
ORDER BY created_at DESC 
LIMIT 10;
```

### Check AWX Job Status in AWX

```sql
-- First get the awx_job_id from awx_awxjob table
SELECT awx_job_id, status, job_type FROM awx_awxjob WHERE order_item_id = '...';
```

## State Transition Details

### PENDING_PAYMENT → PAYMENT_CONFIRMED
- **Trigger**: Stripe webhook `payment_intent.succeeded`
- **Location**: `backend/apps/billing/views.py:212-242`
- **Action**: Stripe payment confirmed

### PAYMENT_CONFIRMED → PROVISIONING_SCHEDULED
- **Trigger**: Automatic after payment confirmation
- **Location**: `backend/apps/billing/views.py:224-237`
- **Action**: Order scheduled for provisioning

### PROVISIONING_SCHEDULED → PROVISIONING
- **Trigger**: Celery beat task `trigger_due_provisioning_jobs`
- **Location**: `backend/apps/orders/tasks.py:16-60`
- **Frequency**: Every 2 minutes
- **Action**: Launch AWX job for each item where `provision_trigger_time <= now`

### PROVISIONING → PROVISIONING_COMPLETE
- **Trigger**: AWX webhook callback
- **Location**: `backend/apps/awx/views.py:107-169`
- **Action**: Save lab details (vm_id, lab_access_url, credentials)

### PROVISIONING_COMPLETE → SUPPORT_QA
- **Trigger**: Automatic after provisioning complete
- **Location**: `backend/apps/awx/views.py:151-166`
- **Action**: Initialize QA checklist

## Container Names (for docker exec)

| Service | Container Name |
|---------|----------------|
| Database | `cloudmylab_latest-db-1` |
| Backend | `cloudmylab_latest-backend-1` |
| Celery Worker | `cloudmylab_latest-celery_worker-1` |
| Celery Beat | `cloudmylab_latest-celery_beat-1` |
| Redis | `cloudmylab_latest-redis-1` |

## Useful Commands

```bash
# Connect to database
docker exec -it cloudmylab_latest-db-1 psql -U cloudmylab -d cloudmylab

# View backend logs
docker logs -f cloudmylab_latest-backend-1

# View celery worker logs
docker logs -f cloudmylab_latest-celery_worker-1

# View ansible worker logs
docker logs -f cloudmylab_latest-ansible_worker-1

# Check EVE-NG lab status
docker exec cloudmylab_latest-ansible_worker-1 curl -sk -X POST https://<EVENG_HOST>/api/auth/login -H "Content-Type: application/json" -d '{"username":"monitoring","password":"monitoring"}' -c /tmp/eveng.txt && curl -sk -b /tmp/eveng.txt https://<EVENG_HOST>/api/labs/<lab_name>.unl
```

## Known Issues & Corner Cases

### 1. Lab Already Exists (Duplicate Provisioning)

**Symptom**: Provisioning fails with error:
```
Failed to upload or start lab BGP_Lab_Initial_and_Full_Configs_Pro for user kochargurpreet
```

**Root Cause**: The same lab already exists on EVE-NG from a previous provisioning attempt. EVE-NG doesn't allow importing a lab with the same name.

**Solution (Immediate)**:
1. Manually delete the lab from EVE-NG:
   ```bash
   # Login to EVE-NG
   curl -k -X POST https://<EVENG_HOST>/api/auth/login \
     -H "Content-Type: application/json" \
     -d '{"username":"monitoring","password":"monitoring","html5":"0"}' \
     -c cookies.txt
   
   # Stop all nodes
   for node in 1 2 3 ...; do
     curl -k "https://<EVENG_HOST>/api/labs/<lab_name>.unl/nodes/$node/stop/stopmode=3" -b cookies.txt
   done
   
   # Delete the lab
   curl -k -X DELETE "https://<EVENG_HOST>/api/labs/<lab_name>.unl" -b cookies.txt
   ```

2. Retry provisioning

**Solution (Permanent - Idempotency)**:
The provision playbook now includes idempotency checks - it checks if the lab already exists before attempting import. If the lab exists, it skips the import step.

**Lab naming convention**: `CML-<ORDER_ITEM_ID_FIRST_8>_labname.unl`
Example: `CML-BB3B1F98_bgp_lab_initial_and_full_configs_pro.unl`

### 2. EVE-NG Database Errors

**Symptom**: API calls return `Database error (90003)`

**Root Cause**: EVE-NG server has database issues

**Solution**: Requires manual intervention on EVE-NG server - check database health, restart services

## Customer Information

To find customer details from order:

```sql
SELECT u.email, u.username 
FROM accounts_user u
JOIN orders_order o ON o.customer_id = u.id
WHERE o.id = '55ebebe2-e97c-4a0d-a032-1d51219fd271';
```

## Product Information

To find product details from order item:

```sql
SELECT p.name, p.description 
FROM products_product p
JOIN orders_orderitem oi ON oi.product_id = p.id
WHERE oi.order_id = '55ebebe2-e97c-4a0d-a032-1d51219fd271';
```
