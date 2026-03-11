from django.urls import path

from apps.accounts.views import (
    CustomerLoginView,
    LogoutView,
    ProfileBillingView,
    ProfilePasswordChangeView,
    ProfileView,
    RefreshView,
    RegisterView,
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
    path("profile", ProfileView.as_view(), name="profile"),
    path("profile/change-password", ProfilePasswordChangeView.as_view(), name="profile-change-password"),
    path("profile/billing", ProfileBillingView.as_view(), name="profile-billing"),
]
