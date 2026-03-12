from __future__ import annotations

import json
from datetime import UTC, datetime

import stripe
from django.conf import settings
from django.db.models import QuerySet
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import UserRole
from apps.accounts.permissions import IsAdminOnly, IsCustomer
from apps.cloud_instances.admin_actions_service import CloudAdminActionsService
from apps.cloud_instances.constants import CloudInstanceStatus
from apps.cloud_instances.models import (
    CloudInstancePlan,
    CloudInstanceResource,
    CloudProductFamily,
    CloudStripeWebhookLog,
    CustomerCloudSubscription,
)
from apps.cloud_instances.power_service import CloudInstancePowerService
from apps.cloud_instances.serializers import (
    AdminCloudAuditLogSerializer,
    AdminCloudChangeSizeResponseSerializer,
    AdminCloudChangeSizeSerializer,
    AdminCloudConfirmReasonSerializer,
    AdminCloudDeleteResponseSerializer,
    AdminCloudDeploymentLogSerializer,
    AdminCloudExtendResponseSerializer,
    AdminCloudExtendSubscriptionSerializer,
    AdminCloudForceStopResponseSerializer,
    AdminCloudInstanceLogsPlaceholderSerializer,
    AdminCloudInstanceSummarySerializer,
    AdminCloudReasonSerializer,
    AdminCloudReinstallResponseSerializer,
    CloudInstanceAccessDetailsSerializer,
    CloudInstanceMetricsPlaceholderSerializer,
    CloudInstancePlanAdminSerializer,
    CloudInstancePlanSerializer,
    CloudInstancePowerActionSerializer,
    CloudInstanceResourceSerializer,
    CloudProductFamilyAdminSerializer,
    CloudProductFamilySerializer,
    CloudSubscriptionCheckoutSessionSerializer,
    CloudSubscriptionUpgradeApplySerializer,
    CloudSubscriptionUpgradePreviewSerializer,
    CloudSubscriptionUpgradeRequestSerializer,
    CustomerCloudSubscriptionSerializer,
)
from apps.cloud_instances.stripe_service import CloudStripeService
from apps.cloud_instances.upgrade_service import CloudUpgradeService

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


class CustomerCloudSubscriptionCancelView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Orders"],
        summary="Cancel Cloud Subscription At Period End",
        responses={200: CustomerCloudSubscriptionSerializer},
    )
    def post(self, request, subscription_id, *args, **kwargs):
        subscription = (
            CustomerCloudSubscription.objects.select_related("plan", "plan__family")
            .filter(id=subscription_id, customer=request.user)
            .first()
        )
        if subscription is None:
            return Response({"detail": "Not found."}, status=404)

        if subscription.status in {CloudInstanceStatus.EXPIRED, CloudInstanceStatus.DECOMMISSIONED}:
            return Response({"detail": "Subscription is already expired."}, status=400)

        schedule_at = subscription.expires_at or subscription.billing_period_end
        metadata = dict(subscription.metadata or {})
        metadata["cancel_requested_at"] = timezone.now().isoformat()

        subscription.cancel_at_period_end = True
        if schedule_at is not None:
            subscription.decommission_scheduled_at = schedule_at
        if subscription.expires_at is None and subscription.billing_period_end is not None:
            subscription.expires_at = subscription.billing_period_end
        subscription.metadata = metadata
        subscription.save(
            update_fields=[
                "cancel_at_period_end",
                "decommission_scheduled_at",
                "expires_at",
                "metadata",
                "updated_at",
            ]
        )
        return Response(CustomerCloudSubscriptionSerializer(subscription).data, status=200)


