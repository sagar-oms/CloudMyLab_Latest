from __future__ import annotations

from enum import StrEnum

# Shared Cloud Instances contracts for backend layers.
# Phase 1 scope: constants only (no billing/provisioning logic).

CLOUD_INSTANCE_PRODUCT_TYPE = "cloud_instance"


class CloudInstanceFamily(StrEnum):
    EVE_NG_COMMUNITY = "eve_ng_community"
    EVE_NG_PROFESSIONAL = "eve_ng_professional"
    CISCO_CML = "cisco_cml"
    GNS3 = "gns3"


class CloudInstanceSize(StrEnum):
    SMALL = "small"
    MEDIUM = "medium"
    LARGE = "large"


class CloudInstanceBillingInterval(StrEnum):
    WEEKLY = "weekly"
    MONTHLY = "monthly"
    QUARTERLY = "quarterly"
    YEARLY = "yearly"


class CloudInstanceStatus(StrEnum):
    PAYMENT_PENDING = "payment_pending"
    PAYMENT_CONFIRMED = "payment_confirmed"
    PROVISIONING = "provisioning"
    READY = "ready"
    ERROR = "error"
    EXPIRING_SOON = "expiring_soon"
    EXPIRED = "expired"
    DECOMMISSIONED = "decommissioned"


CLOUD_INSTANCE_SIZE_SPECS: dict[CloudInstanceSize, dict[str, int]] = {
    CloudInstanceSize.SMALL: {"vcpu": 8, "memory_gb": 16, "storage_gb": 80},
    CloudInstanceSize.MEDIUM: {"vcpu": 16, "memory_gb": 32, "storage_gb": 160},
    CloudInstanceSize.LARGE: {"vcpu": 20, "memory_gb": 64, "storage_gb": 200},
}

