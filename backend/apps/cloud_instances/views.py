from __future__ import annotations

from django.db.models import QuerySet
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsAdminOnly, IsCustomer
from apps.cloud_instances.constants import CloudInstanceStatus
from apps.cloud_instances.models import (
    CloudInstancePlan,
    CloudInstanceResource,
    CloudProductFamily,
    CustomerCloudSubscription,
)
from apps.cloud_instances.serializers import (
    CloudInstancePlanAdminSerializer,
    CloudInstancePlanSerializer,
    CloudInstanceResourceSerializer,
    CloudProductFamilyAdminSerializer,
    CloudProductFamilySerializer,
    CustomerCloudSubscriptionSerializer,
)

INACTIVE_SUBSCRIPTION_STATUSES = {
    CloudInstanceStatus.EXPIRED.value,
    CloudInstanceStatus.DECOMMISSIONED.value,
}


def _bool_query(value: str | None, *, default: bool) -> bool:
    if value is None:
        return default
    normalized = value.strip().lower()
    if normalized in {"1", "true", "yes", "y"}:
        return True
    if normalized in {"0", "false", "no", "n"}:
        return False
    return default


class CloudProductFamilyListView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Products"],
        summary="List Cloud Instance Families",
        parameters=[OpenApiParameter(name="active", required=False, type=bool)],
        responses={200: CloudProductFamilySerializer(many=True)},
    )
    def get(self, request, *args, **kwargs):
        only_active = _bool_query(request.query_params.get("active"), default=True)
        queryset: QuerySet[CloudProductFamily] = CloudProductFamily.objects.all().order_by("display_name")
        if only_active:
            queryset = queryset.filter(is_active=True)
        serializer = CloudProductFamilySerializer(queryset, many=True)
        return Response(serializer.data)


class CloudInstancePlanListView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Products"],
        summary="List Cloud Instance Plans",
        parameters=[
            OpenApiParameter(name="family", required=False, type=str),
            OpenApiParameter(name="billing_interval", required=False, type=str),
            OpenApiParameter(name="active", required=False, type=bool),
        ],
        responses={200: CloudInstancePlanSerializer(many=True)},
    )
    def get(self, request, *args, **kwargs):
        queryset: QuerySet[CloudInstancePlan] = CloudInstancePlan.objects.select_related("family").order_by(
            "family__display_name",
            "size",
            "billing_interval",
        )

        family = (request.query_params.get("family") or "").strip()
        if family:
            queryset = queryset.filter(family__code=family)

        billing_interval = (request.query_params.get("billing_interval") or "").strip()
        if billing_interval:
            queryset = queryset.filter(billing_interval=billing_interval)

        only_active = _bool_query(request.query_params.get("active"), default=True)
        if only_active:
            queryset = queryset.filter(is_active=True, family__is_active=True)

        serializer = CloudInstancePlanSerializer(queryset, many=True)
        return Response(serializer.data)


class CustomerCloudSubscriptionListView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Orders"],
        summary="List Current User Cloud Subscriptions",
        parameters=[OpenApiParameter(name="active", required=False, type=bool)],
        responses={200: CustomerCloudSubscriptionSerializer(many=True)},
    )
    def get(self, request, *args, **kwargs):
        queryset: QuerySet[CustomerCloudSubscription] = (
            CustomerCloudSubscription.objects.select_related("plan", "plan__family")
            .filter(customer=request.user)
            .order_by("-created_at")
        )

        only_active = _bool_query(request.query_params.get("active"), default=False)
        if only_active:
            queryset = queryset.exclude(status__in=INACTIVE_SUBSCRIPTION_STATUSES)

        serializer = CustomerCloudSubscriptionSerializer(queryset, many=True)
        return Response(serializer.data)


class CustomerCloudInstanceListView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Orders"],
        summary="List Current User Cloud Instances",
        parameters=[OpenApiParameter(name="active", required=False, type=bool)],
        responses={200: CloudInstanceResourceSerializer(many=True)},
    )
    def get(self, request, *args, **kwargs):
        queryset: QuerySet[CloudInstanceResource] = (
            CloudInstanceResource.objects.select_related("subscription", "subscription__plan", "subscription__plan__family")
            .filter(subscription__customer=request.user)
            .order_by("-created_at")
        )

        only_active = _bool_query(request.query_params.get("active"), default=False)
        if only_active:
            queryset = queryset.exclude(subscription__status__in=INACTIVE_SUBSCRIPTION_STATUSES)

        serializer = CloudInstanceResourceSerializer(queryset, many=True)
        return Response(serializer.data)


class CustomerCloudInstanceDetailView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Orders"],
        summary="Get Current User Cloud Instance Detail",
        responses={200: CloudInstanceResourceSerializer},
    )
    def get(self, request, resource_id, *args, **kwargs):
        resource = (
            CloudInstanceResource.objects.select_related("subscription")
            .filter(id=resource_id, subscription__customer=request.user)
            .first()
        )
        if resource is None:
            return Response({"detail": "Not found."}, status=404)
        serializer = CloudInstanceResourceSerializer(resource)
        return Response(serializer.data)


class AdminCloudProductFamilyListCreateView(APIView):
    permission_classes = [IsAuthenticated, IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="List/Create Cloud Product Families",
        responses={200: CloudProductFamilyAdminSerializer(many=True), 201: CloudProductFamilyAdminSerializer},
    )
    def get(self, request, *args, **kwargs):
        queryset = CloudProductFamily.objects.all().order_by("display_name")
        serializer = CloudProductFamilyAdminSerializer(queryset, many=True)
        return Response(serializer.data)

    def post(self, request, *args, **kwargs):
        serializer = CloudProductFamilyAdminSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        family = serializer.save()
        return Response(CloudProductFamilyAdminSerializer(family).data, status=201)


class AdminCloudProductFamilyDetailView(APIView):
    permission_classes = [IsAuthenticated, IsAdminOnly]

    def patch(self, request, family_id, *args, **kwargs):
        family = CloudProductFamily.objects.filter(id=family_id).first()
        if family is None:
            return Response({"detail": "Not found."}, status=404)
        serializer = CloudProductFamilyAdminSerializer(family, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        family = serializer.save()
        return Response(CloudProductFamilyAdminSerializer(family).data)


class AdminCloudInstancePlanListCreateView(APIView):
    permission_classes = [IsAuthenticated, IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="List/Create Cloud Instance Plans",
        responses={200: CloudInstancePlanAdminSerializer(many=True), 201: CloudInstancePlanAdminSerializer},
    )
    def get(self, request, *args, **kwargs):
        queryset = CloudInstancePlan.objects.select_related("family").all().order_by(
            "family__display_name",
            "size",
            "billing_interval",
        )
        serializer = CloudInstancePlanAdminSerializer(queryset, many=True)
        return Response(serializer.data)

    def post(self, request, *args, **kwargs):
        serializer = CloudInstancePlanAdminSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        plan = serializer.save()
        return Response(CloudInstancePlanAdminSerializer(plan).data, status=201)


class AdminCloudInstancePlanDetailView(APIView):
    permission_classes = [IsAuthenticated, IsAdminOnly]

    def patch(self, request, plan_id, *args, **kwargs):
        plan = CloudInstancePlan.objects.filter(id=plan_id).first()
        if plan is None:
            return Response({"detail": "Not found."}, status=404)
        serializer = CloudInstancePlanAdminSerializer(plan, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        plan = serializer.save()
        return Response(CloudInstancePlanAdminSerializer(plan).data)