class CustomerCloudSubscriptionRenewView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Orders"],
        summary="Renew or Reactivate Cloud Subscription Placeholder",
        responses={200: CustomerCloudSubscriptionSerializer},
    )
    def post(self, request, subscription_id, *args, **kwargs):
        subscription = (
            CustomerCloudSubscription.objects.select_related("plan", "plan__family")
            .filter(id=subscription_id, customer=request.user)
            .first()
        )
        if subscription is None:
            return Response({"detail": "Not found."}, status=404)

        metadata = dict(subscription.metadata or {})
        now_iso = timezone.now().isoformat()
        if subscription.status in {CloudInstanceStatus.EXPIRED, CloudInstanceStatus.DECOMMISSIONED}:
            metadata["reactivation_requested"] = True
            metadata["reactivation_requested_at"] = now_iso
            subscription.metadata = metadata
            subscription.save(update_fields=["metadata", "updated_at"])
            return Response(
                {
                    "subscription_id": str(subscription.id),
                    "reactivation_requested": True,
                },
                status=202,
            )

        metadata["renew_requested_at"] = now_iso
        subscription.cancel_at_period_end = False
        subscription.decommission_scheduled_at = None
        subscription.canceled_at = None
        subscription.metadata = metadata
        subscription.save(
            update_fields=[
                "cancel_at_period_end",
                "decommission_scheduled_at",
                "canceled_at",
                "metadata",
                "updated_at",
            ]
        )
        return Response(CustomerCloudSubscriptionSerializer(subscription).data, status=200)


class CustomerCloudSubscriptionUpgradePreviewView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Orders"],
        summary="Preview Cloud Subscription Upgrade",
        request=CloudSubscriptionUpgradeRequestSerializer,
        responses={200: CloudSubscriptionUpgradePreviewSerializer},
    )
    def post(self, request, subscription_id, *args, **kwargs):
        request_serializer = CloudSubscriptionUpgradeRequestSerializer(data=request.data)
        request_serializer.is_valid(raise_exception=True)

        subscription = (
            CustomerCloudSubscription.objects.select_related("plan", "plan__family")
            .filter(id=subscription_id, customer=request.user)
            .first()
        )
        if subscription is None:
            return Response({"detail": "Not found."}, status=404)

        target_plan = (
            CloudInstancePlan.objects.select_related("family")
            .filter(id=request_serializer.validated_data["target_plan_id"])
            .first()
        )
        if target_plan is None:
            return Response({"detail": "Target plan not found."}, status=404)

        try:
            preview = CloudUpgradeService.preview_upgrade(subscription=subscription, target_plan=target_plan)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=400)

        payload = {
            "subscription_id": preview.subscription.id,
            "current_plan_id": preview.current_plan.id,
            "target_plan_id": preview.target_plan.id,
            "currency": preview.target_plan.currency or "USD",
            "proration_charge_usd": preview.proration_charge_usd,
            "effective_at": preview.effective_at,
            "upgrade_allowed": True,
        }
        serializer = CloudSubscriptionUpgradePreviewSerializer(payload)
        return Response(serializer.data, status=200)


class CustomerCloudSubscriptionUpgradeApplyView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Orders"],
        summary="Apply Cloud Subscription Upgrade",
        request=CloudSubscriptionUpgradeRequestSerializer,
        responses={200: CloudSubscriptionUpgradeApplySerializer},
    )
    def post(self, request, subscription_id, *args, **kwargs):
        request_serializer = CloudSubscriptionUpgradeRequestSerializer(data=request.data)
        request_serializer.is_valid(raise_exception=True)

        subscription = (
            CustomerCloudSubscription.objects.select_related("plan", "plan__family")
            .filter(id=subscription_id, customer=request.user)
            .first()
        )
        if subscription is None:
            return Response({"detail": "Not found."}, status=404)

        target_plan = (
            CloudInstancePlan.objects.select_related("family")
            .filter(id=request_serializer.validated_data["target_plan_id"])
            .first()
        )
        if target_plan is None:
            return Response({"detail": "Target plan not found."}, status=404)

        try:
            change = CloudUpgradeService.apply_upgrade(subscription=subscription, target_plan=target_plan)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=400)

        payload = {
            "change_id": change.id,
            "subscription_id": change.subscription_id,
            "previous_plan_id": change.previous_plan_id,
            "new_plan_id": change.new_plan_id,
            "currency": change.currency,
            "proration_charge_usd": change.proration_charge_usd,
            "effective_at": change.effective_at,
        }
        serializer = CloudSubscriptionUpgradeApplySerializer(payload)
        return Response(serializer.data, status=200)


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


