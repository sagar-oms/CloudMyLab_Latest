from __future__ import annotations

from decimal import Decimal

from drf_spectacular.utils import (
    OpenApiResponse,
    extend_schema,
    extend_schema_view,
    inline_serializer,
)
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import UserRole
from apps.accounts.serializers import (
    ForgotPasswordSerializer,
    LoginSerializer,
    PasswordChangeSerializer,
    ProfileBillingSerializer,
    ProfileUpdateSerializer,
    RegisterSerializer,
    ResetPasswordSerializer,
    UserSerializer,
    VerifyEmailSerializer,
)
from apps.accounts.services import (
    AccountDeactivatedError,
    AuthenticationFailedError,
    AuthService,
    EmailNotVerifiedError,
    EmailVerificationError,
    PasswordResetError,
    RoleNotAllowedError,
)
from apps.orders.models import Order, OrderExtension

auth_service = AuthService()


AuthSuccessMessageSerializer = inline_serializer(
    name="AuthSuccessMessage",
    fields={"message": serializers.CharField()},
)

LoginResponseSerializer = inline_serializer(
    name="LoginResponse",
    fields={
        "access_token": serializers.CharField(),
        "user": UserSerializer(),
    },
)

RegisterResponseSerializer = inline_serializer(
    name="RegisterResponse",
    fields={
        "user_id": serializers.UUIDField(),
        "message": serializers.CharField(),
    },
)


@extend_schema_view(
    post=extend_schema(
        tags=["Auth"],
        summary="Register Customer",
        description="Register a new customer account and trigger email verification.",
        request=RegisterSerializer,
        responses={201: RegisterResponseSerializer, 400: OpenApiResponse(description="Validation error")},
    )
)
class RegisterView(APIView):
    permission_classes = [AllowAny]

    def post(self, request, *args, **kwargs):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = auth_service.register_customer(**serializer.validated_data)
        return Response(
            {
                "user_id": str(user.id),
                "message": "Verification email sent",
            },
            status=status.HTTP_201_CREATED,
        )


@extend_schema_view(
    post=extend_schema(
        tags=["Auth"],
        summary="Verify Email",
        description="Verify account email using the token previously sent to the user.",
        request=VerifyEmailSerializer,
        responses={200: AuthSuccessMessageSerializer, 400: OpenApiResponse(description="Invalid token/email")},
    )
)
class VerifyEmailView(APIView):
    permission_classes = [AllowAny]

    def post(self, request, *args, **kwargs):
        serializer = VerifyEmailSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            auth_service.verify_email(**serializer.validated_data)
        except EmailVerificationError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response({"message": "Email verified"}, status=status.HTTP_200_OK)


class BaseLoginView(APIView):
    permission_classes = [AllowAny]
    allowed_roles: set[str] = set()

    def post(self, request, *args, **kwargs):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            user, token_pair = auth_service.authenticate_user(
                email=serializer.validated_data["email"],
                password=serializer.validated_data["password"],
                allowed_roles=self.allowed_roles,
            )
        except AccountDeactivatedError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except RoleNotAllowedError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except EmailNotVerifiedError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except AuthenticationFailedError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_401_UNAUTHORIZED)

        response = Response(
            {
                "access_token": token_pair.access_token,
                "user": UserSerializer(user).data,
            },
            status=status.HTTP_200_OK,
        )
        auth_service.set_refresh_cookie(response, token_pair.refresh_token)
        return response


@extend_schema_view(
    post=extend_schema(
        tags=["Auth"],
        summary="Customer Login",
        description="Authenticate a customer and return access token plus refresh cookie.",
        request=LoginSerializer,
        responses={
            200: LoginResponseSerializer,
            401: OpenApiResponse(description="Invalid credentials"),
            403: OpenApiResponse(description="Role/email verification failure"),
        },
    )
)
class CustomerLoginView(BaseLoginView):
    allowed_roles = {UserRole.CUSTOMER}


@extend_schema_view(
    post=extend_schema(
        tags=["Auth"],
        summary="Staff Login",
        description="Authenticate support/admin users and return access token plus refresh cookie.",
        request=LoginSerializer,
        responses={
            200: LoginResponseSerializer,
            401: OpenApiResponse(description="Invalid credentials"),
            403: OpenApiResponse(description="Role/email verification failure"),
        },
    )
)
class StaffLoginView(BaseLoginView):
    allowed_roles = {UserRole.L1_SUPPORT, UserRole.L2_SUPPORT, UserRole.ADMIN}


@extend_schema_view(
    post=extend_schema(
        tags=["Auth"],
        summary="Refresh Access Token",
        description="Issue a new access token from refresh cookie.",
        request=None,
        auth=[],
        responses={200: inline_serializer(name="RefreshResponse", fields={"access_token": serializers.CharField()})},
    )
)
class RefreshView(APIView):
    permission_classes = [AllowAny]

    def post(self, request, *args, **kwargs):
        refresh_token = request.COOKIES.get(auth_service.REFRESH_COOKIE_NAME)
        if not refresh_token:
            return Response({"detail": "Refresh token missing"}, status=status.HTTP_401_UNAUTHORIZED)

        try:
            access_token = auth_service.access_token_from_refresh_token(refresh_token)
        except AuthenticationFailedError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_401_UNAUTHORIZED)

        return Response({"access_token": access_token}, status=status.HTTP_200_OK)


