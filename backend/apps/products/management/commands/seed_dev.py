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
        demo_products = [
            {
                "name": "Demo Network Lab",
                "product_type": "network_lab",
                "lab_name": os.getenv("DEMO_PRODUCT_1_LAB_NAME", "Cisco Firepower Lab"),
                "per_day_cost_usd": Decimal("99.00"),
                "default_duration_days": 1,
                "max_duration_days": 7,
                "awx_provision_template_id": int(
                    os.getenv(
                        "DEMO_PRODUCT_1_PROVISION_TEMPLATE_ID",
                        settings.AWX_DEFAULT_PROVISION_TEMPLATE_ID,
                    )
                ),
                "awx_destroy_template_id": int(
                    os.getenv(
                        "DEMO_PRODUCT_1_DESTROY_TEMPLATE_ID",
                        settings.AWX_DEFAULT_DESTROY_TEMPLATE_ID,
                    )
                ),
                "resource_metadata": {"lab_type": "network"},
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
                "awx_provision_template_id": int(
                    os.getenv(
                        "DEMO_PRODUCT_2_PROVISION_TEMPLATE_ID",
                        settings.AWX_DEFAULT_PROVISION_TEMPLATE_ID,
                    )
                ),
                "awx_destroy_template_id": int(
                    os.getenv(
                        "DEMO_PRODUCT_2_DESTROY_TEMPLATE_ID",
                        settings.AWX_DEFAULT_DESTROY_TEMPLATE_ID,
                    )
                ),
                "resource_metadata": {"lab_type": "cloud"},
                "qa_items": [
                    ("openstack", "Verify OpenStack resources active", True, 1),
                    ("inuvika", "Verify desktop access works", True, 2),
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
