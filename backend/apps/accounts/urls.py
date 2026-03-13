from django.urls import path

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
]
