from __future__ import annotations

from copy import deepcopy
from decimal import Decimal
from pathlib import Path
from typing import Any

from django.db import IntegrityError
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import (
    OpenApiParameter,
    OpenApiResponse,
    extend_schema,
    inline_serializer,
)
from rest_framework import serializers, status
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsAdminOnly
from apps.products.models import Product, ProductRevision, QAChecklistTemplate
from apps.products.serializers import (
    AdminProductCreateSerializer,
    AdminProductImageGenerateSerializer,
    AdminProductImageUploadSerializer,
    AdminProductRollbackSerializer,
    AdminProductUnlUploadSerializer,
    AdminProductUpdateSerializer,
    ProductRevisionSerializer,
    ProductSerializer,
    QAChecklistTemplateCreateSerializer,
    QAChecklistTemplateSerializer,
    QAChecklistTemplateUpdateSerializer,
    ScheduleSlotsQuerySerializer,
)
from apps.products.services import (
    ProductScheduleService,
    build_product_image_prompt,
    save_product_thumbnail_from_bytes,
)
from apps.products.services import (
    generate_product_image_from_provider as generate_image_from_provider_service,
)


class ProductPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "per_page"
    max_page_size = 100


class ProductListView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(
        tags=["Products"],
        summary="List Products",
        description="List active products with optional product_type filter.",
        parameters=[
            OpenApiParameter(
                name="product_type", required=False, type=str, location=OpenApiParameter.QUERY
            ),
            OpenApiParameter(
                name="page", required=False, type=int, location=OpenApiParameter.QUERY
            ),
            OpenApiParameter(
                name="per_page", required=False, type=int, location=OpenApiParameter.QUERY
            ),
        ],
        responses={200: ProductSerializer(many=True)},
    )
    def get(self, request, *args, **kwargs):
        queryset = Product.objects.filter(is_active=True)

        product_type = request.query_params.get("product_type")
        if product_type:
            queryset = queryset.filter(product_type=product_type)

        paginator = ProductPagination()
        page = paginator.paginate_queryset(queryset, request, view=self)
        serializer = ProductSerializer(page, many=True, context={"request": request})
        return paginator.get_paginated_response(serializer.data)


EDITABLE_PRODUCT_FIELDS = (
    "name",
    "description",
    "product_type",
    "lab_name",
    "per_day_cost_usd",
    "default_duration_days",
    "max_duration_days",
    "is_active",
    "marketplace_status",
    "is_featured",
    "display_category",
    "display_label",
    "skill_level",
    "about",
    "technical_specs",
    "learning_outcomes",
    "thumbnail_url",
    "thumbnail_focus_x",
    "thumbnail_focus_y",
    "awx_provision_template_id",
    "awx_destroy_template_id",
    "resource_metadata",
)


def _snapshot_value(value):
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, dict | list):
        return deepcopy(value)
    return value


def product_editable_snapshot(product: Product) -> dict:
    return {field: _snapshot_value(getattr(product, field)) for field in EDITABLE_PRODUCT_FIELDS}


def apply_product_snapshot(*, product: Product, snapshot: dict):
    for field in EDITABLE_PRODUCT_FIELDS:
        if field in snapshot:
            setattr(product, field, snapshot[field])


