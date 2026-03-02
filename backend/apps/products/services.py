from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta

from django.conf import settings
from django.utils import timezone

from apps.products.models import Product


class ProductScheduleService:
    def __init__(self, product: Product):
        self.product = product

    def get_available_slots(self, *, start_date: date, duration_days: int) -> list[str]:
        if duration_days > self.product.max_duration_days:
            raise ValueError("duration_days exceeds product max_duration_days")

        booking_start = timezone.now() + timedelta(minutes=settings.PROVISIONING_LEAD_TIME_MINUTES)
        booking_end = timezone.now() + timedelta(days=settings.BOOKING_HORIZON_DAYS)

        day_start = datetime.combine(start_date, time.min, tzinfo=UTC)
        slots: list[str] = []

        for hour in range(24):
            slot_time = day_start + timedelta(hours=hour)
            if booking_start <= slot_time <= booking_end:
                slots.append(slot_time.isoformat().replace("+00:00", "Z"))

        return slots
