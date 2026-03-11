from django.urls import path

from apps.billing.views import (
    AdminStripeReconciliationSyncView,
    AdminStripeReconciliationView,
    ApplyCouponView,
    CheckoutSessionView,
    StripeWebhookView,
)

urlpatterns = [
    path("checkout/session", CheckoutSessionView.as_view(), name="checkout-session"),
    path("checkout/apply-coupon", ApplyCouponView.as_view(), name="checkout-apply-coupon"),
    path("webhooks/stripe", StripeWebhookView.as_view(), name="webhook-stripe"),
    path("admin/stripe/reconciliation", AdminStripeReconciliationView.as_view(), name="admin-stripe-reconciliation"),
    path(
        "admin/stripe/reconciliation/sync",
        AdminStripeReconciliationSyncView.as_view(),
        name="admin-stripe-reconciliation-sync",
    ),
]
