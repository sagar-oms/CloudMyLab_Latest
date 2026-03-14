from __future__ import annotations

import base64
import csv
from decimal import Decimal, InvalidOperation
from io import StringIO

from django.conf import settings
from django.db.models import CharField, Q, Sum
from django.db.models.functions import Cast
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, OpenApiResponse, extend_schema
from rest_framework import status
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsCustomer
from apps.billing.stripe_service import StripeService
from apps.orders.access import build_docx_bytes, build_pdf_bytes, resolve_order_item_access
from apps.orders.models import Order, OrderExtension, OrderState
from apps.orders.serializers import (
    OrderCreateSerializer,
    OrderDetailSerializer,
    OrderExtendSerializer,
    OrderListQuerySerializer,
    OrderListSerializer,
)
from apps.orders.services import OrderService, ProductOfflineError


class OrderPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "per_page"
    max_page_size = 100


class OrderListCreateView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Orders"],
        summary="List Customer Orders",
        description="Return paginated orders for current authenticated customer.",
        parameters=[
            OpenApiParameter(name="search", required=False, type=str, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="state", required=False, type=str, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="date_from", required=False, type=str, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="date_to", required=False, type=str, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="page", required=False, type=int, location=OpenApiParameter.QUERY),
            OpenApiParameter(name="per_page", required=False, type=int, location=OpenApiParameter.QUERY),
        ],
        responses={200: OrderListSerializer(many=True)},
    )
    def get(self, request, *args, **kwargs):
        query_serializer = OrderListQuerySerializer(data=request.query_params)
        query_serializer.is_valid(raise_exception=True)

        queryset = (
            Order.objects.filter(customer=request.user)
            .annotate(id_text=Cast("id", output_field=CharField()))
            .prefetch_related("items__product", "extensions", "state_history")
        )
        filters = query_serializer.validated_data

        state_filter = (filters.get("state") or "").strip()
        if state_filter:
            queryset = queryset.filter(state=state_filter.upper())

        date_from = filters.get("date_from")
        if date_from:
            queryset = queryset.filter(created_at__date__gte=date_from)

        date_to = filters.get("date_to")
        if date_to:
            queryset = queryset.filter(created_at__date__lte=date_to)

        search = (filters.get("search") or "").strip()
        if search:
            normalized = search.replace("#", "").replace("CM-", "").replace("CML-", "").replace("cm-", "").replace("cml-", "")
            search_query = (
                Q(id_text__icontains=normalized)
                | Q(state__icontains=search)
                | Q(items__product__name__icontains=search)
                | Q(items__product__lab_name__icontains=search)
            )
            try:
                numeric_amount = Decimal(search)
            except InvalidOperation:
                numeric_amount = None
            if numeric_amount is not None:
                search_query = search_query | Q(total_amount_usd=numeric_amount)
            queryset = queryset.filter(search_query)

        queryset = queryset.distinct().order_by("-created_at")
        paginator = OrderPagination()
        page = paginator.paginate_queryset(queryset, request, view=self)
        serializer = OrderListSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)

    @extend_schema(
        tags=["Orders"],
        summary="Create Order",
        description="Create a new order in PENDING_PAYMENT for current customer.",
        request=OrderCreateSerializer,
        responses={201: OrderDetailSerializer, 400: OpenApiResponse(description="Validation error")},
    )
    def post(self, request, *args, **kwargs):
        serializer = OrderCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            order = OrderService.create_order(customer=request.user, items_data=serializer.validated_data["items"])
        except ProductOfflineError as exc:
            return Response(exc.detail, status=status.HTTP_409_CONFLICT)
        return Response(
            OrderDetailSerializer(order, context={"restrict_customer_access": True}).data,
            status=status.HTTP_201_CREATED,
        )


class OrderDetailView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Orders"],
        summary="Get Order Detail",
        description="Return full order details including items and state history.",
        responses={200: OrderDetailSerializer},
    )
    def get(self, request, order_id, *args, **kwargs):
        order = get_object_or_404(
            Order.objects.prefetch_related("items__product", "state_history", "extensions"),
            id=order_id,
            customer=request.user,
        )
        return Response(
            OrderDetailSerializer(order, context={"restrict_customer_access": True}).data,
            status=status.HTTP_200_OK,
        )


