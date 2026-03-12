from __future__ import annotations

from decimal import Decimal

from django.core.management.base import BaseCommand

from apps.cloud_instances.constants import (
    CLOUD_INSTANCE_SIZE_SPECS,
    CloudInstanceBillingInterval,
    CloudInstanceFamily,
    CloudInstanceSize,
)
from apps.cloud_instances.models import CloudInstancePlan, CloudProductFamily


class Command(BaseCommand):
    help = "Seed known Cloud Instance families and plan pricing."

    def handle(self, *args, **options):
        families = self._seed_families()
        plans_created_or_updated = self._seed_plans(families=families)
        self.stdout.write(self.style.SUCCESS(f"Cloud families seeded: {len(families)}"))
        self.stdout.write(self.style.SUCCESS(f"Cloud plans seeded/updated: {plans_created_or_updated}"))

    @staticmethod
    def _seed_families() -> dict[str, CloudProductFamily]:
        family_specs = [
            (CloudInstanceFamily.EVE_NG_COMMUNITY, "EVE-NG Community"),
            (CloudInstanceFamily.EVE_NG_PROFESSIONAL, "EVE-NG Professional"),
            (CloudInstanceFamily.CISCO_CML, "Cisco CML"),
            (CloudInstanceFamily.GNS3, "GNS3"),
        ]
        families: dict[str, CloudProductFamily] = {}
        for code, display_name in family_specs:
            family, _created = CloudProductFamily.objects.update_or_create(
                code=code,
                defaults={
                    "display_name": display_name,
                    "description": f"{display_name} cloud instance offerings",
                    "is_active": True,
                },
            )
            families[code] = family
        return families

    @staticmethod
    def _seed_plans(*, families: dict[str, CloudProductFamily]) -> int:
        known_prices: dict[str, dict[str, dict[str, str]]] = {
            CloudInstanceFamily.EVE_NG_PROFESSIONAL: {
                CloudInstanceBillingInterval.WEEKLY: {
                    CloudInstanceSize.SMALL: "40.00",
                    CloudInstanceSize.MEDIUM: "60.00",
                    CloudInstanceSize.LARGE: "70.00",
                },
                CloudInstanceBillingInterval.MONTHLY: {
                    CloudInstanceSize.SMALL: "100.00",
                    CloudInstanceSize.MEDIUM: "180.00",
                    CloudInstanceSize.LARGE: "220.00",
                },
                CloudInstanceBillingInterval.YEARLY: {
                    CloudInstanceSize.SMALL: "965.00",
                    CloudInstanceSize.MEDIUM: "1765.00",
                    CloudInstanceSize.LARGE: "2165.00",
                },
            },
            CloudInstanceFamily.GNS3: {
                CloudInstanceBillingInterval.MONTHLY: {
                    CloudInstanceSize.SMALL: "90.00",
                    CloudInstanceSize.MEDIUM: "170.00",
                    CloudInstanceSize.LARGE: "210.00",
                }
            },
        }

        touched = 0
        for family_code, interval_map in known_prices.items():
            family = families[family_code]
            for interval, size_map in interval_map.items():
                for size, price_text in size_map.items():
                    size_spec = CLOUD_INSTANCE_SIZE_SPECS[size]
                    plan_name = f"{family.display_name} {size.title()} {interval.title()}"
                    CloudInstancePlan.objects.update_or_create(
                        family=family,
                        size=size,
                        billing_interval=interval,
                        defaults={
                            "display_name": plan_name,
                            "description": f"{family.display_name} {size} plan billed {interval}.",
                            "price_usd": Decimal(price_text),
                            "currency": "USD",
                            "stripe_price_id": None,
                            "vcpu": size_spec["vcpu"],
                            "memory_gb": size_spec["memory_gb"],
                            "storage_gb": size_spec["storage_gb"],
                            "is_active": True,
                        },
                    )
                    touched += 1
        return touched

