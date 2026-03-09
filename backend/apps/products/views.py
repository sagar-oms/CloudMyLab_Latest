from __future__ import annotations

from django.db import IntegrityError
from django.shortcuts import get_object_or_404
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
from apps.products.models import Product, QAChecklistTemplate
from apps.products.serializers import (
    ProductSerializer,
    QAChecklistTemplateCreateSerializer,
    QAChecklistTemplateSerializer,
    QAChecklistTemplateUpdateSerializer,
    ScheduleSlotsQuerySerializer,
)
from apps.products.services import ProductScheduleService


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
            OpenApiParameter(name="product_type", required=False, type=str, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="page", required=False, type=int, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="per_page", required=False, type=int, location=OpenApiParameter.QUERY),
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
        serializer = ProductSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)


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
        serializer = ProductSerializer(product)
        return Response(serializer.data, status=status.HTTP_200_OK)


class ProductScheduleSlotsView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(
        tags=["Products"],
        summary="Get Product Schedule Slots",
        description="Get available slots for a product within booking window constraints.",
        parameters=[
            OpenApiParameter(name="start_date", required=True, type=str, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="duration_days", required=True, type=int, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="timezone", required=False, type=str, location=OpenApiParameter.QUERY),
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
            OpenApiParameter(name="page", required=False, type=int, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="per_page", required=False, type=int, location=OpenApiParameter.QUERY),
        ],
        responses={200: ProductSerializer(many=True)},
    )
    def get(self, request, *args, **kwargs):
        queryset = Product.objects.all().order_by("name")
        paginator = ProductPagination()
        page = paginator.paginate_queryset(queryset, request, view=self)
        serializer = ProductSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)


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
        templates = QAChecklistTemplate.objects.filter(product_id=product_id).order_by("order", "created_at")
        serializer = QAChecklistTemplateSerializer(templates, many=True)
        return Response({"results": serializer.data}, status=status.HTTP_200_OK)

    @extend_schema(
        tags=["Admin"],
        summary="Create Product QA Template",
        description="Create a QA checklist template for a specific product.",
        request=QAChecklistTemplateCreateSerializer,
        responses={201: QAChecklistTemplateSerializer, 400: OpenApiResponse(description="Validation error")},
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
        responses={200: QAChecklistTemplateSerializer, 400: OpenApiResponse(description="Validation error")},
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