def _normalize_marketplace_status(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    normalized = value.strip().upper()
    if normalized in {Product.MarketplaceStatus.LIVE, Product.MarketplaceStatus.OFFLINE}:
        return normalized
    return None


def _to_decimal(value: object) -> Decimal | None:
    if value is None:
        return None
    try:
        parsed = Decimal(str(value))
    except Exception:
        return None
    if parsed <= Decimal("0"):
        return None
    return parsed.quantize(Decimal("0.01"))


def _to_int(value: object) -> int | None:
    try:
        parsed = int(value)
    except Exception:
        return None
    if parsed <= 0:
        return None
    return parsed


def _package_price_from_snapshot(snapshot: dict[str, Any]) -> Decimal | None:
    metadata = snapshot.get("resource_metadata")
    if isinstance(metadata, dict):
        metadata_price = _to_decimal(metadata.get("package_price_usd"))
        if metadata_price is not None:
            return metadata_price

    per_day_cost = _to_decimal(snapshot.get("per_day_cost_usd"))
    duration_days = _to_int(snapshot.get("default_duration_days"))
    if per_day_cost is None or duration_days is None:
        return None
    return (per_day_cost * Decimal(duration_days)).quantize(Decimal("0.01"))


def _timeline_change(
    before_snapshot: dict[str, Any], after_snapshot: dict[str, Any], *, field: str, label: str
) -> dict | None:
    if field == "package_price_usd":
        before_value = _package_price_from_snapshot(before_snapshot)
        after_value = _package_price_from_snapshot(after_snapshot)
        if before_value == after_value:
            return None
        return {
            "field": field,
            "label": label,
            "from_value": f"${before_value}" if before_value is not None else "Not set",
            "to_value": f"${after_value}" if after_value is not None else "Not set",
        }

    if field == "default_duration_days":
        before_value = _to_int(before_snapshot.get(field))
        after_value = _to_int(after_snapshot.get(field))
        if before_value == after_value:
            return None
        return {
            "field": field,
            "label": label,
            "from_value": f"{before_value} day(s)" if before_value is not None else "Not set",
            "to_value": f"{after_value} day(s)" if after_value is not None else "Not set",
        }

    if field == "marketplace_status":
        before_value = _normalize_marketplace_status(before_snapshot.get(field))
        after_value = _normalize_marketplace_status(after_snapshot.get(field))
        if before_value == after_value:
            return None
        return {
            "field": field,
            "label": label,
            "from_value": before_value or "Not set",
            "to_value": after_value or "Not set",
        }

    if field == "is_featured":
        before_raw = before_snapshot.get(field)
        after_raw = after_snapshot.get(field)
        before_value = bool(before_raw) if before_raw is not None else False
        after_value = bool(after_raw) if after_raw is not None else False
        if before_value == after_value:
            return None
        return {
            "field": field,
            "label": label,
            "from_value": "Featured" if before_value else "Not featured",
            "to_value": "Featured" if after_value else "Not featured",
        }

    before_raw = before_snapshot.get(field)
    after_raw = after_snapshot.get(field)
    before_value = str(before_raw).strip() if before_raw is not None else ""
    after_value = str(after_raw).strip() if after_raw is not None else ""
    before_value = before_value or None
    after_value = after_value or None
    if before_value == after_value:
        return None
    return {
        "field": field,
        "label": label,
        "from_value": before_value or "Not set",
        "to_value": after_value or "Not set",
    }


def _timeline_changes(
    before_snapshot: dict[str, Any], after_snapshot: dict[str, Any]
) -> list[dict]:
    tracked_fields = (
        ("marketplace_status", "Visibility"),
        ("package_price_usd", "Total Price"),
        ("default_duration_days", "Default Duration"),
        ("is_featured", "Featured"),
        ("display_label", "Product Label"),
        ("display_category", "Category"),
        ("skill_level", "Skill Level"),
    )
    changes: list[dict] = []
    for field, label in tracked_fields:
        change = _timeline_change(before_snapshot, after_snapshot, field=field, label=label)
        if change is not None:
            changes.append(change)
    return changes


def build_product_marketplace_timeline(*, product: Product) -> list[dict]:
    revisions = list(
        ProductRevision.objects.filter(product_id=product.id)
        .select_related("actor")
        .order_by("created_at", "id")
    )

    initial_status = (
        _normalize_marketplace_status(revisions[0].snapshot.get("marketplace_status"))
        if revisions
        else None
    )
    if initial_status is None:
        initial_status = (
            _normalize_marketplace_status(product.marketplace_status)
            or Product.MarketplaceStatus.LIVE
        )

    timeline: list[dict] = [
        {
            "id": f"created-{product.id}",
            "occurred_at": product.created_at,
            "from_status": None,
            "to_status": initial_status,
            "trigger": "CREATED",
            "note": "Initial marketplace status",
            "actor_email": "",
            "changes": [],
        }
    ]

    current_snapshot = product_editable_snapshot(product)

    for index, revision in enumerate(revisions):
        before_snapshot = revision.snapshot if isinstance(revision.snapshot, dict) else {}
        after_snapshot = (
            revisions[index + 1].snapshot
            if index + 1 < len(revisions) and isinstance(revisions[index + 1].snapshot, dict)
            else current_snapshot
        )

        before_status = _normalize_marketplace_status(before_snapshot.get("marketplace_status"))
        after_status = _normalize_marketplace_status(after_snapshot.get("marketplace_status"))
        if before_status is None:
            before_status = _normalize_marketplace_status(product.marketplace_status)
        if after_status is None:
            after_status = _normalize_marketplace_status(product.marketplace_status)

        changes = _timeline_changes(before_snapshot, after_snapshot)
        if not changes and before_status == after_status:
            continue

        timeline.append(
            {
                "id": str(revision.id),
                "occurred_at": revision.created_at,
                "from_status": before_status,
                "to_status": after_status,
                "trigger": revision.action,
                "note": revision.note,
                "actor_email": getattr(revision.actor, "email", "") if revision.actor else "",
                "changes": changes,
            }
        )

    return timeline


def build_admin_product_response(*, product: Product, request) -> dict:
    payload = ProductSerializer(product, context={"request": request}).data
    if product.has_unpublished_changes and isinstance(product.draft_data, dict):
        for field in EDITABLE_PRODUCT_FIELDS:
            if field in product.draft_data:
                payload[field] = product.draft_data[field]
    payload["marketplace_timeline"] = build_product_marketplace_timeline(product=product)
    return payload


class ProductDetailView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(
        tags=["Products"],
        summary="Get Product Detail",
        description="Fetch one active product by id.",
        responses={
            200: ProductSerializer,
            404: OpenApiResponse(description="Product not found"),
        },
    )
    def get(self, request, product_id, *args, **kwargs):
        product = get_object_or_404(Product, id=product_id, is_active=True)
        serializer = ProductSerializer(product, context={"request": request})
        return Response(serializer.data, status=status.HTTP_200_OK)


class ProductScheduleSlotsView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(
        tags=["Products"],
        summary="Get Product Schedule Slots",
        description="Get available slots for a product within booking window constraints.",
        parameters=[
            OpenApiParameter(
                name="start_date", required=True, type=str, location=OpenApiParameter.QUERY
            ),
            OpenApiParameter(
                name="duration_days", required=True, type=int, location=OpenApiParameter.QUERY
            ),
            OpenApiParameter(
                name="timezone", required=False, type=str, location=OpenApiParameter.QUERY
            ),
        ],
        responses={
            200: inline_serializer(
                name="ProductScheduleSlotsResponse",
                fields={
                    "product_id": serializers.UUIDField(),
                    "start_date": serializers.DateField(),
                    "duration_days": serializers.IntegerField(),
                    "timezone": serializers.CharField(),
                    "slots": serializers.ListField(child=serializers.CharField()),
                },
            ),
            400: OpenApiResponse(description="Invalid slot request"),
        },
    )
    def get(self, request, product_id, *args, **kwargs):
        product = get_object_or_404(Product, id=product_id, is_active=True)
        if product.marketplace_status == Product.MarketplaceStatus.OFFLINE:
            return Response(
                {
                    "code": "product_offline",
                    "detail": "This lab is currently offline and cannot be scheduled.",
                },
                status=status.HTTP_409_CONFLICT,
            )

        query_serializer = ScheduleSlotsQuerySerializer(data=request.query_params)
        query_serializer.is_valid(raise_exception=True)

        service = ProductScheduleService(product)
        try:
            slots = service.get_available_slots(
                start_date=query_serializer.validated_data["start_date"],
                duration_days=query_serializer.validated_data["duration_days"],
                timezone_name=query_serializer.validated_data["timezone"],
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(
            {
                "product_id": str(product.id),
                "start_date": query_serializer.validated_data["start_date"].isoformat(),
                "duration_days": query_serializer.validated_data["duration_days"],
                "timezone": query_serializer.validated_data["timezone"],
                "slots": slots,
            },
            status=status.HTTP_200_OK,
        )


class AdminProductListView(APIView):
    permission_classes = [IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="List Products (Admin)",
        description="List all products for admin configuration screens.",
        parameters=[
            OpenApiParameter(
                name="page", required=False, type=int, location=OpenApiParameter.QUERY
            ),
            OpenApiParameter(
                name="per_page", required=False, type=int, location=OpenApiParameter.QUERY
            ),
        ],
        responses={200: ProductSerializer(many=True)},
    )
    def get(self, request, *args, **kwargs):
        queryset = Product.objects.all().order_by("name")
        paginator = ProductPagination()
        page = paginator.paginate_queryset(queryset, request, view=self)
        serializer = ProductSerializer(page, many=True, context={"request": request})
        return paginator.get_paginated_response(serializer.data)


class AdminProductCreateView(APIView):
    permission_classes = [IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="Create Product (Admin)",
        description="Create a new lab product for the marketplace.",
        request=AdminProductCreateSerializer,
        responses={201: ProductSerializer, 400: OpenApiResponse(description="Validation error")},
    )
    def post(self, request, *args, **kwargs):
        import re

        from django.conf import settings

        serializer = AdminProductCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        name_slug = re.sub(r"[^A-Za-z0-9_-]", "_", data["name"])
        lab_name = name_slug.replace(" ", "_")

        existing = Product.objects.filter(lab_name=lab_name).first()
        if existing:
            return Response(
                {"detail": f"lab_name '{lab_name}' is already used by product '{existing.name}'"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        product = Product.objects.create(
            name=data["name"],
            product_type=data["product_type"],
            lab_name=lab_name,
            per_day_cost_usd=data["per_day_cost_usd"],
            default_duration_days=data.get("default_duration_days", 1),
            max_duration_days=data.get("default_duration_days", 14),
            marketplace_status=Product.MarketplaceStatus.OFFLINE,
            is_active=True,
            skill_level=data.get("skill_level", ""),
            awx_provision_template_id=getattr(settings, "AWX_DEFAULT_PROVISION_TEMPLATE_ID", 1),
            awx_destroy_template_id=getattr(settings, "AWX_DEFAULT_DESTROY_TEMPLATE_ID", 2),
        )

        response_serializer = ProductSerializer(product, context={"request": request})
        return Response(response_serializer.data, status=status.HTTP_201_CREATED)


def generate_product_image_from_provider(*, prompt: str) -> tuple[bytes, str]:
    return generate_image_from_provider_service(prompt=prompt)


class AdminProductDetailView(APIView):
    permission_classes = [IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="Get Product (Admin)",
        description="Fetch one product for admin configuration.",
        responses={200: ProductSerializer, 404: OpenApiResponse(description="Product not found")},
    )
    def get(self, request, product_id, *args, **kwargs):
        product = get_object_or_404(Product, id=product_id)
        return Response(
            build_admin_product_response(product=product, request=request),
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        tags=["Admin"],
        summary="Update Product (Admin)",
        description="Partially update product marketplace and pricing fields.",
        request=AdminProductUpdateSerializer,
        responses={200: ProductSerializer, 400: OpenApiResponse(description="Validation error")},
    )
    def patch(self, request, product_id, *args, **kwargs):
        product = get_object_or_404(Product, id=product_id)
        mode = (request.query_params.get("mode") or "publish").strip().lower()
        if mode not in {"publish", "draft"}:
            return Response(
                {"detail": "mode must be one of: draft, publish"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = AdminProductUpdateSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        validated = serializer.validated_data

        if mode == "draft":
            base_draft = (
                deepcopy(product.draft_data)
                if product.has_unpublished_changes and isinstance(product.draft_data, dict)
                else product_editable_snapshot(product)
            )
            for field, value in validated.items():
                base_draft[field] = _snapshot_value(value)
            product.draft_data = base_draft
            product.has_unpublished_changes = True
            product.draft_updated_at = timezone.now()
            product.save(
                update_fields=[
                    "draft_data",
                    "has_unpublished_changes",
                    "draft_updated_at",
                    "updated_at",
                ]
            )
            return Response(
                build_admin_product_response(product=product, request=request),
                status=status.HTTP_200_OK,
            )

        if validated:
            before_snapshot = product_editable_snapshot(product)
            for field, value in validated.items():
                setattr(product, field, value)
            product.draft_data = {}
            product.has_unpublished_changes = False
            product.draft_updated_at = None
            product.save()
            ProductRevision.objects.create(
                product=product,
                action=ProductRevision.Action.PUBLISH,
                snapshot=before_snapshot,
                actor=request.user,
                note="Direct publish from editor",
            )
            return Response(
                build_admin_product_response(product=product, request=request),
                status=status.HTTP_200_OK,
            )

        if product.has_unpublished_changes and isinstance(product.draft_data, dict):
            before_snapshot = product_editable_snapshot(product)
            apply_product_snapshot(product=product, snapshot=product.draft_data)
            product.draft_data = {}
            product.has_unpublished_changes = False
            product.draft_updated_at = None
            product.save()
            ProductRevision.objects.create(
                product=product,
                action=ProductRevision.Action.PUBLISH,
                snapshot=before_snapshot,
                actor=request.user,
                note="Published staged draft",
            )
            return Response(
                build_admin_product_response(product=product, request=request),
                status=status.HTTP_200_OK,
            )

        return Response({"detail": "No changes to publish."}, status=status.HTTP_400_BAD_REQUEST)


class AdminProductPublishView(APIView):
    permission_classes = [IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="Publish Product Draft (Admin)",
        description="Publish currently staged draft changes for product marketplace fields.",
        responses={
            200: ProductSerializer,
            400: OpenApiResponse(description="No staged draft to publish"),
        },
    )
    def post(self, request, product_id, *args, **kwargs):
        product = get_object_or_404(Product, id=product_id)
        if not product.has_unpublished_changes or not isinstance(product.draft_data, dict):
            return Response(
                {"detail": "No staged draft to publish."}, status=status.HTTP_400_BAD_REQUEST
            )

        before_snapshot = product_editable_snapshot(product)
        apply_product_snapshot(product=product, snapshot=product.draft_data)
        product.draft_data = {}
        product.has_unpublished_changes = False
        product.draft_updated_at = None
        product.save()
        ProductRevision.objects.create(
            product=product,
            action=ProductRevision.Action.PUBLISH,
            snapshot=before_snapshot,
            actor=request.user,
            note="Published staged draft",
        )
        return Response(
            build_admin_product_response(product=product, request=request),
            status=status.HTTP_200_OK,
        )


class AdminProductRevisionListView(APIView):
    permission_classes = [IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="List Product Revisions (Admin)",
        description="List publish/rollback revision checkpoints for a product.",
        responses={200: ProductRevisionSerializer(many=True)},
    )
    def get(self, request, product_id, *args, **kwargs):
        get_object_or_404(Product, id=product_id)
        revisions = ProductRevision.objects.filter(product_id=product_id).select_related("actor")[
            :50
        ]
        serializer = ProductRevisionSerializer(revisions, many=True)
        return Response({"results": serializer.data}, status=status.HTTP_200_OK)


class AdminProductRollbackView(APIView):
    permission_classes = [IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="Rollback Product (Admin)",
        description="Rollback product to a selected revision snapshot.",
        request=AdminProductRollbackSerializer,
        responses={200: ProductSerializer, 400: OpenApiResponse(description="Invalid revision")},
    )
    def post(self, request, product_id, *args, **kwargs):
        product = get_object_or_404(Product, id=product_id)
        serializer = AdminProductRollbackSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        revision = ProductRevision.objects.filter(
            id=serializer.validated_data["revision_id"],
            product_id=product_id,
        ).first()
        if revision is None:
            return Response(
                {"detail": "Revision not found for product."}, status=status.HTTP_400_BAD_REQUEST
            )

        before_snapshot = product_editable_snapshot(product)
        apply_product_snapshot(product=product, snapshot=revision.snapshot)
        product.draft_data = {}
        product.has_unpublished_changes = False
        product.draft_updated_at = None
        product.save()
        ProductRevision.objects.create(
            product=product,
            action=ProductRevision.Action.ROLLBACK,
            snapshot=before_snapshot,
            actor=request.user,
            note=f"Rollback to revision {revision.id}",
        )
        return Response(
            build_admin_product_response(product=product, request=request),
            status=status.HTTP_200_OK,
        )


class AdminProductImageUploadView(APIView):
    permission_classes = [IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="Upload Product Image (Admin)",
        description="Upload and normalize a lab thumbnail image.",
        request=AdminProductImageUploadSerializer,
        responses={200: ProductSerializer, 400: OpenApiResponse(description="Validation error")},
    )
    def post(self, request, product_id, *args, **kwargs):
        product = get_object_or_404(Product, id=product_id)
        serializer = AdminProductImageUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        image_file = serializer.validated_data["image"]
        image_bytes = image_file.read()
        focus_x = serializer.validated_data["focus_x"]
        focus_y = serializer.validated_data["focus_y"]

        save_product_thumbnail_from_bytes(
            product=product,
            image_bytes=image_bytes,
            filename_hint=image_file.name,
            focus_x=focus_x,
            focus_y=focus_y,
        )
        response_serializer = ProductSerializer(product, context={"request": request})
        return Response(response_serializer.data, status=status.HTTP_200_OK)


class AdminProductImageAutoGenerateView(APIView):
    permission_classes = [IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="Auto-generate Product Image (Admin)",
        description="Fetch and store lab thumbnail image from Unsplash using generated query metadata.",
        request=AdminProductImageGenerateSerializer,
        responses={200: ProductSerializer, 400: OpenApiResponse(description="Generation failed")},
    )
    def post(self, request, product_id, *args, **kwargs):
        product = get_object_or_404(Product, id=product_id)
        serializer = AdminProductImageGenerateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        prompt = build_product_image_prompt(
            product=product,
            style_hint=serializer.validated_data.get("style_hint", ""),
        )
        try:
            image_bytes, _content_type = generate_product_image_from_provider(prompt=prompt)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        filename_hint = (
            f"{Path(product.lab_name or product.name).stem or 'generated'}-generated.png"
        )
        save_product_thumbnail_from_bytes(
            product=product,
            image_bytes=image_bytes,
            filename_hint=filename_hint,
            focus_x=product.thumbnail_focus_x,
            focus_y=product.thumbnail_focus_y,
        )
        response_serializer = ProductSerializer(product, context={"request": request})
        return Response(response_serializer.data, status=status.HTTP_200_OK)


class AdminProductUnlUploadView(APIView):
    permission_classes = [IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="Upload Product UNL File (Admin)",
        description="Upload and store a lab UNL topology file. Updates lab_name from filename.",
        request=AdminProductUnlUploadSerializer,
        responses={200: ProductSerializer, 400: OpenApiResponse(description="Validation error")},
    )
    def post(self, request, product_id, *args, **kwargs):
        product = get_object_or_404(Product, id=product_id)
        serializer = AdminProductUnlUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        unl_file = serializer.validated_data["unl_file"]

        if not hasattr(unl_file, "read"):
            return Response(
                {"detail": "Invalid file upload - no file content"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        unl_bytes = unl_file.read()
        unl_filename = unl_file.name

        if unl_filename.endswith(".zip"):
            lab_name = unl_filename[:-4]
        elif unl_filename.endswith(".unl"):
            lab_name = unl_filename[:-4]
        else:
            lab_name = unl_filename

        if lab_name:
            existing = Product.objects.filter(lab_name=lab_name).exclude(id=product_id).first()
            if existing:
                return Response(
                    {
                        "detail": f"lab_name '{lab_name}' is already used by product '{existing.name}'"
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

        if product.unl_file:
            try:
                product.unl_file.delete(save=True)
            except Exception:
                pass

        from django.core.files.base import ContentFile
        from apps.core.storage import EVENGStorage

        storage = EVENGStorage()
        file_path = f"unl-files/{lab_name}.zip"
        saved_path = storage.save(file_path, ContentFile(unl_bytes))
        product.unl_file = saved_path
        product.save(update_fields=["unl_file"])

        if lab_name:
            product.lab_name = lab_name
            product.save(update_fields=["lab_name"])

        response_serializer = ProductSerializer(product, context={"request": request})
        return Response(response_serializer.data, status=status.HTTP_200_OK)


class AdminProductQATemplateListCreateView(APIView):
    permission_classes = [IsAdminOnly]

    @extend_schema(
        tags=["Admin"],
        summary="List Product QA Templates",
        description="List QA checklist templates for a specific product.",
        responses={200: QAChecklistTemplateSerializer(many=True)},
    )
    def get(self, request, product_id, *args, **kwargs):
        get_object_or_404(Product, id=product_id)
        templates = QAChecklistTemplate.objects.filter(product_id=product_id).order_by(
            "order", "created_at"
        )
        serializer = QAChecklistTemplateSerializer(templates, many=True)
        return Response({"results": serializer.data}, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Admin"],
        summary="Create Product QA Template",
        description="Create a QA checklist template for a specific product.",
        request=QAChecklistTemplateCreateSerializer,
        responses={
            201: QAChecklistTemplateSerializer,
            400: OpenApiResponse(description="Validation error"),
        },
    )
    def post(self, request, product_id, *args, **kwargs):
        product = get_object_or_404(Product, id=product_id)
        serializer = QAChecklistTemplateCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            template = QAChecklistTemplate.objects.create(
                product=product,
                **serializer.validated_data,
            )
        except IntegrityError:
            return Response(
                {"detail": "checklist_key must be unique per product"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        response_serializer = QAChecklistTemplateSerializer(template)
        return Response(response_serializer.data, status=status.HTTP_201_CREATED)


class AdminProductQATemplateDetailView(APIView):
    permission_classes = [IsAdminOnly]

    @staticmethod
    def _get_template(product_id, template_id) -> QAChecklistTemplate:
        return get_object_or_404(QAChecklistTemplate, id=template_id, product_id=product_id)

    @extend_schema(
        tags=["Admin"],
        summary="Update Product QA Template",
        description="Partially update product QA checklist template fields.",
        request=QAChecklistTemplateUpdateSerializer,
        responses={
            200: QAChecklistTemplateSerializer,
            400: OpenApiResponse(description="Validation error"),
        },
    )
    def patch(self, request, product_id, template_id, *args, **kwargs):
        template = self._get_template(product_id, template_id)
        serializer = QAChecklistTemplateUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        for field, value in serializer.validated_data.items():
            setattr(template, field, value)
        template.save()

        response_serializer = QAChecklistTemplateSerializer(template)
        return Response(response_serializer.data, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Admin"],
        summary="Delete Product QA Template",
        description="Delete a QA checklist template from a product.",
        responses={204: OpenApiResponse(description="Deleted")},
    )
    def delete(self, request, product_id, template_id, *args, **kwargs):
        template = self._get_template(product_id, template_id)
        template.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
