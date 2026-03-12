from __future__ import annotations

import uuid

import stripe
from django.conf import settings

from apps.cloud_instances.constants import CloudInstanceBillingInterval
from apps.cloud_instances.models import CustomerCloudSubscription


def _stripe_recurring_for(interval: str) -> dict[str, int | str]:
    if interval == CloudInstanceBillingInterval.WEEKLY:
        return {"interval": "week", "interval_count": 1}
    if interval == CloudInstanceBillingInterval.QUARTERLY:
        return {"interval": "month", "interval_count": 3}
    if interval == CloudInstanceBillingInterval.YEARLY:
        return {"interval": "year", "interval_count": 1}
    return {"interval": "month", "interval_count": 1}


class CloudStripeService:
    @staticmethod
    def create_subscription_checkout_session(
        *,
        subscription: CustomerCloudSubscription,
        success_url: str,
        cancel_url: str,
    ) -> tuple[str, str]:
        if settings.STRIPE_MOCK_MODE:
            session_id = f"cs_test_{uuid.uuid4().hex}"
            checkout_url = f"{success_url}?session_id={session_id}&mock=true"
            return checkout_url, session_id

        plan = subscription.plan
        metadata = {
            "payment_scope": "cloud_instance",
            "internal_subscription_id": str(subscription.id),
            "plan_id": str(plan.id),
        }
        line_item: dict[str, object]
        if plan.stripe_price_id:
            line_item = {"price": plan.stripe_price_id, "quantity": 1}
        else:
            recurring = _stripe_recurring_for(plan.billing_interval)
            line_item = {
                "price_data": {
                    "currency": str(plan.currency or "USD").lower(),
                    "unit_amount": int(plan.price_usd * 100),
                    "product_data": {"name": plan.display_name},
                    "recurring": recurring,
                },
                "quantity": 1,
            }

        stripe.api_key = settings.STRIPE_SECRET_KEY
        session = stripe.checkout.Session.create(
            mode="subscription",
            success_url=success_url,
            cancel_url=cancel_url,
            customer_email=subscription.customer.email,
            line_items=[line_item],
            metadata=metadata,
            subscription_data={"metadata": metadata},
        )
        return session.url, session.id