class CustomerCloudInstanceAccessDetailView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Orders"],
        summary="Get Current User Cloud Instance Access Details",
        responses={200: CloudInstanceAccessDetailsSerializer},
    )
    def get(self, request, resource_id, *args, **kwargs):
        resource = (
            CloudInstanceResource.objects.select_related("subscription")
            .filter(id=resource_id, subscription__customer=request.user)
            .first()
        )
        if resource is None:
            return Response({"detail": "Not found."}, status=404)

        payload = {
            "resource_id": resource.id,
            "subscription_id": resource.subscription_id,
            "instance_name": resource.instance_name,
            "access_mode": resource.access_mode,
            "jump_host_details": resource.jump_host_details,
            "inuvika_username": resource.inuvika_username,
            "private_ip": resource.private_ip,
            "power_state": resource.power_state,
            "provisioned_at": resource.provisioned_at,
            "has_credentials": bool(resource.credential_reference),
        }
        serializer = CloudInstanceAccessDetailsSerializer(payload)
        return Response(serializer.data)


class CustomerCloudInstanceMetricsView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Orders"],
        summary="Get Current User Cloud Instance Metrics Placeholder",
        responses={200: CloudInstanceMetricsPlaceholderSerializer},
    )
    def get(self, request, resource_id, *args, **kwargs):
        resource_exists = CloudInstanceResource.objects.filter(
            id=resource_id,
            subscription__customer=request.user,
        ).exists()
        if not resource_exists:
            return Response({"detail": "Not found."}, status=404)

        payload = {
            "resource_id": resource_id,
            "source": "placeholder",
            "collected_at": None,
            "cpu_usage_percent": None,
            "memory_usage_percent": None,
            "storage_usage_percent": None,
            "network_rx_kbps": None,
            "network_tx_kbps": None,
        }
        serializer = CloudInstanceMetricsPlaceholderSerializer(payload)
        return Response(serializer.data)


class CloudInstancePowerActionBaseView(APIView):
    permission_classes = [IsAuthenticated]
    action = ""

    def post(self, request, resource_id, *args, **kwargs):
        role = getattr(request.user, "role", "")
        queryset = CloudInstanceResource.objects.select_related("subscription", "subscription__customer")
        if role == UserRole.ADMIN:
            resource = queryset.filter(id=resource_id).first()
        elif role == UserRole.CUSTOMER:
            resource = queryset.filter(id=resource_id, subscription__customer=request.user).first()
        else:
            return Response({"detail": "Forbidden."}, status=403)

        if resource is None:
            return Response({"detail": "Not found."}, status=404)

        try:
            payload = CloudInstancePowerService().execute(resource=resource, action=self.action, actor=request.user)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=400)
        except RuntimeError as exc:
            return Response({"detail": str(exc)}, status=502)

        serializer = CloudInstancePowerActionSerializer(payload)
        return Response(serializer.data, status=200)


class CloudInstancePowerStartView(CloudInstancePowerActionBaseView):
    action = "start"

    @extend_schema(
        tags=["Orders"],
        summary="Start Cloud Instance",
        responses={200: CloudInstancePowerActionSerializer},
    )
    def post(self, request, resource_id, *args, **kwargs):
        return super().post(request, resource_id, *args, **kwargs)


