from __future__ import annotations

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
    LoginSerializer,
    RegisterSerializer,
    UserSerializer,
    VerifyEmailSerializer,
)
from apps.accounts.services import (
    AuthenticationFailedError,
    AuthService,
    EmailNotVerifiedError,
    EmailVerificationError,
    RoleNotAllowedError,
)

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
    )
)
class ProfileView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, *args, **kwargs):
        return Response(UserSerializer(request.user).data, status=status.HTTP_200_OK)
