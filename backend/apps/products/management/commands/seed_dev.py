from __future__ import annotations

import os
from decimal import Decimal

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand

from apps.accounts.models import UserRole
from apps.products.models import Product, QAChecklistTemplate


class Command(BaseCommand):
    help = "Seed dev data (products, QA templates, test users)."

    def handle(self, *args, **options):
        self._seed_products()
        self._seed_test_users()

    def _seed_products(self) -> None:
        default_provision_template_id = int(
            os.getenv(
                "DEMO_PRODUCT_DEFAULT_PROVISION_TEMPLATE_ID",
                settings.AWX_DEFAULT_PROVISION_TEMPLATE_ID,
            )
        )
        default_destroy_template_id = int(
            os.getenv(
                "DEMO_PRODUCT_DEFAULT_DESTROY_TEMPLATE_ID",
                settings.AWX_DEFAULT_DESTROY_TEMPLATE_ID,
            )
        )

        def daily_cost(total_price: str, duration_days: int) -> Decimal:
            return (Decimal(total_price) / Decimal(duration_days)).quantize(Decimal("0.01"))

        demo_products = [
            {
                "name": "Demo Network Lab",
                "product_type": "network_lab",
                "lab_name": os.getenv("DEMO_PRODUCT_1_LAB_NAME", "Cisco Firepower Lab"),
                "per_day_cost_usd": Decimal("99.00"),
                "default_duration_days": 1,
                "max_duration_days": 7,
                "awx_provision_template_id": default_provision_template_id,
                "awx_destroy_template_id": default_destroy_template_id,
                "resource_metadata": {
                    "lab_type": "network",
                    "image_url": "https://images.unsplash.com/photo-1581092919535-7146ff1a5901?auto=format&fit=crop&w=1200&q=80",
                },
                "qa_items": [
                    ("eveng_user", "Verify EVE-NG user created", True, 1),
                    ("eveng_lab", "Verify lab uploaded and accessible", True, 2),
                    ("openstack", "Verify OpenStack VM reachable", True, 3),
                    ("inuvika", "Verify Inuvika session starts", True, 4),
                ],
            },
            {
                "name": "BGP Lab",
                "product_type": "network_lab",
                "lab_name": "BGP_Lab_Initial_and_Full_Configs_Pro",
                "per_day_cost_usd": Decimal("99.00"),
                "default_duration_days": 1,
                "max_duration_days": 7,
                "awx_provision_template_id": default_provision_template_id,
                "awx_destroy_template_id": default_destroy_template_id,
                "resource_metadata": {
                    "lab_type": "network",
                    "image_url": "https://images.unsplash.com/photo-1558494949-ef010cbdcc31?auto=format&fit=crop&w=1200&q=80",
                },
                "qa_items": [
                    ("eveng_user", "Verify EVE-NG user created", True, 1),
                    ("eveng_lab", "Verify lab uploaded and accessible", True, 2),
                    ("openstack", "Verify OpenStack VM reachable", True, 3),
                    ("inuvika", "Verify Inuvika session starts", True, 4),
                ],
            },
            {
                "name": "Demo Cloud Lab",
                "product_type": "cloud_lab",
                "lab_name": os.getenv("DEMO_PRODUCT_2_LAB_NAME", "Fortinet Firewall Labs"),
                "per_day_cost_usd": Decimal("129.00"),
                "default_duration_days": 1,
                "max_duration_days": 7,
                "awx_provision_template_id": default_provision_template_id,
                "awx_destroy_template_id": default_destroy_template_id,
                "resource_metadata": {
                    "lab_type": "cloud",
                    "image_url": "https://images.unsplash.com/photo-1534723328310-e82dad3ee43f?auto=format&fit=crop&w=1200&q=80",
                },
                "qa_items": [
                    ("openstack", "Verify OpenStack resources active", True, 1),
                    ("inuvika", "Verify desktop access works", True, 2),
                ],
            },
            {
                "name": "Cisco Nexus 9000 Virtual Lab",
                "product_type": "data_center",
                "lab_name": "Cisco Nexus 9000 Virtual Lab",
                "per_day_cost_usd": daily_cost("275", 5),
                "default_duration_days": 5,
                "max_duration_days": 14,
                "awx_provision_template_id": default_provision_template_id,
                "awx_destroy_template_id": default_destroy_template_id,
                "resource_metadata": {
                    "lab_type": "data_center",
                    "image_url": "https://images.unsplash.com/photo-1581092921461-eab10380b2e8?auto=format&fit=crop&w=1200&q=80",
                },
                "qa_items": [
                    ("dc_fabric", "Validate Nexus EVPN/VXLAN fabric baseline", True, 1),
                    ("dc_access", "Validate lab access and jump-host connectivity", True, 2),
                ],
            },
            {
                "name": "Cisco HyperFlex Lab",
                "product_type": "data_center",
                "lab_name": "Cisco HyperFlex Lab",
                "per_day_cost_usd": daily_cost("375", 2),
                "default_duration_days": 2,
                "max_duration_days": 10,
                "awx_provision_template_id": default_provision_template_id,
                "awx_destroy_template_id": default_destroy_template_id,
                "resource_metadata": {
                    "lab_type": "data_center",
                    "image_url": "https://images.unsplash.com/photo-1558494949-ef010cbdcc31?auto=format&fit=crop&w=1200&q=80",
                },
                "qa_items": [
                    ("hx_cluster", "Validate HyperFlex cluster control plane", True, 1),
                    ("hx_storage", "Validate storage policy baseline", True, 2),
                ],
            },
            {
                "name": "Cisco Nexus Lab",
                "product_type": "data_center",
                "lab_name": "Cisco Nexus Lab",
                "per_day_cost_usd": daily_cost("450", 5),
                "default_duration_days": 5,
                "max_duration_days": 14,
                "awx_provision_template_id": default_provision_template_id,
                "awx_destroy_template_id": default_destroy_template_id,
                "resource_metadata": {
                    "lab_type": "data_center",
                    "image_url": "https://images.unsplash.com/photo-1520869562399-e772f042f422?auto=format&fit=crop&w=1200&q=80",
                },
                "qa_items": [
                    ("nexus_l2", "Validate Nexus L2/L3 baseline", True, 1),
                    ("nexus_telemetry", "Validate telemetry exporters", True, 2),
                ],
            },
            {
                "name": "Cisco UCS LAB",
                "product_type": "data_center",
                "lab_name": "Cisco UCS LAB",
                "per_day_cost_usd": daily_cost("450", 5),
                "default_duration_days": 5,
                "max_duration_days": 14,
                "awx_provision_template_id": default_provision_template_id,
                "awx_destroy_template_id": default_destroy_template_id,
                "resource_metadata": {
                    "lab_type": "data_center",
                    "image_url": "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=1200&q=80",
                },
                "qa_items": [
                    ("ucs_profiles", "Validate UCS service profile template", True, 1),
                    ("ucs_networking", "Validate UCS fabric interconnect paths", True, 2),
                ],
            },
            {
                "name": "Cisco MDS Lab",
                "product_type": "data_center",
                "lab_name": "Cisco MDS Lab",
                "per_day_cost_usd": daily_cost("500", 5),
                "default_duration_days": 5,
                "max_duration_days": 14,
                "awx_provision_template_id": default_provision_template_id,
                "awx_destroy_template_id": default_destroy_template_id,
                "resource_metadata": {
                    "lab_type": "data_center",
                    "image_url": "https://images.unsplash.com/photo-1510751007277-36932aac9ebd?auto=format&fit=crop&w=1200&q=80",
                },
                "qa_items": [
                    ("mds_zoning", "Validate SAN zoning and VSAN mapping", True, 1),
                    ("mds_monitoring", "Validate SAN health telemetry", True, 2),
                ],
            },
            {
                "name": "Cisco ACI V2 Lab",
                "product_type": "data_center",
                "lab_name": "Cisco ACI V2 Lab",
                "per_day_cost_usd": daily_cost("625", 6),
                "default_duration_days": 6,
                "max_duration_days": 21,
                "awx_provision_template_id": default_provision_template_id,
                "awx_destroy_template_id": default_destroy_template_id,
                "resource_metadata": {
                    "lab_type": "data_center",
                    "image_url": "https://images.unsplash.com/photo-1516321497487-e288fb19713f?auto=format&fit=crop&w=1200&q=80",
                },
                "qa_items": [
                    ("aci_fabric", "Validate ACI fabric bring-up state", True, 1),
                    ("aci_tenant", "Validate tenant and EPG policy", True, 2),
                ],
            },
            {
                "name": "Cisco ACI-MULTISITE-MultiPOD",
                "product_type": "data_center",
                "lab_name": "Cisco ACI-MULTISITE-MultiPOD",
                "per_day_cost_usd": daily_cost("1000", 6),
                "default_duration_days": 6,
                "max_duration_days": 21,
                "awx_provision_template_id": default_provision_template_id,
                "awx_destroy_template_id": default_destroy_template_id,
                "resource_metadata": {
                    "lab_type": "data_center",
                    "image_url": "https://images.unsplash.com/photo-1461749280684-dccba630e2f6?auto=format&fit=crop&w=1200&q=80",
                },
                "qa_items": [
                    ("aci_ms_ctrl", "Validate Multi-Site control-plane health", True, 1),
                    ("aci_ms_policy", "Validate inter-site policy sync", True, 2),
                ],
            },
            {
                "name": "CCIE Data Center Lab (7 Days)",
                "product_type": "data_center",
                "lab_name": "CCIE Data Center Lab",
                "per_day_cost_usd": daily_cost("1500", 7),
                "default_duration_days": 7,
                "max_duration_days": 21,
                "awx_provision_template_id": default_provision_template_id,
                "awx_destroy_template_id": default_destroy_template_id,
                "resource_metadata": {
                    "lab_type": "data_center",
                    "image_url": "https://images.unsplash.com/photo-1573164574230-db1d5e960238?auto=format&fit=crop&w=1200&q=80",
                },
                "qa_items": [
                    ("ccie_topology", "Validate CCIE DC topology baseline", True, 1),
                    ("ccie_services", "Validate core services (DHCP/DNS/NTP)", True, 2),
                ],
            },
            {
                "name": "CCIE Data Center Lab (30 Days)",
                "product_type": "data_center",
                "lab_name": "CCIE Data Center Lab",
                "per_day_cost_usd": daily_cost("4500", 30),
                "default_duration_days": 30,
                "max_duration_days": 30,
                "awx_provision_template_id": default_provision_template_id,
                "awx_destroy_template_id": default_destroy_template_id,
                "resource_metadata": {
                    "lab_type": "data_center",
                    "image_url": "https://images.unsplash.com/photo-1551808525-51a94da548ce?auto=format&fit=crop&w=1200&q=80",
                },
                "qa_items": [
                    ("ccie_longrun", "Validate long-duration stability checks", True, 1),
                    ("ccie_access", "Validate persistent remote-access credentials", True, 2),
                ],
            },
        ]

        created_count = 0

        for spec in demo_products:
            product, _ = Product.objects.update_or_create(
                name=spec["name"],
                defaults={
                    "description": f"Seeded demo product: {spec['name']}",
                    "product_type": spec["product_type"],
                    "lab_name": spec["lab_name"],
                    "per_day_cost_usd": spec["per_day_cost_usd"],
                    "default_duration_days": spec["default_duration_days"],
                    "max_duration_days": spec["max_duration_days"],
                    "is_active": True,
                    "awx_provision_template_id": spec["awx_provision_template_id"],
                    "awx_destroy_template_id": spec["awx_destroy_template_id"],
                    "resource_metadata": spec["resource_metadata"],
                },
            )

            for checklist_key, label, is_required, order in spec["qa_items"]:
                QAChecklistTemplate.objects.update_or_create(
                    product=product,
                    checklist_key=checklist_key,
                    defaults={
                        "label": label,
                        "description": "Seeded QA template",
                        "is_required": is_required,
                        "order": order,
                    },
                )

            created_count += 1

        self.stdout.write(
            self.style.SUCCESS(
                f"Products seeded/updated: {created_count}"
            )
        )

    def _seed_test_users(self) -> None:
        user_model = get_user_model()
        users = [
            {
                "email": "customer@example.com",
                "password": "Customer123!",
                "first_name": "Demo",
                "last_name": "Customer",
                "role": UserRole.CUSTOMER,
                "email_verified": True,
            },
            {
                "email": "support@example.com",
                "password": "Support123!",
                "first_name": "Demo",
                "last_name": "Support",
                "role": UserRole.L1_SUPPORT,
                "email_verified": True,
            },
        ]

        for spec in users:
            user, created = user_model.objects.get_or_create(
                email=spec["email"],
                defaults={
                    "first_name": spec["first_name"],
                    "last_name": spec["last_name"],
                    "role": spec["role"],
                    "email_verified": spec["email_verified"],
                },
            )
            if created:
                user.set_password(spec["password"])
                user.save(update_fields=["password"])

        self.stdout.write(self.style.SUCCESS("Test users seeded/updated."))