class CloudInstancePowerStopView(CloudInstancePowerActionBaseView):
    action = "stop"

    @extend_schema(
        tags=["Orders"],
        summary="Stop Cloud Instance",
        responses={200: CloudInstancePowerActionSerializer},
    )
    def post(self, request, resource_id, *args, **kwargs):
        return super().post(request, resource_id, *args, **kwargs)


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


class AdminCloudInstanceListView(APIView):
    permission_classes = [IsAuthenticated, IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="List Cloud Instances (Admin)",
        responses={200: AdminCloudInstanceSummarySerializer(many=True)},
    )
    def get(self, request, *args, **kwargs):
        payload = CloudAdminActionsService.list_instances()
        serializer = AdminCloudInstanceSummarySerializer(payload, many=True)
        return Response(serializer.data)


class AdminCloudInstanceForceStopView(APIView):
    permission_classes = [IsAuthenticated, IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="Force Stop Cloud Instance (Admin)",
        request=AdminCloudReasonSerializer,
        responses={200: AdminCloudForceStopResponseSerializer},
    )
    def post(self, request, resource_id, *args, **kwargs):
        resource = CloudInstanceResource.objects.filter(id=resource_id).first()
        if resource is None:
            return Response({"detail": "Not found."}, status=404)
        request_serializer = AdminCloudReasonSerializer(data=request.data)
        request_serializer.is_valid(raise_exception=True)
        payload = CloudAdminActionsService.force_stop(
            resource=resource,
            actor=request.user,
            reason=request_serializer.validated_data["reason"],
        )
        serializer = AdminCloudForceStopResponseSerializer(payload)
        return Response(serializer.data, status=200)


class AdminCloudSubscriptionExtendView(APIView):
    permission_classes = [IsAuthenticated, IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="Extend Cloud Subscription (Admin)",
        request=AdminCloudExtendSubscriptionSerializer,
        responses={200: AdminCloudExtendResponseSerializer},
    )
    def post(self, request, subscription_id, *args, **kwargs):
        subscription = CustomerCloudSubscription.objects.filter(id=subscription_id).first()
        if subscription is None:
            return Response({"detail": "Not found."}, status=404)
        request_serializer = AdminCloudExtendSubscriptionSerializer(data=request.data)
        request_serializer.is_valid(raise_exception=True)
        try:
            payload = CloudAdminActionsService.extend_subscription(
                subscription=subscription,
                actor=request.user,
                extend_days=request_serializer.validated_data["extend_days"],
                reason=request_serializer.validated_data["reason"],
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=400)
        serializer = AdminCloudExtendResponseSerializer(payload)
        return Response(serializer.data, status=200)


class AdminCloudSubscriptionChangeSizeView(APIView):
    permission_classes = [IsAuthenticated, IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="Change Cloud Subscription Size (Admin)",
        request=AdminCloudChangeSizeSerializer,
        responses={200: AdminCloudChangeSizeResponseSerializer},
    )
    def post(self, request, subscription_id, *args, **kwargs):
        subscription = (
            CustomerCloudSubscription.objects.select_related("plan", "plan__family")
            .filter(id=subscription_id)
            .first()
        )
        if subscription is None:
            return Response({"detail": "Not found."}, status=404)

        request_serializer = AdminCloudChangeSizeSerializer(data=request.data)
        request_serializer.is_valid(raise_exception=True)
        target_plan = (
            CloudInstancePlan.objects.select_related("family")
            .filter(id=request_serializer.validated_data["target_plan_id"])
            .first()
        )
        if target_plan is None:
            return Response({"detail": "Target plan not found."}, status=404)

        try:
            change = CloudAdminActionsService.change_size(
                subscription=subscription,
                target_plan=target_plan,
                actor=request.user,
                reason=request_serializer.validated_data["reason"],
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=400)

        serializer = AdminCloudChangeSizeResponseSerializer(
            {
                "change_id": change.id,
                "subscription_id": change.subscription_id,
                "previous_plan_id": change.previous_plan_id,
                "new_plan_id": change.new_plan_id,
                "proration_charge_usd": change.proration_charge_usd,
                "effective_at": change.effective_at,
            }
        )
        return Response(serializer.data, status=200)


