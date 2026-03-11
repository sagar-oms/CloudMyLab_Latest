from __future__ import annotations

import re
from datetime import UTC, date, datetime, time, timedelta
from io import BytesIO
from pathlib import Path
from uuid import uuid4
from zoneinfo import ZoneInfo

import requests
from django.conf import settings
from django.core.files.base import ContentFile
from django.utils import timezone
from django.utils.text import slugify
from PIL import Image, ImageOps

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


def _crop_to_ratio(image: Image.Image, *, ratio: float, focus_x: int = 50, focus_y: int = 50) -> Image.Image:
    width, height = image.size
    current_ratio = width / height

    if abs(current_ratio - ratio) < 0.001:
        return image

    if current_ratio > ratio:
        target_width = int(height * ratio)
        center_x = int((focus_x / 100) * width)
        left = max(0, min(width - target_width, center_x - (target_width // 2)))
        return image.crop((left, 0, left + target_width, height))

    target_height = int(width / ratio)
    center_y = int((focus_y / 100) * height)
    top = max(0, min(height - target_height, center_y - (target_height // 2)))
    return image.crop((0, top, width, top + target_height))


def normalize_product_image(image_bytes: bytes, *, focus_x: int = 50, focus_y: int = 50) -> tuple[bytes, str]:
    with Image.open(BytesIO(image_bytes)) as opened:
        image = ImageOps.exif_transpose(opened).convert("RGB")
        image = _crop_to_ratio(image, ratio=16 / 9, focus_x=focus_x, focus_y=focus_y)
        image = image.resize((1600, 900), Image.Resampling.LANCZOS)

        output = BytesIO()
        image.save(output, format="WEBP", quality=88, method=6)
        return output.getvalue(), "image/webp"


def save_product_thumbnail_from_bytes(
    *,
    product: Product,
    image_bytes: bytes,
    filename_hint: str,
    focus_x: int = 50,
    focus_y: int = 50,
) -> Product:
    normalized_bytes, _mime = normalize_product_image(image_bytes, focus_x=focus_x, focus_y=focus_y)
    stem = slugify(Path(filename_hint).stem) or "product-thumbnail"
    filename = f"{stem}-{uuid4().hex[:10]}.webp"

    product.thumbnail_image.save(filename, ContentFile(normalized_bytes), save=False)
    product.thumbnail_focus_x = focus_x
    product.thumbnail_focus_y = focus_y
    product.thumbnail_url = f"{settings.MEDIA_URL}{product.thumbnail_image.name}"
    product.save(
        update_fields=[
            "thumbnail_image",
            "thumbnail_url",
            "thumbnail_focus_x",
            "thumbnail_focus_y",
            "updated_at",
        ]
    )
    return product


def build_product_image_prompt(*, product: Product, style_hint: str = "") -> str:
    specs = product.technical_specs or []
    outcomes = product.learning_outcomes or []
    details = [
        f"Lab name: {product.name}",
        f"Category: {product.display_category or product.product_type.replace('_', ' ')}",
        f"Skill level: {product.skill_level or 'intermediate'}",
        f"Description: {(product.about or product.description or '').strip()}",
    ]
    if specs:
        details.append(f"Technical specs: {', '.join(specs[:5])}")
    if outcomes:
        details.append(f"Learning outcomes: {', '.join(outcomes[:5])}")
    if style_hint.strip():
        details.append(f"Style hint: {style_hint.strip()}")

    details.append(
        "Create a realistic, professional, enterprise virtual lab hero image, 16:9, no text, no logos, no watermark."
    )
    return " ".join(detail for detail in details if detail)


def generate_product_image_from_provider(*, prompt: str) -> tuple[bytes, str]:
    access_key = settings.UNSPLASH_ACCESS_KEY
    base_url = settings.UNSPLASH_BASE_URL.rstrip("/")
    timeout_seconds = settings.UNSPLASH_TIMEOUT_SECONDS

    if not access_key:
        raise ValueError("UNSPLASH_ACCESS_KEY is not configured")

    def _extract_segment(label: str, source: str) -> str:
        pattern = rf"{re.escape(label)}\s*:\s*(.*?)(?=\s+[A-Za-z ]+\s*:|$)"
        match = re.search(pattern, source, flags=re.IGNORECASE)
        return (match.group(1).strip() if match else "").strip(",.; ")

    cleaned_prompt = " ".join(prompt.split())
    lab_name = _extract_segment("Lab name", cleaned_prompt)
    category = _extract_segment("Category", cleaned_prompt)
    short_prompt_tokens = re.findall(r"[A-Za-z0-9][A-Za-z0-9+.-]*", cleaned_prompt)
    short_prompt = " ".join(short_prompt_tokens[:12]).strip()

    search_queries: list[str] = []
    for candidate in [
        cleaned_prompt[:180].strip(),
        lab_name,
        f"{category} lab" if category else "",
        short_prompt,
        "enterprise data center",
        "network lab",
        "cloud infrastructure",
    ]:
        if candidate and candidate not in search_queries:
            search_queries.append(candidate)

    endpoint = f"{base_url}/search/photos"
    headers = {
        "Authorization": f"Client-ID {access_key}",
        "Accept-Version": "v1",
    }
    selected: dict | None = None
    for query in search_queries:
        params = {
            "query": query,
            "orientation": "landscape",
            "per_page": 10,
            "content_filter": "high",
        }
        response = requests.get(endpoint, params=params, headers=headers, timeout=timeout_seconds)
        if response.status_code >= 400:
            detail = response.text
            try:
                as_json = response.json()
                if isinstance(as_json, dict):
                    detail = str(as_json.get("error") or as_json.get("detail") or detail)
            except Exception:
                pass
            raise ValueError(f"Unsplash search failed ({response.status_code}): {detail}")

        payload = response.json()
        results = payload.get("results", []) if isinstance(payload, dict) else []
        if results:
            # Prefer the highest-resolution candidate from the first matching page.
            selected = max(results, key=lambda item: int(item.get("width", 0)) * int(item.get("height", 0)))
            break

    if not selected:
        raise ValueError("Unsplash returned no images for generated search queries")

    urls = selected.get("urls", {}) if isinstance(selected, dict) else {}
    image_url = (
        urls.get("regular")
        or urls.get("full")
        or urls.get("raw")
        or urls.get("small")
    )
    if not image_url:
        raise ValueError("Unsplash response did not include a downloadable image URL")

    image_response = requests.get(image_url, timeout=timeout_seconds)
    if image_response.status_code >= 400:
        raise ValueError(f"Unsplash image download failed ({image_response.status_code})")

    # Best-effort tracking ping expected by Unsplash API guidelines.
    links = selected.get("links", {}) if isinstance(selected, dict) else {}
    download_location = links.get("download_location")
    if download_location:
        try:
            requests.get(download_location, params={"client_id": access_key}, timeout=timeout_seconds)
        except Exception:
            pass

    content_type = image_response.headers.get("content-type", "").split(";")[0].strip().lower()
    if not content_type.startswith("image/"):
        raise ValueError("Unsplash image download did not return image content")

    return image_response.content, content_type
