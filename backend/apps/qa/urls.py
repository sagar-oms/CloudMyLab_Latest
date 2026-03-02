from django.urls import path

from apps.qa.views import (
    AdminAuditLogView,
    AdminAWXTemplatesView,
    AdminCancelOrderView,
    AdminCustomerDetailView,
    AdminDeliverOrderView,
    AdminDevMockAWXCallbackView,
    AdminDevTriggerDestroyView,
    AdminDevTriggerProvisioningView,
    AdminOrderAuditView,
    AdminOrderAWXJobsView,
    AdminOrderDetailView,
    AdminOrderQueueView,
    AdminQACompleteItemView,
    AdminQAFailItemView,
    AdminQAResolveItemView,
    AdminRetryProvisioningView,
)

urlpatterns = [
    path("admin/orders/queue", AdminOrderQueueView.as_view(), name="admin-order-queue"),
    path("admin/orders/<uuid:order_id>", AdminOrderDetailView.as_view(), name="admin-order-detail"),
    path("admin/orders/<uuid:order_id>/qa/complete-item", AdminQACompleteItemView.as_view(), name="admin-qa-complete-item"),
    path("admin/orders/<uuid:order_id>/qa/fail-item", AdminQAFailItemView.as_view(), name="admin-qa-fail-item"),
    path("admin/orders/<uuid:order_id>/qa/resolve-item", AdminQAResolveItemView.as_view(), name="admin-qa-resolve-item"),
    path("admin/orders/<uuid:order_id>/deliver", AdminDeliverOrderView.as_view(), name="admin-order-deliver"),
    path("admin/orders/<uuid:order_id>/cancel", AdminCancelOrderView.as_view(), name="admin-order-cancel"),
    path("admin/orders/<uuid:order_id>/awx-jobs", AdminOrderAWXJobsView.as_view(), name="admin-order-awx-jobs"),
    path("admin/orders/<uuid:order_id>/audit", AdminOrderAuditView.as_view(), name="admin-order-audit"),
    path("admin/orders/<uuid:order_id>/retry-provisioning", AdminRetryProvisioningView.as_view(), name="admin-order-retry-provisioning"),
    path("admin/logs/audit", AdminAuditLogView.as_view(), name="admin-audit-log"),
    path("admin/customers/<uuid:user_id>", AdminCustomerDetailView.as_view(), name="admin-customer-detail"),
    path("admin/integrations/awx-templates", AdminAWXTemplatesView.as_view(), name="admin-awx-templates"),
    path("admin/dev/trigger-provisioning", AdminDevTriggerProvisioningView.as_view(), name="admin-dev-trigger-provisioning"),
    path("admin/dev/trigger-destroy", AdminDevTriggerDestroyView.as_view(), name="admin-dev-trigger-destroy"),
    path("admin/dev/mock-awx-callback", AdminDevMockAWXCallbackView.as_view(), name="admin-dev-mock-awx-callback"),
]