class AdminCloudInstanceReinstallView(APIView):
    permission_classes = [IsAuthenticated, IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="Request Cloud Instance Reinstall (Admin)",
        request=AdminCloudConfirmReasonSerializer,
        responses={202: AdminCloudReinstallResponseSerializer},
    )
    def post(self, request, resource_id, *args, **kwargs):
        resource = CloudInstanceResource.objects.select_related("subscription").filter(id=resource_id).first()
        if resource is None:
            return Response({"detail": "Not found."}, status=404)

        request_serializer = AdminCloudConfirmReasonSerializer(data=request.data)
        request_serializer.is_valid(raise_exception=True)
        if not request_serializer.validated_data["confirm"]:
            return Response(
                {"detail": "Confirmation is required for reinstall.", "confirmation_required": True},
                status=400,
            )

        deployment = CloudAdminActionsService.request_reinstall(
            resource=resource,
            actor=request.user,
            reason=request_serializer.validated_data["reason"],
        )
        serializer = AdminCloudReinstallResponseSerializer(
            {
                "accepted": True,
                "deployment_id": deployment.id,
                "subscription_id": deployment.subscription_id,
                "resource_id": resource.id,
            }
        )
        return Response(serializer.data, status=202)


class AdminCloudInstanceDeleteView(APIView):
    permission_classes = [IsAuthenticated, IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="Delete Cloud Instance (Admin)",
        request=AdminCloudConfirmReasonSerializer,
        responses={202: AdminCloudDeleteResponseSerializer},
    )
    def post(self, request, resource_id, *args, **kwargs):
        resource = CloudInstanceResource.objects.select_related("subscription").filter(id=resource_id).first()
        if resource is None:
            return Response({"detail": "Not found."}, status=404)

        request_serializer = AdminCloudConfirmReasonSerializer(data=request.data)
        request_serializer.is_valid(raise_exception=True)
        if not request_serializer.validated_data["confirm"]:
            return Response(
                {"detail": "Confirmation is required for delete.", "confirmation_required": True},
                status=400,
            )

        payload = CloudAdminActionsService.delete_instance(
            resource=resource,
            actor=request.user,
            reason=request_serializer.validated_data["reason"],
        )
        serializer = AdminCloudDeleteResponseSerializer({"accepted": True, **payload})
        return Response(serializer.data, status=202)


class AdminCloudSubscriptionDeploymentLogsView(APIView):
    permission_classes = [IsAuthenticated, IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="Inspect Cloud Subscription Deployment Logs (Admin)",
        responses={200: AdminCloudDeploymentLogSerializer(many=True)},
    )
    def get(self, request, subscription_id, *args, **kwargs):
        subscription = CustomerCloudSubscription.objects.filter(id=subscription_id).first()
        if subscription is None:
            return Response({"detail": "Not found."}, status=404)
        payload = CloudAdminActionsService.list_deployments(subscription=subscription)
        serializer = AdminCloudDeploymentLogSerializer(payload, many=True)
        return Response(serializer.data)


class AdminCloudSubscriptionAuditLogsView(APIView):
    permission_classes = [IsAuthenticated, IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="Inspect Cloud Subscription Audit Logs (Admin)",
        responses={200: AdminCloudAuditLogSerializer(many=True)},
    )
    def get(self, request, subscription_id, *args, **kwargs):
        subscription = CustomerCloudSubscription.objects.filter(id=subscription_id).first()
        if subscription is None:
            return Response({"detail": "Not found."}, status=404)
        payload = CloudAdminActionsService.list_audit_entries(subscription=subscription)
        serializer = AdminCloudAuditLogSerializer(payload, many=True)
        return Response(serializer.data)


