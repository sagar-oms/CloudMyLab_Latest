from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction

from apps.cloud_instances.constants import CloudInstanceSize, CloudInstanceStatus
from apps.cloud_instances.models import (
    CloudInstancePlan,
    CloudSubscriptionPlanChange,
    CustomerCloudSubscription,
)

SIZE_RANK = {
    CloudInstanceSize.SMALL: 1,
    CloudInstanceSize.MEDIUM: 2,
    CloudInstanceSize.LARGE: 3,
}
UPGRADE_ALLOWED_STATUSES = {
    CloudInstanceStatus.PAYMENT_CONFIRMED,
    CloudInstanceStatus.READY,
    CloudInstanceStatus.EXPIRING_SOON,
}


@dataclass(frozen=True)
class CloudUpgradePreview:
    subscription: CustomerCloudSubscription
    current_plan: CloudInstancePlan
    target_plan: CloudInstancePlan
    proration_charge_usd: Decimal
    effective_at: datetime


class CloudUpgradeService:
    @staticmethod
    def preview_upgrade(*, subscription: CustomerCloudSubscription, target_plan: CloudInstancePlan) -> CloudUpgradePreview:
        current_plan = subscription.plan
        status = str(subscription.status or "").strip()
        if status not in UPGRADE_ALLOWED_STATUSES:
            raise ValueError("Subscription is not in an upgradable state.")

        if current_plan.family_id != target_plan.family_id:
            raise ValueError("Upgrade must stay within the same family.")
        if current_plan.billing_interval != target_plan.billing_interval:
            raise ValueError("Upgrade must keep the same billing interval.")
        if not target_plan.is_active or not target_plan.family.is_active:
            raise ValueError("Target plan is inactive.")

        current_rank = SIZE_RANK.get(current_plan.size, 0)
        target_rank = SIZE_RANK.get(target_plan.size, 0)
        if target_rank <= current_rank:
            raise ValueError("Target plan must be a higher size upgrade.")

        diff = Decimal(target_plan.price_usd) - Decimal(current_plan.price_usd)
        proration = (diff * Decimal("0.5")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        if proration < Decimal("0.00"):
            proration = Decimal("0.00")

        return CloudUpgradePreview(
            subscription=subscription,
            current_plan=current_plan,
            target_plan=target_plan,
            proration_charge_usd=proration,
            effective_at=datetime.now(tz=UTC),
        )

    @staticmethod
    @transaction.atomic
    def apply_upgrade(*, subscription: CustomerCloudSubscription, target_plan: CloudInstancePlan) -> CloudSubscriptionPlanChange:
        locked_subscription = (
            CustomerCloudSubscription.objects.select_for_update()
            .select_related("plan", "plan__family")
            .filter(id=subscription.id)
            .first()
        )
        if locked_subscription is None:
            raise ValueError("Subscription not found.")

        preview = CloudUpgradeService.preview_upgrade(subscription=locked_subscription, target_plan=target_plan)
        previous_plan = preview.current_plan

        metadata = dict(locked_subscription.metadata or {})
        metadata["last_upgrade_requested_at"] = preview.effective_at.isoformat()
        metadata["last_upgrade_from_plan_id"] = str(previous_plan.id)
        metadata["last_upgrade_to_plan_id"] = str(target_plan.id)
        locked_subscription.plan = target_plan
        locked_subscription.metadata = metadata
        locked_subscription.save(update_fields=["plan", "metadata", "updated_at"])

        return CloudSubscriptionPlanChange.objects.create(
            subscription=locked_subscription,
            previous_plan=previous_plan,
            new_plan=target_plan,
            change_type="upgrade",
            proration_charge_usd=preview.proration_charge_usd,
            currency=target_plan.currency or "USD",
            effective_at=preview.effective_at,
            stripe_proration_mode="pending_stripe_sync",
            metadata={
                "billing_interval": target_plan.billing_interval,
                "stripe_subscription_id": locked_subscription.stripe_subscription_id,
            },
        )