@extend_schema_view(
    post=extend_schema(
        tags=["Auth"],
        summary="Logout",
        description="Clear refresh cookie and logout current session.",
        request=None,
        auth=[],
        responses={200: AuthSuccessMessageSerializer},
    )
)
class LogoutView(APIView):
    permission_classes = [AllowAny]

    def post(self, request, *args, **kwargs):
        response = Response({"message": "Logged out"}, status=status.HTTP_200_OK)
        auth_service.clear_refresh_cookie(response)
        return response


@extend_schema_view(
    get=extend_schema(
        tags=["Auth"],
        summary="Get Profile",
        description="Return current authenticated user profile.",
        responses={200: UserSerializer},
    ),
    patch=extend_schema(
        tags=["Auth"],
        summary="Update Profile Settings",
        description="Update profile fields and notification preferences for current authenticated user.",
        request=ProfileUpdateSerializer,
        responses={200: UserSerializer},
    )
)
class ProfileView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, *args, **kwargs):
        return Response(UserSerializer(request.user).data, status=status.HTTP_200_OK)

    def patch(self, request, *args, **kwargs):
        serializer = ProfileUpdateSerializer(request.user, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(UserSerializer(request.user).data, status=status.HTTP_200_OK)


@extend_schema_view(
    post=extend_schema(
        tags=["Auth"],
        summary="Forgot Password",
        description="Request a password reset email. Always returns 200 to avoid user enumeration.",
        request=ForgotPasswordSerializer,
        responses={200: AuthSuccessMessageSerializer},
    )
)
class ForgotPasswordView(APIView):
    permission_classes = [AllowAny]

    def post(self, request, *args, **kwargs):
        serializer = ForgotPasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        auth_service.request_password_reset(email=serializer.validated_data["email"])
        return Response({"message": "If an account exists, a reset email has been sent."}, status=status.HTTP_200_OK)


@extend_schema_view(
    post=extend_schema(
        tags=["Auth"],
        summary="Reset Password",
        description="Reset password using the token sent by email.",
        request=ResetPasswordSerializer,
        responses={200: AuthSuccessMessageSerializer, 400: OpenApiResponse(description="Invalid/expired token")},
    )
)
class ResetPasswordView(APIView):
    permission_classes = [AllowAny]

    def post(self, request, *args, **kwargs):
        serializer = ResetPasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            auth_service.confirm_password_reset(
                email=serializer.validated_data["email"],
                token=serializer.validated_data["token"],
                new_password=serializer.validated_data["new_password"],
            )
        except PasswordResetError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response({"message": "Password reset successfully."}, status=status.HTTP_200_OK)


@extend_schema_view(
    post=extend_schema(
        tags=["Auth"],
        summary="Change Account Password",
        description="Change password for current authenticated user.",
        request=PasswordChangeSerializer,
        responses={200: AuthSuccessMessageSerializer, 400: OpenApiResponse(description="Validation error")},
    )
)
class ProfilePasswordChangeView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, *args, **kwargs):
        serializer = PasswordChangeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        if not request.user.check_password(serializer.validated_data["current_password"]):
            return Response({"detail": "Current password is incorrect."}, status=status.HTTP_400_BAD_REQUEST)

        request.user.set_password(serializer.validated_data["new_password"])
        request.user.save(update_fields=["password", "updated_at"])
        return Response({"message": "Password updated successfully."}, status=status.HTTP_200_OK)


@extend_schema_view(
    get=extend_schema(
        tags=["Auth"],
        summary="Get Profile Billing History",
        description="Return billing summary and transaction history for current authenticated user.",
        responses={200: ProfileBillingSerializer},
    )
)
class ProfileBillingView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, *args, **kwargs):
        orders = list(
            Order.objects.filter(customer=request.user, payment_confirmed_at__isnull=False)
            .prefetch_related("items")
            .order_by("-payment_confirmed_at")
        )
        extensions = list(
            OrderExtension.objects.filter(order__customer=request.user, paid_at__isnull=False)
            .select_related("order")
            .order_by("-paid_at")
        )

        base_orders_total = Decimal("0")
        transactions: list[dict] = []

        for order in orders:
            base_amount = sum((item.unit_price_usd for item in order.items.all()), Decimal("0"))
            base_orders_total += base_amount
            first_item = next(iter(order.items.all()), None)
            description = first_item.product.name if first_item else "Lab Order"
            transactions.append(
                {
                    "id": str(order.id),
                    "type": "ORDER",
                    "order_id": order.id,
                    "description": f"Order payment · {description}",
                    "amount_usd": f"{base_amount:.2f}",
                    "status": "SUCCESS",
                    "paid_at": order.payment_confirmed_at,
                    "payment_intent_id": order.stripe_payment_intent_id or "",
                }
            )

        extensions_total = Decimal("0")
        for extension in extensions:
            extensions_total += extension.cost_usd
            transactions.append(
                {
                    "id": str(extension.id),
                    "type": "EXTENSION",
                    "order_id": extension.order_id,
                    "description": f"Order extension · +{extension.extension_days} day(s)",
                    "amount_usd": f"{extension.cost_usd:.2f}",
                    "status": "SUCCESS",
                    "paid_at": extension.paid_at,
                    "payment_intent_id": extension.stripe_payment_intent_id or "",
                }
            )

        transactions.sort(key=lambda entry: entry["paid_at"], reverse=True)
        payload = {
            "summary": {
                "base_orders_paid_usd": f"{base_orders_total:.2f}",
                "extensions_paid_usd": f"{extensions_total:.2f}",
                "total_paid_usd": f"{(base_orders_total + extensions_total):.2f}",
                "transaction_count": len(transactions),
            },
            "transactions": transactions,
        }
        return Response(ProfileBillingSerializer(payload).data, status=status.HTTP_200_OK)