class AdminCloudInstanceLogsView(APIView):
    permission_classes = [IsAuthenticated, IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="Inspect Cloud Instance Logs Placeholder (Admin)",
        responses={200: AdminCloudInstanceLogsPlaceholderSerializer},
    )
    def get(self, request, resource_id, *args, **kwargs):
        resource = CloudInstanceResource.objects.filter(id=resource_id).first()
        if resource is None:
            return Response({"detail": "Not found."}, status=404)
        payload = CloudAdminActionsService.instance_logs_placeholder(resource=resource)
        serializer = AdminCloudInstanceLogsPlaceholderSerializer(payload)
        return Response(serializer.data)


class CloudSubscriptionCheckoutSessionView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Billing"],
        summary="Create Cloud Subscription Checkout Session",
        request=CloudSubscriptionCheckoutSessionSerializer,
    )
    def post(self, request, *args, **kwargs):
        serializer = CloudSubscriptionCheckoutSessionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        plan = (
            CloudInstancePlan.objects.select_related("family")
            .filter(id=serializer.validated_data["plan_id"], is_active=True, family__is_active=True)
            .first()
        )
        if plan is None:
            return Response({"detail": "Plan not found or inactive."}, status=404)

        subscription = CustomerCloudSubscription.objects.create(
            customer=request.user,
            plan=plan,
            status=CloudInstanceStatus.PAYMENT_PENDING.value,
        )

        checkout_url, session_id = CloudStripeService.create_subscription_checkout_session(
            subscription=subscription,
            success_url=serializer.validated_data["success_url"],
            cancel_url=serializer.validated_data["cancel_url"],
        )
        subscription.stripe_checkout_session_id = session_id
        subscription.save(update_fields=["stripe_checkout_session_id", "updated_at"])

        return Response(
            {
                "subscription_id": str(subscription.id),
                "checkout_url": checkout_url,
                "stripe_session_id": session_id,
            },
            status=201,
        )


