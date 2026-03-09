from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.accounts.models import User, UserRole
from apps.awx.models import AWXJob, AWXJobStatus, AWXJobType
from apps.orders.models import Order, OrderItem, OrderState
from apps.orders.tasks import trigger_due_destroy_jobs, trigger_due_provisioning_jobs
from apps.products.models import Product

pytestmark = pytest.mark.django_db


@pytest.fixture
def customer() -> User:
    return User.objects.create_user(
        email="scheduler-customer@example.com",
        password="Customer123!",
        first_name="Scheduler",
        last_name="Customer",
        role=UserRole.CUSTOMER,
        email_verified=True,
    )


@pytest.fixture
def scheduled_order_item(customer: User) -> OrderItem:
    product = Product.objects.create(
        name="Scheduled Product",
        description="",
        product_type="network_lab",
        lab_name="scheduled-lab",
        per_day_cost_usd=Decimal("100.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_active=True,
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )
    order = Order.objects.create(
        customer=customer,
        state=OrderState.PROVISIONING_SCHEDULED,
        total_amount_usd=Decimal("100.00"),
    )
    return OrderItem.objects.create(
        order=order,
        product=product,
        start_time=timezone.now() + timedelta(hours=2),
        end_time=timezone.now() + timedelta(days=1, hours=2),
        duration_days=1,
        provision_trigger_time=timezone.now() - timedelta(minutes=1),
        unit_price_usd=Decimal("100.00"),
        state=OrderState.PROVISIONING_SCHEDULED,
    )


def test_trigger_due_provisioning_jobs_launches_awx_and_transitions(scheduled_order_item: OrderItem):
    launched_count = trigger_due_provisioning_jobs()

    assert launched_count == 1

    scheduled_order_item.refresh_from_db()
    assert scheduled_order_item.state == OrderState.PROVISIONING
    assert AWXJob.objects.filter(order_item=scheduled_order_item).count() == 1

    order = scheduled_order_item.order
    order.refresh_from_db()
    assert order.state == OrderState.PROVISIONING


def test_trigger_due_destroy_jobs_launches_destroy_for_expired_active_items(customer: User):
    product = Product.objects.create(
        name="Destroy Product",
        description="",
        product_type="network_lab",
        lab_name="destroy-lab",
        per_day_cost_usd=Decimal("100.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_active=True,
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )
    order = Order.objects.create(
        customer=customer,
        state=OrderState.ACTIVE,
        total_amount_usd=Decimal("100.00"),
    )
    order_item = OrderItem.objects.create(
        order=order,
        product=product,
        start_time=timezone.now() - timedelta(days=1),
        end_time=timezone.now() - timedelta(minutes=5),
        duration_days=1,
        provision_trigger_time=timezone.now() - timedelta(days=2),
        unit_price_usd=Decimal("100.00"),
        state=OrderState.ACTIVE,
        vm_id="vm-1",
        network_id="net-1",
        router_id="router-1",
    )

    launched = trigger_due_destroy_jobs()

    assert launched == 1
    assert AWXJob.objects.filter(order_item=order_item, job_type=AWXJobType.DESTROY).count() == 1


def test_trigger_due_destroy_jobs_respects_retry_cooldown(customer: User, settings):
    settings.DESTROY_MAX_ATTEMPTS = 3
    settings.DESTROY_RETRY_INTERVAL_MINUTES = 10

    product = Product.objects.create(
        name="Destroy Cooldown Product",
        description="",
        product_type="network_lab",
        lab_name="destroy-cooldown-lab",
        per_day_cost_usd=Decimal("100.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_active=True,
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )
    order = Order.objects.create(
        customer=customer,
        state=OrderState.ACTIVE,
        total_amount_usd=Decimal("100.00"),
    )
    order_item = OrderItem.objects.create(
        order=order,
        product=product,
        start_time=timezone.now() - timedelta(days=1),
        end_time=timezone.now() - timedelta(minutes=5),
        duration_days=1,
        provision_trigger_time=timezone.now() - timedelta(days=2),
        unit_price_usd=Decimal("100.00"),
        state=OrderState.ACTIVE,
    )
    AWXJob.objects.create(
        order_item=order_item,
        awx_job_id=99101,
        job_type=AWXJobType.DESTROY,
        status=AWXJobStatus.FAILURE,
        launched_at=timezone.now() - timedelta(minutes=5),
        completed_at=timezone.now() - timedelta(minutes=4),
        failure_step="eveng_lab",
        error_message="destroy failed",
    )

    launched = trigger_due_destroy_jobs()

    assert launched == 0
    assert AWXJob.objects.filter(order_item=order_item, job_type=AWXJobType.DESTROY).count() == 1
    order.refresh_from_db()
    assert order.state == OrderState.ACTIVE


def test_trigger_due_destroy_jobs_marks_destroy_failed_after_three_failures(customer: User, settings):
    settings.DESTROY_MAX_ATTEMPTS = 3
    settings.DESTROY_RETRY_INTERVAL_MINUTES = 10

    product = Product.objects.create(
        name="Destroy Retry Cap Product",
        description="",
        product_type="network_lab",
        lab_name="destroy-cap-lab",
        per_day_cost_usd=Decimal("100.00"),
        default_duration_days=1,
        max_duration_days=7,
        is_active=True,
        awx_provision_template_id=1,
        awx_destroy_template_id=2,
        resource_metadata={},
    )
    order = Order.objects.create(
        customer=customer,
        state=OrderState.ACTIVE,
        total_amount_usd=Decimal("100.00"),
    )
    order_item = OrderItem.objects.create(
        order=order,
        product=product,
        start_time=timezone.now() - timedelta(days=1),
        end_time=timezone.now() - timedelta(hours=1),
        duration_days=1,
        provision_trigger_time=timezone.now() - timedelta(days=2),
        unit_price_usd=Decimal("100.00"),
        state=OrderState.ACTIVE,
    )
    for idx in range(3):
        AWXJob.objects.create(
            order_item=order_item,
            awx_job_id=99200 + idx,
            job_type=AWXJobType.DESTROY,
            status=AWXJobStatus.FAILURE,
            launched_at=timezone.now() - timedelta(minutes=30 + idx),
            completed_at=timezone.now() - timedelta(minutes=29 + idx),
            failure_step="eveng_lab",
            error_message="destroy failed",
        )

    launched = trigger_due_destroy_jobs()

    assert launched == 0
    order.refresh_from_db()
    order_item.refresh_from_db()
    assert order.state == OrderState.DESTROY_FAILED
    assert order_item.state == OrderState.DESTROY_FAILED
