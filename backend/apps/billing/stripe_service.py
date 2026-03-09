from __future__ import annotations

import uuid

import stripe
from django.conf import settings

from apps.orders.models import Order, OrderExtension


class StripeService:
    @staticmethod
    def create_checkout_session(*, order: Order, success_url: str, cancel_url: str) -> tuple[str, str]:
        if settings.STRIPE_MOCK_MODE:
            session_id = f"cs_test_{uuid.uuid4().hex}"
            checkout_url = f"{success_url}?session_id={session_id}&mock=true"
            return checkout_url, session_id

        stripe.api_key = settings.STRIPE_SECRET_KEY
        session = stripe.checkout.Session.create(
            mode="payment",
            success_url=success_url,
            cancel_url=cancel_url,
            customer_email=order.customer.email,
            line_items=[
                {
                    "price_data": {
                        "currency": "usd",
                        "product_data": {"name": f"CloudMyLab Order {order.id}"},
                        "unit_amount": int(order.total_amount_usd * 100),
                    },
                    "quantity": 1,
                }
            ],
            payment_intent_data={
                "metadata": {
                    "order_id": str(order.id),
                    "payment_scope": "order",
                }
            },
            metadata={
                "order_id": str(order.id),
                "payment_scope": "order",
            },
        )
        return session.url, session.id

    @staticmethod
    def create_extension_checkout_session(
        *, order: Order, extension: OrderExtension, success_url: str, cancel_url: str
    ) -> tuple[str, str]:
        if settings.STRIPE_MOCK_MODE:
            session_id = f"cs_test_{uuid.uuid4().hex}"
            checkout_url = f"{success_url}?session_id={session_id}&mock=true"
            return checkout_url, session_id

        stripe.api_key = settings.STRIPE_SECRET_KEY
        session = stripe.checkout.Session.create(
            mode="payment",
            success_url=success_url,
            cancel_url=cancel_url,
            customer_email=order.customer.email,
            line_items=[
                {
                    "price_data": {
                        "currency": "usd",
                        "product_data": {"name": f"CloudMyLab Extension {extension.id}"},
                        "unit_amount": int(extension.cost_usd * 100),
                    },
                    "quantity": 1,
                }
            ],
            payment_intent_data={
                "metadata": {
                    "order_id": str(order.id),
                    "extension_id": str(extension.id),
                    "payment_scope": "extension",
                }
            },
            metadata={
                "order_id": str(order.id),
                "extension_id": str(extension.id),
                "payment_scope": "extension",
            },
        )
        return session.url, session.id