class CloudStripeWebhookView(APIView):
    authentication_classes = []
    permission_classes = []

    @extend_schema(
        tags=["Billing"],
        summary="Cloud Instance Stripe Webhook",
    )
    def post(self, request, *args, **kwargs):
        payload_bytes = request.body
        if not payload_bytes:
            return Response({"received": True}, status=200)

        event = self._parse_event(payload_bytes=payload_bytes, request=request)
        if event is None:
            return Response({"received": True}, status=200)

        event_id = str(event.get("id", "")).strip()
        event_type = str(event.get("type", "")).strip()
        if not event_id:
            return Response({"received": True}, status=200)

        if CloudStripeWebhookLog.objects.filter(stripe_event_id=event_id).exists():
            return Response({"received": True, "duplicate": True}, status=200)

        CloudStripeWebhookLog.objects.create(
            stripe_event_id=event_id,
            event_type=event_type,
            payload=event,
        )

        if event_type == "checkout.session.completed":
            self._handle_checkout_completed(event)
        elif event_type == "invoice.paid":
            self._handle_invoice_paid(event)
        elif event_type == "invoice.payment_failed":
            self._handle_invoice_payment_failed(event)
        elif event_type == "customer.subscription.updated":
            self._handle_subscription_updated(event)
        elif event_type in {"customer.subscription.deleted", "customer.subscription.canceled"}:
            self._handle_subscription_deleted(event)

        return Response({"received": True}, status=200)

    @staticmethod
    def _parse_event(*, payload_bytes: bytes, request):
        if settings.STRIPE_MOCK_MODE:
            try:
                return json.loads(payload_bytes.decode("utf-8"))
            except json.JSONDecodeError:
                return None

        signature = request.headers.get("Stripe-Signature")
        if not signature:
            return None

        try:
            return stripe.Webhook.construct_event(
                payload_bytes,
                signature,
                settings.STRIPE_WEBHOOK_SECRET,
                tolerance=300,
            )
        except Exception:
            return None

    @staticmethod
    def _data_object(event: dict) -> dict:
        data = event.get("data", {})
        if not isinstance(data, dict):
            return {}
        obj = data.get("object", {})
        return obj if isinstance(obj, dict) else {}

    @staticmethod
    def _metadata(data_object: dict) -> dict:
        metadata = data_object.get("metadata")
        return metadata if isinstance(metadata, dict) else {}

    @staticmethod
    def _parse_timestamp(value: object):
        if isinstance(value, int):
            return datetime.fromtimestamp(value, tz=UTC)
        return None

    @staticmethod
    def _invoice_period(data_object: dict) -> tuple[datetime | None, datetime | None]:
        period_start = CloudStripeWebhookView._parse_timestamp(data_object.get("period_start"))
        period_end = CloudStripeWebhookView._parse_timestamp(data_object.get("period_end"))
        if period_start is not None or period_end is not None:
            return period_start, period_end

        lines = data_object.get("lines")
        if not isinstance(lines, dict):
            return None, None
        line_items = lines.get("data")
        if not isinstance(line_items, list) or not line_items:
            return None, None
        first_item = line_items[0]
        if not isinstance(first_item, dict):
            return None, None
        period = first_item.get("period")
        if not isinstance(period, dict):
            return None, None
        return (
            CloudStripeWebhookView._parse_timestamp(period.get("start")),
            CloudStripeWebhookView._parse_timestamp(period.get("end")),
        )

    @staticmethod
    def _subscription_from_metadata(metadata: dict) -> CustomerCloudSubscription | None:
        internal_id = metadata.get("internal_subscription_id")
        if not isinstance(internal_id, str) or not internal_id.strip():
            return None
        return CustomerCloudSubscription.objects.filter(id=internal_id).first()

    @staticmethod
    def _subscription_by_stripe_id(stripe_subscription_id: object) -> CustomerCloudSubscription | None:
        if not isinstance(stripe_subscription_id, str) or not stripe_subscription_id.strip():
            return None
        return CustomerCloudSubscription.objects.filter(stripe_subscription_id=stripe_subscription_id).first()

    @staticmethod
    def _handle_checkout_completed(event: dict) -> None:
        data_object = CloudStripeWebhookView._data_object(event)
        metadata = CloudStripeWebhookView._metadata(data_object)
        if metadata.get("payment_scope") != "cloud_instance":
            return

        subscription = CloudStripeWebhookView._subscription_from_metadata(metadata)
        if subscription is None:
            session_id = data_object.get("id")
            if isinstance(session_id, str) and session_id:
                subscription = CustomerCloudSubscription.objects.filter(stripe_checkout_session_id=session_id).first()
        if subscription is None:
            return

        stripe_customer_id = data_object.get("customer")
        stripe_subscription_id = data_object.get("subscription")
        stripe_checkout_session_id = data_object.get("id")
        if isinstance(stripe_customer_id, str):
            subscription.stripe_customer_id = stripe_customer_id
        if isinstance(stripe_subscription_id, str):
            subscription.stripe_subscription_id = stripe_subscription_id
        if isinstance(stripe_checkout_session_id, str):
            subscription.stripe_checkout_session_id = stripe_checkout_session_id
        subscription.save(
            update_fields=[
                "stripe_customer_id",
                "stripe_subscription_id",
                "stripe_checkout_session_id",
                "updated_at",
            ]
        )

    @staticmethod
    def _handle_invoice_paid(event: dict) -> None:
        data_object = CloudStripeWebhookView._data_object(event)
        subscription = CloudStripeWebhookView._subscription_by_stripe_id(data_object.get("subscription"))
        if subscription is None:
            return
        customer_id = data_object.get("customer")
        if isinstance(customer_id, str):
            subscription.stripe_customer_id = customer_id
        billing_start, billing_end = CloudStripeWebhookView._invoice_period(data_object)
        if billing_start is not None:
            subscription.billing_period_start = billing_start
        if billing_end is not None:
            subscription.billing_period_end = billing_end
            subscription.expires_at = billing_end
            if subscription.cancel_at_period_end:
                subscription.decommission_scheduled_at = billing_end
            else:
                subscription.decommission_scheduled_at = None
        subscription.status = CloudInstanceStatus.PAYMENT_CONFIRMED.value
        subscription.save(
            update_fields=[
                "stripe_customer_id",
                "status",
                "billing_period_start",
                "billing_period_end",
                "expires_at",
                "decommission_scheduled_at",
                "updated_at",
            ]
        )

    @staticmethod
    def _handle_invoice_payment_failed(event: dict) -> None:
        data_object = CloudStripeWebhookView._data_object(event)
        subscription = CloudStripeWebhookView._subscription_by_stripe_id(data_object.get("subscription"))
        if subscription is None:
            return
        customer_id = data_object.get("customer")
        if isinstance(customer_id, str):
            subscription.stripe_customer_id = customer_id
        subscription.status = CloudInstanceStatus.ERROR.value
        subscription.save(update_fields=["stripe_customer_id", "status", "updated_at"])

    @staticmethod
    def _handle_subscription_updated(event: dict) -> None:
        data_object = CloudStripeWebhookView._data_object(event)
        stripe_subscription_id = data_object.get("id")
        subscription = CloudStripeWebhookView._subscription_by_stripe_id(stripe_subscription_id)
        if subscription is None:
            return
        customer_id = data_object.get("customer")
        if isinstance(customer_id, str):
            subscription.stripe_customer_id = customer_id
        subscription.cancel_at_period_end = bool(data_object.get("cancel_at_period_end", False))
        billing_start = CloudStripeWebhookView._parse_timestamp(data_object.get("current_period_start"))
        billing_end = CloudStripeWebhookView._parse_timestamp(data_object.get("current_period_end"))
        if billing_start is not None:
            subscription.billing_period_start = billing_start
        if billing_end is not None:
            subscription.billing_period_end = billing_end
            subscription.expires_at = billing_end
        canceled_at = CloudStripeWebhookView._parse_timestamp(data_object.get("canceled_at"))
        if subscription.cancel_at_period_end:
            if billing_end is not None:
                subscription.decommission_scheduled_at = billing_end
            if canceled_at is not None:
                subscription.canceled_at = canceled_at
        else:
            subscription.decommission_scheduled_at = None
            subscription.canceled_at = None
        subscription.save(
            update_fields=[
                "stripe_customer_id",
                "cancel_at_period_end",
                "billing_period_start",
                "billing_period_end",
                "expires_at",
                "decommission_scheduled_at",
                "canceled_at",
                "updated_at",
            ]
        )

    @staticmethod
    def _handle_subscription_deleted(event: dict) -> None:
        data_object = CloudStripeWebhookView._data_object(event)
        stripe_subscription_id = data_object.get("id")
        subscription = CloudStripeWebhookView._subscription_by_stripe_id(stripe_subscription_id)
        if subscription is None:
            return
        customer_id = data_object.get("customer")
        if isinstance(customer_id, str):
            subscription.stripe_customer_id = customer_id
        canceled_at = CloudStripeWebhookView._parse_timestamp(data_object.get("canceled_at")) or datetime.now(tz=UTC)
        subscription.status = CloudInstanceStatus.EXPIRED.value
        subscription.cancel_at_period_end = False
        subscription.canceled_at = canceled_at
        subscription.expires_at = canceled_at
        subscription.decommission_scheduled_at = canceled_at
        subscription.save(
            update_fields=[
                "stripe_customer_id",
                "status",
                "cancel_at_period_end",
                "canceled_at",
                "expires_at",
                "decommission_scheduled_at",
                "updated_at",
            ]
        )
