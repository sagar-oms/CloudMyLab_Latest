from apps.cloud_instances.constants import (
    CLOUD_INSTANCE_PRODUCT_TYPE,
    CloudInstanceBillingInterval,
    CloudInstanceFamily,
    CloudInstanceSize,
    CloudInstanceStatus,
    CLOUD_INSTANCE_SIZE_SPECS,
)


def test_cloud_instance_product_type_contract() -> None:
    assert CLOUD_INSTANCE_PRODUCT_TYPE == "cloud_instance"


def test_cloud_instance_family_values() -> None:
    assert CloudInstanceFamily.EVE_NG_COMMUNITY == "eve_ng_community"
    assert CloudInstanceFamily.EVE_NG_PROFESSIONAL == "eve_ng_professional"
    assert CloudInstanceFamily.CISCO_CML == "cisco_cml"
    assert CloudInstanceFamily.GNS3 == "gns3"


def test_cloud_instance_size_values() -> None:
    assert CloudInstanceSize.SMALL == "small"
    assert CloudInstanceSize.MEDIUM == "medium"
    assert CloudInstanceSize.LARGE == "large"


def test_cloud_instance_billing_values_extensible_for_weekly() -> None:
    assert CloudInstanceBillingInterval.WEEKLY == "weekly"
    assert CloudInstanceBillingInterval.MONTHLY == "monthly"
    assert CloudInstanceBillingInterval.QUARTERLY == "quarterly"
    assert CloudInstanceBillingInterval.YEARLY == "yearly"


def test_cloud_instance_status_values() -> None:
    assert CloudInstanceStatus.PAYMENT_PENDING == "payment_pending"
    assert CloudInstanceStatus.PAYMENT_CONFIRMED == "payment_confirmed"
    assert CloudInstanceStatus.PROVISIONING == "provisioning"
    assert CloudInstanceStatus.READY == "ready"
    assert CloudInstanceStatus.ERROR == "error"
    assert CloudInstanceStatus.EXPIRING_SOON == "expiring_soon"
    assert CloudInstanceStatus.EXPIRED == "expired"
    assert CloudInstanceStatus.DECOMMISSIONED == "decommissioned"


def test_cloud_instance_size_specs_contract() -> None:
    assert CLOUD_INSTANCE_SIZE_SPECS[CloudInstanceSize.SMALL] == {
        "vcpu": 8,
        "memory_gb": 16,
        "storage_gb": 80,
    }
    assert CLOUD_INSTANCE_SIZE_SPECS[CloudInstanceSize.MEDIUM] == {
        "vcpu": 16,
        "memory_gb": 32,
        "storage_gb": 160,
    }
    assert CLOUD_INSTANCE_SIZE_SPECS[CloudInstanceSize.LARGE] == {
        "vcpu": 20,
        "memory_gb": 64,
        "storage_gb": 200,
    }