class OrderExtendView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Orders"],
        summary="Create Order Extension Checkout",
        description="Create Stripe checkout session for extending ACTIVE/EXTENDED order duration.",
        request=OrderExtendSerializer,
        responses={201: OpenApiResponse(description="Extension checkout created"), 400: OpenApiResponse(description="Invalid state or payload")},
    )
    def post(self, request, order_id, *args, **kwargs):
        order = get_object_or_404(Order, id=order_id, customer=request.user)
        if order.state not in {OrderState.ACTIVE, OrderState.EXTENDED}:
            return Response({"detail": "Order must be ACTIVE or EXTENDED"}, status=status.HTTP_400_BAD_REQUEST)

        serializer = OrderExtendSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        extension_days = serializer.validated_data["extension_days"]
        items = order.items.select_related("product").all()
        if not items.exists():
            return Response({"detail": "Order has no order items"}, status=status.HTTP_400_BAD_REQUEST)

        max_extension_days = min(item.product.default_duration_days for item in items)
        already_extended_days = (
            order.extensions.filter(paid_at__isnull=False).aggregate(total=Sum("extension_days")).get("total") or 0
        )
        remaining_extension_days = max(0, max_extension_days - int(already_extended_days))

        if extension_days > remaining_extension_days:
            day_word = "day" if remaining_extension_days == 1 else "days"
            return Response(
                {
                    "code": "extension_days_exceeded",
                    "detail": (
                        f"You can extend this lab by up to {remaining_extension_days} {day_word}. "
                        f"Reduce extension days and try again."
                    ),
                    "requested_extension_days": extension_days,
                    "remaining_extension_days": remaining_extension_days,
                    "max_extension_days": max_extension_days,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        cost_usd = sum((item.product.per_day_cost_usd * extension_days for item in items), Decimal("0"))

        extension = OrderExtension.objects.create(
            order=order,
            extension_days=extension_days,
            cost_usd=cost_usd,
            stripe_session_id="pending",
        )

        checkout_url, session_id = StripeService.create_extension_checkout_session(
            order=order,
            extension=extension,
            success_url=serializer.validated_data["success_url"],
            cancel_url=serializer.validated_data["cancel_url"],
        )
        extension.stripe_session_id = session_id
        extension.save(update_fields=["stripe_session_id", "updated_at"])

        # Keep latest order update timestamp in sync with extension creation.
        order.updated_at = timezone.now()
        order.save(update_fields=["updated_at"])

        return Response(
            {
                "checkout_url": checkout_url,
                "extension_id": str(extension.id),
                "cost_usd": str(extension.cost_usd),
            },
            status=status.HTTP_201_CREATED,
        )


class OrderInvoiceView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Orders"],
        summary="Download Order Invoice",
        description="Download an order invoice as PDF (when MinIO is enabled) or CSV fallback.",
        responses={200: OpenApiResponse(description="Invoice download")},
    )
    def get(self, request, order_id, *args, **kwargs):
        from apps.core.storage import get_minio_client, get_minio_public_url
        
        order = get_object_or_404(Order.objects.prefetch_related("items__product"), id=order_id, customer=request.user)

        # Return PDF directly from MinIO if available
        invoice = getattr(order, "invoice", None)
        if invoice and invoice.pdf_file:
            # Get the file directly from MinIO and stream it
            client = get_minio_client()
            bucket = settings.MINIO_INVOICES_BUCKET
            key = invoice.pdf_file.name
            
            try:
                response = client.get_object(Bucket=bucket, Key=key)
                file_content = response["Body"].read()
                
                # Create HTTP response with binary content
                django_response = HttpResponse(file_content, content_type="application/pdf")
                django_response["Content-Disposition"] = f'attachment; filename="{invoice.invoice_number}.pdf"'
                django_response["Content-Length"] = len(file_content)
                return django_response
            except Exception as e:
                return Response({"error": str(e)}, status=500)

        buffer = StringIO()
        writer = csv.writer(buffer)
        writer.writerow(["invoice_id", f"INV-{str(order.id).replace('-', '').upper()[:10]}"])
        writer.writerow(["order_id", str(order.id)])
        writer.writerow(["order_state", order.state])
        writer.writerow(["created_at", order.created_at.isoformat()])
        writer.writerow(["payment_intent_id", order.stripe_payment_intent_id or ""])
        writer.writerow([])
        writer.writerow(["item_id", "product_name", "product_type", "start_time", "duration_days", "unit_price_usd", "state"])
        for item in order.items.all():
            writer.writerow([
                str(item.id),
                item.product.name if item.product else "",
                item.product.product_type if item.product else "",
                item.start_time.isoformat() if item.start_time else "",
                item.duration_days,
                str(item.unit_price_usd),
                item.state,
            ])
        writer.writerow([])
        total = sum(item.unit_price_usd * item.duration_days for item in order.items.all())
        writer.writerow(["total", "", "", "", "", str(total), ""])

        response = HttpResponse(buffer.getvalue(), content_type="text/csv")
        response["Content-Disposition"] = f'attachment; filename="invoice-{order_id}.csv"'
        return response


class OrderAccessGuideRegenerateView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    @extend_schema(
        tags=["Orders"],
        summary="Regenerate Order Access Guide",
        description="Generate an access guide markdown payload for the order and return download metadata.",
        responses={200: OpenApiResponse(description="Access guide generated")},
    )
    def post(self, request, order_id, *args, **kwargs):
        order = get_object_or_404(Order.objects.prefetch_related("items__product"), id=order_id, customer=request.user)
        if order.state not in {OrderState.ACTIVE, OrderState.EXTENDED}:
            return Response(
                {"detail": "Access guide is available only after support QA approval and delivery."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        items = list(order.items.all())
        if not items:
            return Response({"detail": "Order has no order items"}, status=status.HTTP_400_BAD_REQUEST)

        output_format = str(request.data.get("output_format", "markdown")).strip().lower()
        if output_format == "md":
            output_format = "markdown"
        if output_format not in {"markdown", "docx", "pdf"}:
            return Response({"detail": "output_format must be one of: markdown, docx, pdf"}, status=status.HTTP_400_BAD_REQUEST)

        generated_at = timezone.now()
        lines: list[str] = [
            "# CloudMyLab Access Guide",
            "",
            f"- Order ID: `{order.id}`",
            f"- Current State: `{order.state}`",
            f"- Generated At (UTC): `{generated_at.isoformat()}`",
            "",
            "## Session Items",
            "",
        ]

        for index, item in enumerate(items, start=1):
            lines.extend(
                [
                    f"### Item {index}: {item.product.name}",
                    f"- Product Type: `{item.product.product_type}`",
                    f"- Lab Name: `{item.product.lab_name}`",
                    f"- Start Time: `{item.start_time.isoformat()}`",
                    f"- Duration (days): `{item.duration_days}`",
                    f"- Item State: `{item.state}`",
                ]
            )

            access_url, credentials = resolve_order_item_access(item)
            lines.append(f"- Console URL: `{access_url or 'Pending provisioning'}`")
            if credentials:
                lines.append("- Credentials:")
                for key, value in credentials.items():
                    lines.append(f"  - {key}: `{value}`")
            else:
                lines.append("- Credentials: `Pending provisioning`")
            lines.append("")

        lines.extend(
            [
                "## Support",
                "",
                "If access is not available yet, check order state and wait for provisioning completion.",
                "For urgent issues contact support@cloudmylab.com with your Order ID.",
                "",
            ]
        )

        content = "\n".join(lines)
        filename_base = f"access-guide-{str(order.id)[:8]}-{generated_at.strftime('%Y%m%d%H%M%S')}"
        if output_format == "markdown":
            return Response(
                {
                    "generated_at": generated_at.isoformat(),
                    "filename": f"{filename_base}.md",
                    "mime_type": "text/markdown",
                    "content": content,
                },
                status=status.HTTP_200_OK,
            )

        if output_format == "docx":
            binary = build_docx_bytes(lines)
            return Response(
                {
                    "generated_at": generated_at.isoformat(),
                    "filename": f"{filename_base}.docx",
                    "mime_type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    "content_base64": base64.b64encode(binary).decode("ascii"),
                },
                status=status.HTTP_200_OK,
            )

        binary = build_pdf_bytes(lines)
        return Response(
            {
                "generated_at": generated_at.isoformat(),
                "filename": f"{filename_base}.pdf",
                "mime_type": "application/pdf",
                "content_base64": base64.b64encode(binary).decode("ascii"),
            },
            status=status.HTTP_200_OK,
        )
