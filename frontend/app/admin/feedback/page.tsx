"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
    BarChart3,
    CheckCircle2,
    Filter,
    Loader2,
    MessageSquare,
    RefreshCw,
    Search,
    Star,
    User,
    X,
    Send,
    Clock,
    Paperclip,
    ShoppingBag,
} from "lucide-react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import api from "@/lib/api";
import {
    FeedbackAnalytics,
    ProductFeedback,
    ProductFeedbackCategory,
    ProductFeedbackStatus,
    SupportExperienceFeedback,
    SupportExperienceFeedbackDetail,
    SupportFeedbackNote,
    SupportFeedbackStatus,
} from "@/lib/types";
import { cn } from "@/lib/utils";

interface PaginatedResponse<T> {
    count: number;
    next: string | null;
    previous: string | null;
    results: T[];
}

type FeedbackTab = "product" | "support" | "analytics";

const CATEGORY_LABELS: Record<ProductFeedbackCategory, string> = {
    FEATURE_REQUEST: "Feature Request",
    IMPROVEMENT: "Improvement",
    UI_UX_SUGGESTION: "UI/UX Suggestion",
    GENERAL: "General Feedback",
};

const STATUS_LABELS: Record<ProductFeedbackStatus, string> = {
    NEW: "New",
    UNDER_REVIEW: "Under Review",
    PLANNED: "Planned",
    IN_PROGRESS: "In Progress",
    IMPLEMENTED: "Implemented",
    DECLINED: "Declined",
};

const STATUS_COLORS: Record<ProductFeedbackStatus, string> = {
    NEW: "bg-blue-500/20 text-blue-400 border-blue-500/30",
    UNDER_REVIEW: "bg-yellow-500/20 text-yellow-400 border-yellow-500/30",
    PLANNED: "bg-purple-500/20 text-purple-400 border-purple-500/30",
    IN_PROGRESS: "bg-cyan-500/20 text-cyan-400 border-cyan-500/30",
    IMPLEMENTED: "bg-green-500/20 text-green-400 border-green-500/30",
    DECLINED: "bg-rose-500/20 text-rose-400 border-rose-500/30",
};

const SUPPORT_STATUS_LABELS: Record<SupportFeedbackStatus, string> = {
    NEW: "New",
    ACKNOWLEDGED: "Acknowledged",
    IN_PROGRESS: "In Progress",
    RESOLVED: "Resolved",
};

const SUPPORT_STATUS_COLORS: Record<SupportFeedbackStatus, string> = {
    NEW: "bg-blue-500/20 text-blue-400 border-blue-500/30",
    ACKNOWLEDGED: "bg-amber-500/20 text-amber-400 border-amber-500/30",
    IN_PROGRESS: "bg-cyan-500/20 text-cyan-400 border-cyan-500/30",
    RESOLVED: "bg-green-500/20 text-green-400 border-green-500/30",
};

