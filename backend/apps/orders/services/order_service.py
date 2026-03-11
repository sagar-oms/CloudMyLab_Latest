from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta
from decimal import Decimal
from typing import Any

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.orders.models import Order, OrderItem, OrderState, OrderStateHistory, TriggeredBy
from apps.products.models import Product


class ProductOfflineError(ValidationError):
    """Raised when attempting to schedule or order a product marked OFFLINE."""


@dataclass
class CreateOrderItemInput:
    product_id: str
    start_time: Any
    duration_days: int


class OrderService:
    @staticmethod
    @transaction.atomic
    def create_order(*, customer, items_data: list[dict[str, Any]]) -> Order:
        if not items_data:
            raise ValidationError("At least one order item is required")

        now = timezone.now()
        min_start = now + timedelta(minutes=settings.PROVISIONING_LEAD_TIME_MINUTES)
        max_start = now + timedelta(days=settings.BOOKING_HORIZON_DAYS)

        order = Order.objects.create(customer=customer, state=OrderState.PENDING_PAYMENT)
        total_amount = Decimal("0")

        for item in items_data:
            product = Product.objects.filter(id=item["product_id"], is_active=True).first()
            if product is None:
                raise ValidationError("Product is not active or does not exist")
            if product.marketplace_status == Product.MarketplaceStatus.OFFLINE:
                raise ProductOfflineError(
                    {
                        "code": "product_offline",
                        "detail": "Product is offline and cannot be ordered right now",
                    }
                )

            # Initial booking duration is fixed by product configuration.
            duration_days = int(product.default_duration_days)

            start_time = item["start_time"]
            if start_time < min_start:
                raise ValidationError("start_time is earlier than provisioning lead time")
            if start_time > max_start:
                raise ValidationError("start_time is outside booking horizon")

            end_time = start_time + timedelta(days=duration_days)
            provision_trigger_time = start_time - timedelta(minutes=settings.PROVISIONING_LEAD_TIME_MINUTES)
            unit_price = (product.per_day_cost_usd * Decimal(duration_days)).quantize(Decimal("0.01"))

            OrderItem.objects.create(
                order=order,
                product=product,
                start_time=start_time,
                end_time=end_time,
                duration_days=duration_days,
                provision_trigger_time=provision_trigger_time,
                unit_price_usd=unit_price,
                state=OrderState.PENDING_PAYMENT,
            )
            total_amount += unit_price

        order.total_amount_usd = total_amount
        order.save(update_fields=["total_amount_usd", "updated_at"])

        OrderStateHistory.objects.create(
            order=order,
            from_state="",
            to_state=OrderState.PENDING_PAYMENT,
            triggered_by=TriggeredBy.CUSTOMER,
            actor=customer,
            notes="Order created",
        )
        return order
