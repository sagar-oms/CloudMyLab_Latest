from django.urls import path

from apps.accounts.views_admin_internal import (
    AdminInternalUserActionsView,
    AdminInternalUserAuditView,
    AdminInternalUserDeleteView,
    AdminInternalUserFeedbackView,
    AdminInternalUserListView,
    AdminInternalUserOverviewView,
    AdminInternalUserScheduleView,
    AdminInternalUserTicketsView,
)
from apps.accounts.views_admin import (
    AdminCustomerActionsView,
    AdminCustomerAuditView,
    AdminCustomerBillingView,
    AdminCustomerFeedbackView,
    AdminCustomerListView,
    AdminCustomerOrdersView,
    AdminCustomerOverviewView,
    AdminCustomerSubscriptionsView,
    AdminCustomerTicketsView,
    AdminCustomerTimelineView,
    AdminDashboardSummaryView,
)
from apps.accounts.views import (
    CustomerLoginView,
    ForgotPasswordView,
    LogoutView,
    ProfileBillingView,
    ProfilePasswordChangeView,
    ProfileView,
    RefreshView,
    RegisterView,
    ResetPasswordView,
    StaffLoginView,
    VerifyEmailView,
)

urlpatterns = [
    path("auth/register", RegisterView.as_view(), name="auth-register"),
    path("auth/verify-email", VerifyEmailView.as_view(), name="auth-verify-email"),
    path("auth/login", CustomerLoginView.as_view(), name="auth-login"),
    path("auth/staff-login", StaffLoginView.as_view(), name="auth-staff-login"),
    path("auth/refresh", RefreshView.as_view(), name="auth-refresh"),
    path("auth/logout", LogoutView.as_view(), name="auth-logout"),
    path("auth/forgot-password", ForgotPasswordView.as_view(), name="auth-forgot-password"),
    path("auth/reset-password", ResetPasswordView.as_view(), name="auth-reset-password"),
    path("profile", ProfileView.as_view(), name="profile"),
    path("profile/change-password", ProfilePasswordChangeView.as_view(), name="profile-change-password"),
    path("profile/billing", ProfileBillingView.as_view(), name="profile-billing"),
    # Admin: Dashboard
    path("admin/dashboard/summary", AdminDashboardSummaryView.as_view(), name="admin-dashboard-summary"),
    # Admin: Customer 360
    path("admin/customers", AdminCustomerListView.as_view(), name="admin-customer-list"),
    path("admin/customers/<str:user_id>/overview", AdminCustomerOverviewView.as_view(), name="admin-customer-overview"),
    path("admin/customers/<str:user_id>/orders", AdminCustomerOrdersView.as_view(), name="admin-customer-orders"),
    path("admin/customers/<str:user_id>/billing", AdminCustomerBillingView.as_view(), name="admin-customer-billing"),
    path("admin/customers/<str:user_id>/subscriptions", AdminCustomerSubscriptionsView.as_view(), name="admin-customer-subscriptions"),
    path("admin/customers/<str:user_id>/tickets", AdminCustomerTicketsView.as_view(), name="admin-customer-tickets"),
    path("admin/customers/<str:user_id>/feedback", AdminCustomerFeedbackView.as_view(), name="admin-customer-feedback"),
    path("admin/customers/<str:user_id>/audit", AdminCustomerAuditView.as_view(), name="admin-customer-audit"),
    path("admin/customers/<str:user_id>/timeline", AdminCustomerTimelineView.as_view(), name="admin-customer-timeline"),
    path("admin/customers/<str:user_id>/actions", AdminCustomerActionsView.as_view(), name="admin-customer-actions"),
    # Admin: Internal Users
    path("admin/internal-users", AdminInternalUserListView.as_view(), name="admin-internal-user-list"),
    path("admin/internal-users/<str:user_id>/overview", AdminInternalUserOverviewView.as_view(), name="admin-internal-user-overview"),
    path("admin/internal-users/<str:user_id>/tickets", AdminInternalUserTicketsView.as_view(), name="admin-internal-user-tickets"),
    path("admin/internal-users/<str:user_id>/feedback", AdminInternalUserFeedbackView.as_view(), name="admin-internal-user-feedback"),
    path("admin/internal-users/<str:user_id>/audit", AdminInternalUserAuditView.as_view(), name="admin-internal-user-audit"),
    path("admin/internal-users/<str:user_id>/actions", AdminInternalUserActionsView.as_view(), name="admin-internal-user-actions"),
    path("admin/internal-users/<str:user_id>/delete", AdminInternalUserDeleteView.as_view(), name="admin-internal-user-delete"),
    path("admin/internal-users/<str:user_id>/schedule", AdminInternalUserScheduleView.as_view(), name="admin-internal-user-schedule"),
]
