from django.db.models import Avg, Count
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsCustomer, IsStaffOrAdmin
from apps.feedback.models import (
    ProductFeedback,
    SupportExperienceFeedback,
)
from apps.feedback.serializers import (
    FeedbackAnalyticsSerializer,
    ProductFeedbackCreateSerializer,
    ProductFeedbackDetailSerializer,
    ProductFeedbackListSerializer,
    ProductFeedbackUpdateSerializer,
    SupportExperienceFeedbackCreateSerializer,
    SupportExperienceFeedbackSerializer,
)


class CustomerProductFeedbackListCreateView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    def get(self, request, *args, **kwargs):
        feedbacks = ProductFeedback.objects.filter(user=request.user).order_by("-created_at")
        serializer = ProductFeedbackListSerializer(feedbacks, many=True)
        return Response({"results": serializer.data}, status=status.HTTP_200_OK)

    def post(self, request, *args, **kwargs):
        serializer = ProductFeedbackCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        feedback = ProductFeedback.objects.create(
            user=request.user,
            category=serializer.validated_data["category"],
            title=serializer.validated_data["title"],
            description=serializer.validated_data["description"],
            product_area=serializer.validated_data.get("product_area", ""),
        )

        detail_serializer = ProductFeedbackDetailSerializer(feedback)
        return Response(detail_serializer.data, status=status.HTTP_201_CREATED)


class CustomerProductFeedbackDetailView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    def get(self, request, feedback_id, *args, **kwargs):
        feedback = ProductFeedback.objects.filter(id=feedback_id, user=request.user).first()
        if not feedback:
            return Response({"detail": "Not found"}, status=status.HTTP_404_NOT_FOUND)

        serializer = ProductFeedbackDetailSerializer(feedback)
        return Response(serializer.data, status=status.HTTP_200_OK)


class CustomerSupportExperienceFeedbackView(APIView):
    permission_classes = [IsAuthenticated, IsCustomer]

    def post(self, request, *args, **kwargs):
        serializer = SupportExperienceFeedbackCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        SupportExperienceFeedback.objects.create(
            user=request.user,
            related_ticket_id=serializer.validated_data.get("related_ticket_id"),
            rating=serializer.validated_data["rating"],
            went_well=serializer.validated_data.get("went_well", ""),
            could_improve=serializer.validated_data.get("could_improve", ""),
            additional_comments=serializer.validated_data.get("additional_comments", ""),
        )

        return Response(
            {"detail": "Thank you for your feedback!"},
            status=status.HTTP_201_CREATED,
        )


class AdminProductFeedbackListView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    def get(self, request, *args, **kwargs):
        queryset = ProductFeedback.objects.all().order_by("-created_at")

        category = request.query_params.get("category")
        if category:
            queryset = queryset.filter(category=category)

        status_filter = request.query_params.get("status")
        if status_filter:
            queryset = queryset.filter(status=status_filter)

        search = request.query_params.get("search")
        if search:
            queryset = queryset.filter(title__icontains=search) | queryset.filter(
                description__icontains=search
            )

        serializer = ProductFeedbackListSerializer(queryset, many=True)
        return Response({"results": serializer.data}, status=status.HTTP_200_OK)


class AdminProductFeedbackDetailView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    def get(self, request, feedback_id, *args, **kwargs):
        feedback = ProductFeedback.objects.filter(id=feedback_id).first()
        if not feedback:
            return Response({"detail": "Not found"}, status=status.HTTP_404_NOT_FOUND)

        serializer = ProductFeedbackDetailSerializer(feedback)
        return Response(serializer.data, status=status.HTTP_200_OK)

    def patch(self, request, feedback_id, *args, **kwargs):
        feedback = ProductFeedback.objects.filter(id=feedback_id).first()
        if not feedback:
            return Response({"detail": "Not found"}, status=status.HTTP_404_NOT_FOUND)

        serializer = ProductFeedbackUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        data = serializer.validated_data
        if "status" in data:
            feedback.status = data["status"]
        if "admin_response" in data:
            feedback.admin_response = data["admin_response"]

        feedback.save()

        detail_serializer = ProductFeedbackDetailSerializer(feedback)
        return Response(detail_serializer.data, status=status.HTTP_200_OK)


class AdminSupportExperienceFeedbackListView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    def get(self, request, *args, **kwargs):
        feedbacks = SupportExperienceFeedback.objects.all().order_by("-created_at")

        min_rating = request.query_params.get("min_rating")
        if min_rating:
            feedbacks = feedbacks.filter(rating__gte=int(min_rating))

        serializer = SupportExperienceFeedbackSerializer(feedbacks, many=True)
        return Response({"results": serializer.data}, status=status.HTTP_200_OK)


class AdminFeedbackAnalyticsView(APIView):
    permission_classes = [IsAuthenticated, IsStaffOrAdmin]

    def get(self, request, *args, **kwargs):
        product_feedback_count = ProductFeedback.objects.count()
        support_feedback_count = SupportExperienceFeedback.objects.count()

        avg_rating = SupportExperienceFeedback.objects.aggregate(avg=Avg("rating"))["avg"] or 0

        category_counts = dict(
            ProductFeedback.objects.values("category")
            .annotate(count=Count("id"))
            .values_list("category", "count")
        )

        status_counts = dict(
            ProductFeedback.objects.values("status")
            .annotate(count=Count("id"))
            .values_list("status", "count")
        )

        rating_counts = dict(
            SupportExperienceFeedback.objects.values("rating")
            .annotate(count=Count("id"))
            .values_list("rating", "count")
        )

        data = {
            "total_product_feedback": product_feedback_count,
            "total_support_feedback": support_feedback_count,
            "avg_support_rating": round(avg_rating, 2),
            "product_feedback_by_category": category_counts,
            "product_feedback_by_status": status_counts,
            "support_feedback_by_rating": {str(k): v for k, v in rating_counts.items()},
        }

        serializer = FeedbackAnalyticsSerializer(data)
        return Response(serializer.data, status=status.HTTP_200_OK)