export default function AdminFeedbackPage() {
    const queryClient = useQueryClient();
    const [activeTab, setActiveTab] = useState<FeedbackTab>("product");
    const [statusFilter, setStatusFilter] = useState<string>("ALL");
    const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
    const [searchText, setSearchText] = useState("");
    const [selectedFeedback, setSelectedFeedback] = useState<ProductFeedback | null>(null);
    const [adminResponse, setAdminResponse] = useState("");
    
    const [supportStatusFilter, setSupportStatusFilter] = useState<string>("ALL");
    const [selectedSupportFeedback, setSelectedSupportFeedback] = useState<SupportExperienceFeedbackDetail | null>(null);
    const [supportNoteText, setSupportNoteText] = useState("");

    const feedbacksQuery = useQuery({
        queryKey: ["admin", "feedback", "product", statusFilter, categoryFilter, searchText],
        queryFn: async () => {
            const params = new URLSearchParams();
            if (statusFilter !== "ALL") params.append("status", statusFilter);
            if (categoryFilter !== "ALL") params.append("category", categoryFilter);
            if (searchText) params.append("search", searchText);
            const response = await api.get<PaginatedResponse<ProductFeedback>>(
                `/api/v1/admin/feedback/product?${params.toString()}`
            );
            return response.data;
        },
    });

    const supportFeedbacksQuery = useQuery({
        queryKey: ["admin", "feedback", "support", supportStatusFilter],
        queryFn: async () => {
            const params = new URLSearchParams();
            if (supportStatusFilter !== "ALL") params.append("status", supportStatusFilter);
            const response = await api.get<PaginatedResponse<SupportExperienceFeedback>>(
                `/api/v1/admin/feedback/support-experience?${params.toString()}`
            );
            return response.data;
        },
    });

    const selectedSupportDetailQuery = useQuery({
        queryKey: ["admin", "feedback", "support", selectedSupportFeedback?.id, "detail"],
        queryFn: async () => {
            if (!selectedSupportFeedback) return null;
            const response = await api.get<SupportExperienceFeedbackDetail>(
                `/api/v1/admin/feedback/support-experience/${selectedSupportFeedback.id}`
            );
            return response.data;
        },
        enabled: !!selectedSupportFeedback,
    });

    const analyticsQuery = useQuery({
        queryKey: ["admin", "feedback", "analytics"],
        queryFn: async () => {
            const response = await api.get<FeedbackAnalytics>("/api/v1/admin/feedback/analytics");
            return response.data;
        },
    });

    const updateFeedbackMutation = useMutation({
        mutationFn: async ({ id, data }: { id: string; data: { status: ProductFeedbackStatus; admin_response: string } }) => {
            const response = await api.patch<ProductFeedback>(`/api/v1/admin/feedback/product/${id}`, data);
            return response.data;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["admin", "feedback"] });
            setSelectedFeedback(null);
            setAdminResponse("");
        },
    });

    const handleUpdateStatus = (status: ProductFeedbackStatus) => {
        if (!selectedFeedback) return;
        updateFeedbackMutation.mutate({
            id: selectedFeedback.id,
            data: { status, admin_response: adminResponse },
        });
    };

    const updateSupportStatusMutation = useMutation({
        mutationFn: async ({ id, status }: { id: string; status: SupportFeedbackStatus }) => {
            const response = await api.patch<SupportExperienceFeedbackDetail>(
                `/api/v1/admin/feedback/support-experience/${id}`,
                { status }
            );
            return response.data;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["admin", "feedback", "support"] });
            if (selectedSupportFeedback) {
                queryClient.invalidateQueries({ queryKey: ["admin", "feedback", "support", selectedSupportFeedback.id, "detail"] });
            }
        },
    });

    const addSupportNoteMutation = useMutation({
        mutationFn: async ({ feedbackId, content }: { feedbackId: string; content: string }) => {
            const response = await api.post<SupportFeedbackNote>(
                `/api/v1/admin/feedback/support-experience/${feedbackId}/notes`,
                { content }
            );
            return response.data;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["admin", "feedback", "support"] });
            if (selectedSupportFeedback) {
                queryClient.invalidateQueries({ queryKey: ["admin", "feedback", "support", selectedSupportFeedback.id, "detail"] });
            }
            setSupportNoteText("");
        },
    });

    const handleUpdateSupportStatus = (status: SupportFeedbackStatus) => {
        if (!selectedSupportFeedback) return;
        updateSupportStatusMutation.mutate({ id: selectedSupportFeedback.id, status });
    };

    const handleAddSupportNote = () => {
        if (!selectedSupportFeedback || !supportNoteText.trim()) return;
        addSupportNoteMutation.mutate({ feedbackId: selectedSupportFeedback.id, content: supportNoteText });
    };

    return (
        <DashboardLayout>
            <div className="mx-auto max-w-7xl p-6">
                <div className="mb-6 flex items-center justify-between">
                    <div>
                        <h1 className="text-2xl font-bold text-slate-100">Feedback Management</h1>
                        <p className="text-slate-400">Review and manage customer feedback</p>
                    </div>
                    <button
                        onClick={() => queryClient.invalidateQueries({ queryKey: ["admin", "feedback"] })}
                        className="inline-flex items-center gap-2 rounded-xl border border-[#33568f] bg-[#102246] px-3 py-2 text-sm font-semibold text-slate-100"
                    >
                        <RefreshCw size={14} className={cn(feedbacksQuery.isFetching && "animate-spin")} />
                        Refresh
                    </button>
                </div>

                <div className="mb-6 flex gap-2 border-b border-[#2c426e]">
                    {[
                        { id: "product", label: "Product Feedback", icon: MessageSquare },
                        { id: "support", label: "Support Experience", icon: Star },
                        { id: "analytics", label: "Analytics", icon: BarChart3 },
                    ].map((tab) => (
                        <button
                            key={tab.id}
                            onClick={() => setActiveTab(tab.id as FeedbackTab)}
                            className={cn(
                                "flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-medium transition-colors",
                                activeTab === tab.id
                                    ? "border-blue-500 text-blue-400"
                                    : "border-transparent text-slate-400 hover:text-slate-200"
                            )}
                        >
                            <tab.icon size={16} />
                            {tab.label}
                        </button>
                    ))}
                </div>

                {activeTab === "product" && (
                    <div className="grid gap-6 lg:grid-cols-3">
                        <div className="lg:col-span-2 space-y-4">
                            <div className="flex flex-wrap gap-2">
                                <div className="relative flex-1 min-w-[200px]">
                                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                                    <input
                                        type="text"
                                        placeholder="Search feedback..."
                                        value={searchText}
                                        onChange={(e) => setSearchText(e.target.value)}
                                        className="h-10 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500"
                                    />
                                </div>
                                <select
                                    value={statusFilter}
                                    onChange={(e) => setStatusFilter(e.target.value)}
                                    className="h-10 rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100"
                                >
                                    <option value="ALL">All Statuses</option>
                                    {Object.entries(STATUS_LABELS).map(([value, label]) => (
                                        <option key={value} value={value}>
                                            {label}
                                        </option>
                                    ))}
                                </select>
                                <select
                                    value={categoryFilter}
                                    onChange={(e) => setCategoryFilter(e.target.value)}
                                    className="h-10 rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100"
                                >
                                    <option value="ALL">All Categories</option>
                                    {Object.entries(CATEGORY_LABELS).map(([value, label]) => (
                                        <option key={value} value={value}>
                                            {label}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {feedbacksQuery.isLoading ? (
                                <div className="flex justify-center py-12">
                                    <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
                                </div>
                            ) : feedbacksQuery.data?.results.length === 0 ? (
                                <div className="rounded-xl border border-[#2c426e] bg-[#111f3d] p-8 text-center text-slate-400">
                                    No feedback found
                                </div>
                            ) : (
                                <div className="space-y-3">
                                    {feedbacksQuery.data?.results.map((fb) => (
                                        <button
                                            key={fb.id}
                                            onClick={() => {
                                                setSelectedFeedback(fb);
                                                setAdminResponse(fb.admin_response || "");
                                            }}
                                            className={cn(
                                                "w-full rounded-xl border bg-[#111f3d] p-4 text-left transition-colors",
                                                selectedFeedback?.id === fb.id
                                                    ? "border-blue-500"
                                                    : "border-[#2c426e] hover:border-[#4c6fb3]"
                                            )}
                                        >
                                            <div className="flex items-start justify-between">
                                                <div className="flex-1">
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-xs font-medium text-slate-400">
                                                            {CATEGORY_LABELS[fb.category]}
                                                        </span>
                                                        <span
                                                            className={cn(
                                                                "rounded-full border px-2 py-0.5 text-xs",
                                                                STATUS_COLORS[fb.status]
                                                            )}
                                                        >
                                                            {STATUS_LABELS[fb.status]}
                                                        </span>
                                                    </div>
                                                    <h3 className="mt-1 font-medium text-slate-100">{fb.title}</h3>
                                                    <p className="mt-1 text-sm text-slate-400 line-clamp-2">{fb.description}</p>
                                                </div>
                                            </div>
                                            <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                                                <span>{fb.user_name}</span>
                                                <span>{new Date(fb.created_at).toLocaleDateString()}</span>
                                            </div>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>

                        <div className="rounded-xl border border-[#2c426e] bg-[#111f3d] p-4">
                            {selectedFeedback ? (
                                <div className="flex h-full flex-col">
                                    <div className="flex items-center justify-between border-b border-[#2c426e] pb-3">
                                        <div>
                                            <h3 className="font-semibold text-slate-100">{selectedFeedback.title}</h3>
                                            <p className="text-xs text-slate-400">
                                                {CATEGORY_LABELS[selectedFeedback.category]} • {new Date(selectedFeedback.created_at).toLocaleString()}
                                            </p>
                                        </div>
                                        <button onClick={() => setSelectedFeedback(null)} className="text-slate-400 hover:text-slate-200">
                                            <X size={18} />
                                        </button>
                                    </div>

                                    <div className="flex-1 space-y-4 overflow-y-auto py-4">
                                        <div className="flex gap-3">
                                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600">
                                                <User size={16} className="text-white" />
                                            </div>
                                            <div className="flex-1 rounded-lg rounded-tl-none border border-[#2c426e] bg-[#0b1834] p-3">
                                                <div className="flex items-center gap-2">
                                                    <span className="text-sm font-medium text-slate-100">{selectedFeedback.user_name}</span>
                                                    <span className="text-xs text-slate-500">Customer</span>
                                                </div>
                                                <p className="mt-2 text-sm text-slate-300 whitespace-pre-wrap">{selectedFeedback.description}</p>
                                                {selectedFeedback.attachment_count > 0 && (
                                                    <div className="mt-2 flex items-center gap-1 text-xs text-slate-400">
                                                        <Paperclip size={12} />
                                                        <span>{selectedFeedback.attachment_count} attachment(s)</span>
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        {selectedFeedback.admin_response && (
                                            <div className="flex gap-3">
                                                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-green-600">
                                                    <Send size={14} className="text-white" />
                                                </div>
                                                <div className="flex-1 rounded-lg rounded-tl-none border border-[#2c426e] bg-[#0d2440] p-3">
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-sm font-medium text-green-400">Admin Response</span>
                                                        <span className="text-xs text-slate-500">
                                                            {selectedFeedback.updated_at !== selectedFeedback.created_at 
                                                                ? new Date(selectedFeedback.updated_at).toLocaleString() 
                                                                : ""}
                                                        </span>
                                                    </div>
                                                    <p className="mt-2 text-sm text-slate-300 whitespace-pre-wrap">{selectedFeedback.admin_response}</p>
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                    <div className="space-y-3 border-t border-[#2c426e] pt-3">
                                        <div className="flex items-center gap-3">
                                            <div className="flex-1">
                                                <label className="text-xs font-medium text-slate-400">Status</label>
                                                <select
                                                    value={selectedFeedback.status}
                                                    onChange={(e) => {
                                                        const updated = { ...selectedFeedback, status: e.target.value as ProductFeedbackStatus };
                                                        setSelectedFeedback(updated);
                                                    }}
                                                    className="mt-1 h-9 w-full rounded-lg border border-[#2c426e] bg-[#0b1834] px-2 text-sm text-slate-100"
                                                >
                                                    {Object.entries(STATUS_LABELS).map(([value, label]) => (
                                                        <option key={value} value={value}>
                                                            {label}
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>
                                        </div>
                                        <div>
                                            <label className="text-xs font-medium text-slate-400">Reply to customer</label>
                                            <textarea
                                                value={adminResponse}
                                                onChange={(e) => setAdminResponse(e.target.value)}
                                                rows={3}
                                                placeholder="Write your response..."
                                                className="mt-1 w-full rounded-lg border border-[#2c426e] bg-[#0b1834] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500"
                                            />
                                        </div>
                                        <button
                                            onClick={() => handleUpdateStatus(selectedFeedback.status)}
                                            disabled={updateFeedbackMutation.isPending}
                                            className="w-full rounded-lg bg-blue-600 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                                        >
                                            {updateFeedbackMutation.isPending ? (
                                                <span className="flex items-center justify-center gap-2">
                                                    <Loader2 className="h-4 w-4 animate-spin" /> Saving...
                                                </span>
                                            ) : (
                                                "Send Response"
                                            )}
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <div className="py-12 text-center text-slate-400">
                                    Select feedback to view details
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {activeTab === "support" && (
                    <div className="grid gap-6 lg:grid-cols-3">
                        <div className="lg:col-span-2 space-y-4">
                            <div className="flex flex-wrap gap-2">
                                <select
                                    value={supportStatusFilter}
                                    onChange={(e) => setSupportStatusFilter(e.target.value)}
                                    className="h-10 rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100"
                                >
                                    <option value="ALL">All Statuses</option>
                                    <option value="NEW">New</option>
                                    <option value="ACKNOWLEDGED">Acknowledged</option>
                                    <option value="IN_PROGRESS">In Progress</option>
                                    <option value="RESOLVED">Resolved</option>
                                </select>
                            </div>

                            {supportFeedbacksQuery.isLoading ? (
                                <div className="flex justify-center py-12">
                                    <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
                                </div>
                            ) : supportFeedbacksQuery.data?.results.length === 0 ? (
                                <div className="rounded-xl border border-[#2c426e] bg-[#111f3d] p-8 text-center text-slate-400">
                                    No support feedback found
                                </div>
                            ) : (
                                <div className="space-y-3">
                                    {supportFeedbacksQuery.data?.results.map((fb) => (
                                        <div
                                            key={fb.id}
                                            onClick={() => setSelectedSupportFeedback(fb as SupportExperienceFeedbackDetail)}
                                            className={cn(
                                                "cursor-pointer rounded-lg border bg-[#0b1834] p-4 transition-colors",
                                                selectedSupportFeedback?.id === fb.id
                                                    ? "border-blue-500"
                                                    : "border-[#2c426e] hover:border-[#4c6fb3]"
                                            )}
                                        >
                                            <div className="flex items-center justify-between">
                                                <div className="flex items-center gap-2">
                                                    <div className="flex">
                                                        {Array.from({ length: 5 }).map((_, i) => (
                                                            <Star
                                                                key={i}
                                                                className={cn(
                                                                    "h-4 w-4",
                                                                    i < fb.rating ? "fill-yellow-400 text-yellow-400" : "text-slate-600"
                                                                )}
                                                            />
                                                        ))}
                                                    </div>
                                                    <span className="text-sm text-slate-100">{fb.user_name}</span>
                                                    <span className={cn("rounded-full border px-2 py-0.5 text-xs", SUPPORT_STATUS_COLORS[fb.status])}>
                                                        {SUPPORT_STATUS_LABELS[fb.status]}
                                                    </span>
                                                </div>
                                                <span className="text-xs text-slate-500">{new Date(fb.created_at).toLocaleDateString()}</span>
                                            </div>
                                            {fb.order_name && (
                                                <p className="mt-2 text-xs text-slate-400">
                                                    <ShoppingBag className="inline h-3 w-3 mr-1" />
                                                    {fb.order_name}
                                                </p>
                                            )}
                                            {fb.went_well && (
                                                <p className="mt-2 text-sm text-slate-300 line-clamp-2">
                                                    <span className="text-green-400">What went well:</span> {fb.went_well}
                                                </p>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        <div className="rounded-xl border border-[#2c426e] bg-[#111f3d] p-4">
                            {selectedSupportFeedback ? (
                                <div className="flex h-full flex-col">
                                    <div className="flex items-center justify-between border-b border-[#2c426e] pb-3">
                                        <div>
                                            <h3 className="font-semibold text-slate-100">Feedback from {selectedSupportFeedback.user_name}</h3>
                                            <p className="text-xs text-slate-400">
                                                {new Date(selectedSupportFeedback.created_at).toLocaleString()}
                                            </p>
                                        </div>
                                        <button onClick={() => setSelectedSupportFeedback(null)} className="text-slate-400 hover:text-slate-200">
                                            <X size={18} />
                                        </button>
                                    </div>

                                    <div className="flex-1 space-y-4 overflow-y-auto py-4">
                                        <div className="flex gap-3">
                                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600">
                                                <User size={16} className="text-white" />
                                            </div>
                                            <div className="flex-1 rounded-lg rounded-tl-none border border-[#2c426e] bg-[#0b1834] p-3">
                                                <div className="flex items-center gap-2">
                                                    <span className="text-sm font-medium text-slate-100">Customer</span>
                                                    <div className="flex">
                                                        {Array.from({ length: 5 }).map((_, i) => (
                                                            <Star
                                                                key={i}
                                                                className={cn(
                                                                    "h-3 w-3",
                                                                    i < selectedSupportFeedback.rating ? "fill-yellow-400 text-yellow-400" : "text-slate-600"
                                                                )}
                                                            />
                                                        ))}
                                                    </div>
                                                </div>
                                                {selectedSupportFeedback.order_name && (
                                                    <p className="mt-2 text-xs text-slate-400">
                                                        <ShoppingBag className="inline h-3 w-3 mr-1" />
                                                        {selectedSupportFeedback.order_name}
                                                    </p>
                                                )}
                                                {selectedSupportFeedback.went_well && (
                                                    <div className="mt-2">
                                                        <p className="text-xs font-medium text-green-400">What went well:</p>
                                                        <p className="mt-1 text-sm text-slate-300 whitespace-pre-wrap">{selectedSupportFeedback.went_well}</p>
                                                    </div>
                                                )}
                                                {selectedSupportFeedback.could_improve && (
                                                    <div className="mt-2">
                                                        <p className="text-xs font-medium text-amber-400">What could be improved:</p>
                                                        <p className="mt-1 text-sm text-slate-300 whitespace-pre-wrap">{selectedSupportFeedback.could_improve}</p>
                                                    </div>
                                                )}
                                                {selectedSupportFeedback.additional_comments && (
                                                    <div className="mt-2">
                                                        <p className="text-xs font-medium text-slate-400">Additional comments:</p>
                                                        <p className="mt-1 text-sm text-slate-300 whitespace-pre-wrap">{selectedSupportFeedback.additional_comments}</p>
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        {selectedSupportDetailQuery.data?.notes?.map((note) => (
                                            <div key={note.id} className="flex gap-3">
                                                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-green-600">
                                                    <Send size={14} className="text-white" />
                                                </div>
                                                <div className="flex-1 rounded-lg rounded-tl-none border border-[#2c426e] bg-[#0d2440] p-3">
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-sm font-medium text-green-400">{note.author_name}</span>
                                                        <span className="text-xs text-slate-500">
                                                            {new Date(note.created_at).toLocaleString()}
                                                        </span>
                                                    </div>
                                                    <p className="mt-2 text-sm text-slate-300 whitespace-pre-wrap">{note.content}</p>
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    <div className="space-y-3 border-t border-[#2c426e] pt-3">
                                        <div>
                                            <label className="text-xs font-medium text-slate-400">Status</label>
                                            <select
                                                value={selectedSupportFeedback.status}
                                                onChange={(e) => handleUpdateSupportStatus(e.target.value as SupportFeedbackStatus)}
                                                className="mt-1 h-9 w-full rounded-lg border border-[#2c426e] bg-[#0b1834] px-2 text-sm text-slate-100"
                                            >
                                                {Object.entries(SUPPORT_STATUS_LABELS).map(([value, label]) => (
                                                    <option key={value} value={value}>
                                                        {label}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                        <div>
                                            <label className="text-xs font-medium text-slate-400">Internal Note</label>
                                            <textarea
                                                value={supportNoteText}
                                                onChange={(e) => setSupportNoteText(e.target.value)}
                                                rows={3}
                                                placeholder="Add an internal note..."
                                                className="mt-1 w-full rounded-lg border border-[#2c426e] bg-[#0b1834] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500"
                                            />
                                        </div>
                                        <button
                                            onClick={handleAddSupportNote}
                                            disabled={addSupportNoteMutation.isPending || !supportNoteText.trim()}
                                            className="w-full rounded-lg bg-green-600 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-60"
                                        >
                                            {addSupportNoteMutation.isPending ? (
                                                <span className="flex items-center justify-center gap-2">
                                                    <Loader2 className="h-4 w-4 animate-spin" /> Adding...
                                                </span>
                                            ) : (
                                                "Add Internal Note"
                                            )}
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <div className="py-12 text-center text-slate-400">
                                    Select feedback to view details
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {activeTab === "analytics" && (
                    <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
                        <div className="rounded-xl border border-[#2c426e] bg-[#111f3d] p-6">
                            <p className="text-sm text-slate-400">Total Product Feedback</p>
                            <p className="mt-2 text-3xl font-bold text-slate-100">
                                {analyticsQuery.data?.total_product_feedback || 0}
                            </p>
                        </div>
                        <div className="rounded-xl border border-[#2c426e] bg-[#111f3d] p-6">
                            <p className="text-sm text-slate-400">Total Support Feedback</p>
                            <p className="mt-2 text-3xl font-bold text-slate-100">
                                {analyticsQuery.data?.total_support_feedback || 0}
                            </p>
                        </div>
                        <div className="rounded-xl border border-[#2c426e] bg-[#111f3d] p-6">
                            <p className="text-sm text-slate-400">Avg Support Rating</p>
                            <p className="mt-2 text-3xl font-bold text-slate-100">
                                {analyticsQuery.data?.avg_support_rating?.toFixed(1) || "0.0"}
                            </p>
                        </div>
                        <div className="rounded-xl border border-[#2c426e] bg-[#111f3d] p-6">
                            <p className="text-sm text-slate-400">Support Ratings</p>
                            <div className="mt-2 space-y-1">
                                {[5, 4, 3, 2, 1].map((star) => (
                                    <div key={star} className="flex items-center gap-2">
                                        <span className="w-3 text-xs text-slate-400">{star}</span>
                                        <Star className="h-3 w-3 text-yellow-400" />
                                        <div className="flex-1 rounded bg-[#2c426e]">
                                            <div
                                                className="h-2 rounded bg-yellow-500"
                                                style={{
                                                    width: `${
                                                        ((analyticsQuery.data?.support_feedback_by_rating?.[star.toString()] || 0) /
                                                            (analyticsQuery.data?.total_support_feedback || 1)) *
                                                        100
                                                    }%`,
                                                }}
                                            />
                                        </div>
                                        <span className="w-6 text-xs text-slate-400">
                                            {analyticsQuery.data?.support_feedback_by_rating?.[star.toString()] || 0}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </DashboardLayout>
    );
}
