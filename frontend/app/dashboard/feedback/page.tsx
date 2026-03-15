"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageSquare, Star, X, Loader2, ShoppingBag, Lightbulb } from "lucide-react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import api from "@/lib/api";
import { ProductFeedback, ProductFeedbackCategory, SupportExperienceFeedback } from "@/lib/types";
import { cn } from "@/lib/utils";

interface PaginatedResponse<T> {
    count: number;
    next: string | null;
    previous: string | null;
    results: T[];
}

interface OrderListItem {
    id: string;
    state: string;
    total_amount_usd: number;
    created_at: string;
    primary_product_id: string;
    primary_product_name: string;
    lab_end_time: string | null;
}

type FeedbackType = "PRODUCT" | "SUPPORT" | null;

const CATEGORY_LABELS: Record<ProductFeedbackCategory, string> = {
    FEATURE_REQUEST: "Feature Request",
    IMPROVEMENT: "Improvement",
    UI_UX_SUGGESTION: "UI/UX Suggestion",
    GENERAL: "General Feedback",
};

const STATUS_COLORS: Record<string, string> = {
    NEW: "bg-blue-500/20 text-blue-400 border-blue-500/30",
    UNDER_REVIEW: "bg-yellow-500/20 text-yellow-400 border-yellow-500/30",
    PLANNED: "bg-purple-500/20 text-purple-400 border-purple-500/30",
    IN_PROGRESS: "bg-cyan-500/20 text-cyan-400 border-cyan-500/30",
    IMPLEMENTED: "bg-green-500/20 text-green-400 border-green-500/30",
    DECLINED: "bg-rose-500/20 text-rose-400 border-rose-500/30",
};

