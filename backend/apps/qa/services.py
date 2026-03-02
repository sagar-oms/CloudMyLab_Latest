from __future__ import annotations

from apps.products.models import QAChecklistTemplate
from apps.qa.models import QAChecklistItem


def initialize_checklist_for_order(order) -> int:
    created_count = 0

    product_ids = order.items.values_list("product_id", flat=True).distinct()
    templates = QAChecklistTemplate.objects.filter(product_id__in=product_ids).order_by("order")

    for template in templates:
        _item, created = QAChecklistItem.objects.get_or_create(
            order=order,
            checklist_key=template.checklist_key,
            defaults={
                "label": template.label,
                "description": template.description,
                "is_required": template.is_required,
                "display_order": template.order,
            },
        )
        if created:
            created_count += 1

    return created_count
