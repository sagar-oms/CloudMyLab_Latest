from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.conf import settings
from django.utils import timezone

from apps.products.models import Product


class ProductScheduleService:
    SLOT_INTERVAL_HOURS = 2

    def __init__(self, product: Product):
        self.product = product

    def get_available_slots(self, *, start_date: date, duration_days: int, timezone_name: str = "UTC") -> list[str]:
        if duration_days > self.product.max_duration_days:
            raise ValueError("duration_days exceeds product max_duration_days")

        booking_start = timezone.now() + timedelta(minutes=settings.PROVISIONING_LEAD_TIME_MINUTES)
        booking_end = timezone.now() + timedelta(days=settings.BOOKING_HORIZON_DAYS)

        local_tz = ZoneInfo(timezone_name)
        local_day_start = datetime.combine(start_date, time.min, tzinfo=local_tz)
        slots: list[str] = []

        for hour in range(0, 24, self.SLOT_INTERVAL_HOURS):
            local_slot_time = local_day_start + timedelta(hours=hour)
            slot_time_utc = local_slot_time.astimezone(UTC)
            if booking_start <= slot_time_utc <= booking_end:
                slots.append(slot_time_utc.isoformat().replace("+00:00", "Z"))

        return slots