function getStatusLabel(status: string): string {
    return status.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function FeedbackPage() {
    const queryClient = useQueryClient();
    const [feedbackType, setFeedbackType] = useState<FeedbackType>(null);
    const [showProductForm, setShowProductForm] = useState(false);
    const [showSupportForm, setShowSupportForm] = useState(false);

    const [productForm, setProductForm] = useState({
        category: "FEATURE_REQUEST" as ProductFeedbackCategory,
        title: "",
        description: "",
        product_area: "",
    });

    const [supportForm, setSupportForm] = useState({
        order_id: "" as string | null,
        rating: 5,
        went_well: "",
        could_improve: "",
        additional_comments: "",
    });

    const [feedback, setFeedback] = useState<string | null>(null);

    const feedbacksQuery = useQuery({
        queryKey: ["feedback", "product"],
        queryFn: async () => {
            const response = await api.get<PaginatedResponse<ProductFeedback>>("/api/v1/feedback/product");
            return response.data;
        },
    });

    const ordersQuery = useQuery({
        queryKey: ["orders"],
        queryFn: async () => {
            const response = await api.get<PaginatedResponse<OrderListItem>>("/api/v1/orders", {
                params: { page_size: 100 },
            });
            return response.data.results;
        },
    });

    const createProductFeedbackMutation = useMutation({
        mutationFn: async (data: typeof productForm) => {
            const response = await api.post<ProductFeedback>("/api/v1/feedback/product", data);
            return response.data;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["feedback", "product"] });
            setShowProductForm(false);
            setProductForm({ category: "FEATURE_REQUEST", title: "", description: "", product_area: "" });
            setFeedback("Thank you! Your product feedback has been submitted.");
            setTimeout(() => setFeedback(null), 5000);
        },
    });

    const createSupportFeedbackMutation = useMutation({
        mutationFn: async (data: typeof supportForm) => {
            const payload = {
                ...data,
                order_id: data.order_id || null,
            };
            const response = await api.post("/api/v1/feedback/support-experience", payload);
            return response.data;
        },
        onSuccess: () => {
            setShowSupportForm(false);
            setSupportForm({ order_id: null, rating: 5, went_well: "", could_improve: "", additional_comments: "" });
            setFeedback("Thank you! Your support feedback has been submitted.");
            setTimeout(() => setFeedback(null), 5000);
        },
    });

    return (
        <DashboardLayout>
            <div className="mx-auto max-w-5xl p-6">
                <div className="mb-8">
                    <h1 className="text-2xl font-bold text-slate-100">Feedback</h1>
                    <p className="text-slate-400">Help us improve CloudMyLab by sharing your thoughts</p>
                </div>

                {feedback && (
                    <div className="mb-6 rounded-xl border border-green-500/30 bg-green-500/10 px-4 py-3 text-green-400">
                        {feedback}
                    </div>
                )}

                {!feedbackType && (
                    <div className="grid gap-6 md:grid-cols-2">
                        <button
                            onClick={() => setFeedbackType("PRODUCT")}
                            className="group relative overflow-hidden rounded-2xl border border-[#203864] bg-[#0b1834] p-8 text-left transition-all hover:border-[#33568f]"
                        >
                            <div className="absolute right-4 top-4 rounded-full bg-[#1a3a6e] p-3">
                                <Lightbulb className="h-6 w-6 text-blue-400" />
                            </div>
                            <h3 className="text-xl font-semibold text-slate-100">Product Feedback</h3>
                            <p className="mt-2 text-sm text-slate-400">
                                Share suggestions, report bugs, or request new features for CloudMyLab
                            </p>
                            <div className="mt-4 flex items-center gap-2 text-sm font-medium text-blue-400">
                                Submit feedback <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                            </div>
                        </button>

                        <button
                            onClick={() => setFeedbackType("SUPPORT")}
                            className="group relative overflow-hidden rounded-2xl border border-[#203864] bg-[#0b1834] p-8 text-left transition-all hover:border-[#33568f]"
                        >
                            <div className="absolute right-4 top-4 rounded-full bg-[#1a3a6e] p-3">
                                <Star className="h-6 w-6 text-yellow-400" />
                            </div>
                            <h3 className="text-xl font-semibold text-slate-100">Support Experience</h3>
                            <p className="mt-2 text-sm text-slate-400">
                                Rate your recent support interaction and help us improve our service
                            </p>
                            <div className="mt-4 flex items-center gap-2 text-sm font-medium text-yellow-400">
                                Rate experience <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                            </div>
                        </button>
                    </div>
                )}

                {feedbackType && (
                    <div className="mb-6">
                        <button
                            onClick={() => {
                                setFeedbackType(null);
                                setShowProductForm(false);
                                setShowSupportForm(false);
                            }}
                            className="text-sm text-slate-400 hover:text-slate-200"
                        >
                            ← Back to feedback type selection
                        </button>
                    </div>
                )}

                {feedbackType === "PRODUCT" && !showProductForm && (
                    <div className="rounded-2xl border border-[#203864] bg-[#0b1834] p-6">
                        <div className="mb-6 flex items-center justify-between">
                            <div>
                                <h2 className="text-lg font-semibold text-slate-100">Product Feedback</h2>
                                <p className="text-sm text-slate-400">Share your suggestions, bugs, or feature requests</p>
                            </div>
                            <button
                                onClick={() => setShowProductForm(true)}
                                className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                            >
                                New Feedback
                            </button>
                        </div>

                        {feedbacksQuery.isLoading ? (
                            <div className="flex justify-center py-8">
                                <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
                            </div>
                        ) : feedbacksQuery.data?.results.length === 0 ? (
                            <p className="py-8 text-center text-slate-400">No feedback submitted yet</p>
                        ) : (
                            <div className="space-y-4">
                                {feedbacksQuery.data?.results.map((fb) => (
                                    <div
                                        key={fb.id}
                                        className="rounded-xl border border-[#2c426e] bg-[#111f3d] p-4"
                                    >
                                        <div className="flex items-start justify-between">
                                            <div>
                                                <div className="flex items-center gap-2">
                                                    <span className="text-xs font-medium text-slate-400">
                                                        {CATEGORY_LABELS[fb.category]}
                                                    </span>
                                                    <span className={cn("rounded-full border px-2 py-0.5 text-xs", STATUS_COLORS[fb.status])}>
                                                        {getStatusLabel(fb.status)}
                                                    </span>
                                                </div>
                                                <h3 className="mt-1 font-medium text-slate-100">{fb.title}</h3>
                                            </div>
                                        </div>
                                        <p className="mt-2 text-sm text-slate-400 line-clamp-2">{fb.description}</p>
                                        {fb.admin_response && (
                                            <div className="mt-3 rounded-lg bg-[#0c1836] p-3">
                                                <p className="text-xs font-medium text-slate-400">Admin Response:</p>
                                                <p className="mt-1 text-sm text-slate-300">{fb.admin_response}</p>
                                            </div>
                                        )}
                                        <p className="mt-2 text-xs text-slate-500">
                                            {new Date(fb.created_at).toLocaleDateString()}
                                        </p>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}

                {feedbackType === "PRODUCT" && showProductForm && (
                    <div className="rounded-2xl border border-[#203864] bg-[#0b1834] p-6">
                        <div className="mb-6 flex items-center justify-between">
                            <h2 className="text-lg font-semibold text-slate-100">Submit Product Feedback</h2>
                            <button onClick={() => setShowProductForm(false)} className="text-slate-400 hover:text-slate-200">
                                <X className="h-5 w-5" />
                            </button>
                        </div>

                        <form
                            onSubmit={(e) => {
                                e.preventDefault();
                                createProductFeedbackMutation.mutate(productForm);
                            }}
                            className="space-y-4"
                        >
                            <label className="block space-y-1 text-sm text-slate-300">
                                Category *
                                <select
                                    value={productForm.category}
                                    onChange={(e) => setProductForm({ ...productForm, category: e.target.value as ProductFeedbackCategory })}
                                    className="mt-1 h-11 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100"
                                >
                                    <option value="FEATURE_REQUEST">Feature Request</option>
                                    <option value="IMPROVEMENT">Improvement</option>
                                    <option value="UI_UX_SUGGESTION">UI/UX Suggestion</option>
                                    <option value="GENERAL">General Feedback</option>
                                </select>
                            </label>

                            <label className="block space-y-1 text-sm text-slate-300">
                                Title *
                                <input
                                    type="text"
                                    value={productForm.title}
                                    onChange={(e) => setProductForm({ ...productForm, title: e.target.value })}
                                    className="mt-1 h-11 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100"
                                    placeholder="Brief summary of your feedback"
                                    required
                                />
                            </label>

                            <label className="block space-y-1 text-sm text-slate-300">
                                Description *
                                <textarea
                                    value={productForm.description}
                                    onChange={(e) => setProductForm({ ...productForm, description: e.target.value })}
                                    rows={5}
                                    className="mt-1 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 py-2 text-sm text-slate-100"
                                    placeholder="Please describe your suggestion, bug, or feature request in detail"
                                    required
                                />
                            </label>

                            <label className="block space-y-1 text-sm text-slate-300">
                                Product Area (optional)
                                <input
                                    type="text"
                                    value={productForm.product_area}
                                    onChange={(e) => setProductForm({ ...productForm, product_area: e.target.value })}
                                    className="mt-1 h-11 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100"
                                    placeholder="e.g., Marketplace, Dashboard, Labs"
                                />
                            </label>

                            <div className="flex justify-end gap-3 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setShowProductForm(false)}
                                    className="rounded-xl border border-[#2c426e] bg-[#111f3d] px-4 py-2 text-sm font-semibold text-slate-100"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={createProductFeedbackMutation.isPending}
                                    className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                    {createProductFeedbackMutation.isPending ? (
                                        <span className="flex items-center gap-2">
                                            <Loader2 className="h-4 w-4 animate-spin" /> Submitting...
                                        </span>
                                    ) : (
                                        "Submit Feedback"
                                    )}
                                </button>
                            </div>
                        </form>
                    </div>
                )}

                {feedbackType === "SUPPORT" && !showSupportForm && (
                    <div className="rounded-2xl border border-[#203864] bg-[#0b1834] p-6">
                        <div className="mb-6 flex items-center justify-between">
                            <div>
                                <h2 className="text-lg font-semibold text-slate-100">Support Experience Feedback</h2>
                                <p className="text-sm text-slate-400">Rate your recent support interaction</p>
                            </div>
                            <button
                                onClick={() => setShowSupportForm(true)}
                                className="rounded-xl bg-yellow-600 px-4 py-2 text-sm font-semibold text-white hover:bg-yellow-700"
                            >
                                Provide Feedback
                            </button>
                        </div>
                        <p className="py-8 text-center text-slate-400">
                            Click &quot;Provide Feedback&quot; to rate your support experience
                        </p>
                    </div>
                )}

                {feedbackType === "SUPPORT" && showSupportForm && (
                    <div className="rounded-2xl border border-[#203864] bg-[#0b1834] p-6">
                        <div className="mb-6 flex items-center justify-between">
                            <h2 className="text-lg font-semibold text-slate-100">Support Experience Feedback</h2>
                            <button onClick={() => setShowSupportForm(false)} className="text-slate-400 hover:text-slate-200">
                                <X className="h-5 w-5" />
                            </button>
                        </div>

                        <form
                            onSubmit={(e) => {
                                e.preventDefault();
                                createSupportFeedbackMutation.mutate(supportForm);
                            }}
                            className="space-y-6"
                        >
                            <div>
                                <label className="block text-sm text-slate-300">How would you rate your experience? *</label>
                                <div className="mt-3 flex justify-center gap-2">
                                    {[1, 2, 3, 4, 5].map((star) => (
                                        <button
                                            key={star}
                                            type="button"
                                            onClick={() => setSupportForm({ ...supportForm, rating: star })}
                                            className="p-1 transition-transform hover:scale-110"
                                        >
                                            <Star
                                                className={cn(
                                                    "h-10 w-10",
                                                    star <= supportForm.rating ? "fill-yellow-400 text-yellow-400" : "text-slate-600"
                                                )}
                                            />
                                        </button>
                                    ))}
                                </div>
                                <div className="mt-1 text-center text-xs text-slate-500">
                                    {supportForm.rating === 1 && "Very Poor"}
                                    {supportForm.rating === 2 && "Poor"}
                                    {supportForm.rating === 3 && "Average"}
                                    {supportForm.rating === 4 && "Good"}
                                    {supportForm.rating === 5 && "Excellent"}
                                </div>
                            </div>

                            <label className="block space-y-1 text-sm text-slate-300">
                                Related Order (optional)
                                {ordersQuery.isLoading ? (
                                    <div className="mt-1 h-11 rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 py-2 text-sm text-slate-400">
                                        Loading orders...
                                    </div>
                                ) : (
                                    <select
                                        value={supportForm.order_id || ""}
                                        onChange={(e) => setSupportForm({ ...supportForm, order_id: e.target.value || null })}
                                        className="mt-1 h-11 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100"
                                    >
                                        <option value="">Select an order (optional)</option>
                                        {ordersQuery.data?.map((order) => (
                                            <option key={order.id} value={order.id}>
                                                Order #{order.id.slice(0, 8)} - {order.primary_product_name} ({new Date(order.created_at).toLocaleDateString()})
                                            </option>
                                        ))}
                                    </select>
                                )}
                            </label>

                            <label className="block space-y-1 text-sm text-slate-300">
                                What went well? (optional)
                                <textarea
                                    value={supportForm.went_well}
                                    onChange={(e) => setSupportForm({ ...supportForm, went_well: e.target.value })}
                                    rows={3}
                                    className="mt-1 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 py-2 text-sm text-slate-100"
                                    placeholder="Tell us what you liked about the support experience"
                                />
                            </label>

                            <label className="block space-y-1 text-sm text-slate-300">
                                What could be improved? (optional)
                                <textarea
                                    value={supportForm.could_improve}
                                    onChange={(e) => setSupportForm({ ...supportForm, could_improve: e.target.value })}
                                    rows={3}
                                    className="mt-1 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 py-2 text-sm text-slate-100"
                                    placeholder="Suggestions for improvement"
                                />
                            </label>

                            <label className="block space-y-1 text-sm text-slate-300">
                                Additional comments (optional)
                                <textarea
                                    value={supportForm.additional_comments}
                                    onChange={(e) => setSupportForm({ ...supportForm, additional_comments: e.target.value })}
                                    rows={2}
                                    className="mt-1 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 py-2 text-sm text-slate-100"
                                    placeholder="Any other thoughts"
                                />
                            </label>

                            <div className="flex justify-end gap-3 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setShowSupportForm(false)}
                                    className="rounded-xl border border-[#2c426e] bg-[#111f3d] px-4 py-2 text-sm font-semibold text-slate-100"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={createSupportFeedbackMutation.isPending}
                                    className="rounded-xl bg-yellow-600 px-4 py-2 text-sm font-semibold text-white hover:bg-yellow-700 disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                    {createSupportFeedbackMutation.isPending ? (
                                        <span className="flex items-center gap-2">
                                            <Loader2 className="h-4 w-4 animate-spin" /> Submitting...
                                        </span>
                                    ) : (
                                        "Submit Feedback"
                                    )}
                                </button>
                            </div>
                        </form>
                    </div>
                )}
            </div>
        </DashboardLayout>
    );
}

function ArrowRight({ className }: { className?: string }) {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={className}
        >
            <path d="M5 12h14" />
            <path d="m12 5 7 7-7 7" />
        </svg>
    );
}
