from __future__ import annotations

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

from apps.products.models import Product
from apps.products.serializers import ProductSerializer, ScheduleSlotsQuerySerializer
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


class ProductScheduleSlotsView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(
        tags=["Products"],
        summary="Get Product Schedule Slots",
        description="Get available slots for a product within booking window constraints.",
        parameters=[
            OpenApiParameter(name="start_date", required=True, type=str, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="duration_days", required=True, type=int, location=OpenApiParameter.QUERY),
        ],
        responses={
            200: inline_serializer(
                name="ProductScheduleSlotsResponse",
                fields={
                    "product_id": serializers.UUIDField(),
                    "start_date": serializers.DateField(),
                    "duration_days": serializers.IntegerField(),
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
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(
            {
                "product_id": str(product.id),
                "start_date": query_serializer.validated_data["start_date"].isoformat(),
                "duration_days": query_serializer.validated_data["duration_days"],
                "slots": slots,
            },
            status=status.HTTP_200_OK,
        )
