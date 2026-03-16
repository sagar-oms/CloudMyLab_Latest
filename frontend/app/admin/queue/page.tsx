"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import {
    ChevronLeft,
    ChevronRight,
    Circle,
    Filter,
    Loader2,
    RefreshCcw,
    Search,
    ShieldCheck,
    Timer,
    TrendingUp,
} from "lucide-react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { StatusBadge } from "@/components/ui/StatusBadge";
import api from "@/lib/api";
import { formatOrderRef } from "@/lib/orderRef";
import { AuthUser, isStaffRole } from "@/lib/types";
import { cn } from "@/lib/utils";

interface PaginatedResponse<T> {
    count: number;
    next: string | null;
    previous: string | null;
    results: T[];
}

interface QueueProgress {
    total_required: number;
    passed_required: number;
    failed_required: number;
    all_required_passed: boolean;
}

interface QueueCustomer {
    id: string;
    email: string;
    first_name: string;
    last_name: string;
}

interface QueueOrder {
    id: string;
    state: string;
    customer: QueueCustomer;
    created_at: string;
    updated_at: string;
    qa_progress: QueueProgress;
    can_deliver: boolean;
}

interface AdminOrderDetailItem {
    product_name: string;
}

interface AdminOrderQAItem {
    status: string;
    failure_reason: string;
}

interface AdminOrderStateHistory {
    to_state: string;
    notes: string;
    created_at: string;
}

interface AdminOrderAWXJob {
    awx_job_id: number;
    job_type: string;
    status: string;
    failure_step: string;
    error_message: string;
    completed_at: string | null;
    launched_at: string;
}

interface AdminOrderDetail {
    items: AdminOrderDetailItem[];
    qa_items: AdminOrderQAItem[];
    qa_progress: QueueProgress;
    state_history: AdminOrderStateHistory[];
    awx_jobs: AdminOrderAWXJob[];
}

interface IntegrationsStatusResponse {
    scheduler: {
        provisioning_lead_time_minutes: number;
        booking_horizon_days: number;
    };
}

const OPEN_QUEUE_STATES = new Set(["SUPPORT_QA", "READY_FOR_DELIVERY", "QA_FAILED", "DESTROY_FAILED"]);
const STATE_FILTERS = [
    "ALL",
    "SUPPORT_QA",
    "READY_FOR_DELIVERY",
    "QA_FAILED",
    "DESTROY_FAILED",
    "PROVISIONING",
    "FAILED",
];
const LIFECYCLE_LANES = [
    {
        key: "commerce",
        label: "Commerce & Provisioning",
        nodes: [
            { id: "payment_pending", label: "Payment Pending" },
            { id: "payment_confirmed", label: "Payment Confirmed" },
            { id: "provisioning_scheduled", label: "Provisioning Scheduled" },
            { id: "provisioning", label: "Provisioning" },
            { id: "provisioning_complete", label: "Provisioning Complete" },
        ],
    },
    {
        key: "ops",
        label: "QA & Runtime",
        nodes: [
            { id: "support_qa", label: "Support QA" },
            { id: "ready_delivery", label: "Ready For Delivery" },
            { id: "active", label: "Lab Active" },
            { id: "extended", label: "Lab Extended" },
            { id: "destroyed", label: "Lab Ended" },
            { id: "failed_cancelled", label: "Failed / Cancelled" },
        ],
    },
] as const;

const FLOW_NODE_ORDER = LIFECYCLE_LANES.flatMap((lane) => lane.nodes.map((node) => node.id));
const FLOW_NODE_INDEX: Record<string, number> = Object.fromEntries(
    FLOW_NODE_ORDER.map((nodeId, index) => [nodeId, index])
);

const STATE_DICTIONARY: Record<string, { nodeId: string; opsNote: string }> = {
    PENDING_PAYMENT: {
        nodeId: "payment_pending",
        opsNote: "Awaiting successful Stripe payment signal.",
    },
    PAYMENT_CONFIRMED: {
        nodeId: "payment_confirmed",
        opsNote: "Payment was confirmed; scheduler handoff pending.",
    },
    PROVISIONING_SCHEDULED: {
        nodeId: "provisioning_scheduled",
        opsNote: "Queued for AWX launch at scheduled trigger window.",
    },
    PROVISIONING: {
        nodeId: "provisioning",
        opsNote: "AWX workflow is currently running provisioning tasks.",
    },
    PROVISIONING_COMPLETE: {
        nodeId: "provisioning_complete",
        opsNote: "Provisioning callback completed successfully.",
    },
    SUPPORT_QA: {
        nodeId: "support_qa",
        opsNote: "Support validation checks are in progress.",
    },
    QA_FAILED: {
        nodeId: "support_qa",
        opsNote: "A required QA checklist item failed and needs resolution.",
    },
    READY_FOR_DELIVERY: {
        nodeId: "ready_delivery",
        opsNote: "Required QA checks passed; order can be delivered.",
    },
    ACTIVE: {
        nodeId: "active",
        opsNote: "Order delivered to customer and lab is active.",
    },
    EXTENDED: {
        nodeId: "extended",
        opsNote: "Lab runtime was extended after successful extension payment.",
    },
    DESTROYED: {
        nodeId: "destroyed",
        opsNote: "Lab runtime ended and resources were deprovisioned.",
    },
    FAILED: {
        nodeId: "failed_cancelled",
        opsNote: "Provisioning failed; inspect AWX/API diagnostics for root cause.",
    },
    DESTROY_FAILED: {
        nodeId: "failed_cancelled",
        opsNote: "Destroy retried to max attempts and stopped; manual teardown intervention required.",
    },
    CANCELLED: {
        nodeId: "failed_cancelled",
        opsNote: "Order was cancelled by staff/system workflow.",
    },
};

function loadAuthSnapshot(): { token: string | null; user: AuthUser | null } {
    if (typeof window === "undefined") {
        return { token: null, user: null };
    }

    const token = localStorage.getItem("access_token");
    const rawUser = localStorage.getItem("user");
    if (!rawUser) {
        return { token, user: null };
    }

    try {
        return { token, user: JSON.parse(rawUser) as AuthUser };
    } catch {
        return { token, user: null };
    }
}

function minutesSince(isoDate: string): number {
    const parsed = new Date(isoDate);
    if (Number.isNaN(parsed.getTime())) {
        return 0;
    }
    const diff = Date.now() - parsed.getTime();
    return Math.max(0, Math.round(diff / (1000 * 60)));
}

function formatInState(isoDate: string): string {
    const minutes = minutesSince(isoDate);
    if (minutes < 60) {
        return `${minutes}m`;
    }
    const hours = Math.floor(minutes / 60);
    if (hours < 24) {
        return `${hours}h`;
    }
    const days = Math.floor(hours / 24);
    return `${days}d`;
}

function customerName(customer: QueueCustomer): string {
    const full = `${customer.first_name} ${customer.last_name}`.trim();
    return full || customer.email;
}

function qaPercent(progress: QueueProgress): number {
    if (progress.total_required <= 0) {
        return 0;
    }
    return Math.round((progress.passed_required / progress.total_required) * 100);
}

function qaText(progress: QueueProgress): string {
    if (progress.total_required <= 0) {
        return "No checklist";
    }
    if (progress.failed_required > 0) {
        return `${progress.failed_required}/${progress.total_required} failures`;
    }
    return `${progress.passed_required}/${progress.total_required} verified`;
}

function badgeVariantForState(state: string): "primary" | "success" | "error" | "warning" | "default" {
    if (state === "SUPPORT_QA") {
        return "primary";
    }
    if (state === "READY_FOR_DELIVERY") {
        return "success";
    }
    if (state === "QA_FAILED" || state === "FAILED" || state === "DESTROY_FAILED") {
        return "error";
    }
    if (state === "PROVISIONING") {
        return "warning";
    }
    return "default";
}

function lifecycleStageIndex(state: string): number {
    const nodeId = STATE_DICTIONARY[state]?.nodeId ?? "payment_pending";
    return FLOW_NODE_INDEX[nodeId] ?? 0;
}

function lifecycleTone(state: string): { activeDot: string; activeLine: string; label: string } {
    if (state === "QA_FAILED" || state === "FAILED" || state === "DESTROY_FAILED" || state === "CANCELLED") {
        return {
            activeDot: "border-red-300 bg-red-400 shadow-[0_0_14px_-6px_rgba(251,113,133,1)]",
            activeLine: "bg-red-300",
            label: "text-red-600",
        };
    }
    if (state === "READY_FOR_DELIVERY" || state === "ACTIVE" || state === "EXTENDED" || state === "DESTROYED") {
        return {
            activeDot: "border-emerald-300 bg-emerald-400 shadow-[0_0_14px_-6px_rgba(52,211,153,1)]",
            activeLine: "bg-emerald-300",
            label: "text-emerald-700",
        };
    }
    return {
        activeDot: "border-sky-300 bg-sky-400 shadow-[0_0_14px_-6px_rgba(56,189,248,1)]",
        activeLine: "bg-sky-300",
        label: "text-sky-600",
    };
}

function latestStateNote(detail: AdminOrderDetail | undefined, state: string): string | null {
    if (!detail?.state_history?.length) {
        return null;
    }
    const history = [...detail.state_history].reverse();
    const hit = history.find((entry) => entry.to_state === state && entry.notes?.trim());
    return hit?.notes?.trim() || null;
}

function deriveIssueReason(order: QueueOrder, detail: AdminOrderDetail | undefined): string | null {
    if (!detail) {
        return null;
    }
    if (order.state === "QA_FAILED") {
        const failedItem = detail.qa_items.find((item) => item.status === "FAILED" && item.failure_reason?.trim());
        if (failedItem) {
            return `QA failure: ${failedItem.failure_reason.trim()}`;
        }
        return "QA failure recorded; review checklist for blocking item.";
    }
    if (order.state === "FAILED") {
        const failedJob = detail.awx_jobs.find((job) => job.status.toUpperCase() === "FAILURE");
        if (failedJob) {
            const step = failedJob.failure_step?.trim() || "unknown_step";
            const message = failedJob.error_message?.trim() || "No AWX error message provided.";
            return `AWX ${step}: ${message}`;
        }
        return "Provisioning failed; AWX failure detail not found in current snapshot.";
    }
    if (order.state === "DESTROY_FAILED") {
        const failedDestroyJob = detail.awx_jobs.find(
            (job) => job.job_type === "destroy" && job.status.toUpperCase() === "FAILURE"
        );
        if (failedDestroyJob) {
            const step = failedDestroyJob.failure_step?.trim() || "unknown_step";
            const message = failedDestroyJob.error_message?.trim() || "No destroy error message provided.";
            return `Destroy ${step}: ${message}`;
        }
        return "Destroy retries exhausted; investigate teardown dependencies and relaunch manually.";
    }
    if (order.state === "CANCELLED") {
        const note = latestStateNote(detail, "CANCELLED");
        return note ? `Cancelled: ${note}` : "Order cancelled by support/admin workflow.";
    }
    return null;
}

function deriveOpsNote(order: QueueOrder, detail: AdminOrderDetail | undefined): string {
    const qaProgress = detail?.qa_progress;
    if (order.state === "SUPPORT_QA" && qaProgress && qaProgress.total_required > 0) {
        return `Checklist progress ${qaProgress.passed_required}/${qaProgress.total_required} required items verified.`;
    }
    return STATE_DICTIONARY[order.state]?.opsNote || "Lifecycle state observed; additional diagnostics pending.";
}

function productTag(productName: string): string {
    const normalized = productName.toLowerCase();
    if (normalized.includes("enterprise") || normalized.includes("ccie")) {
        return "Premium Support";
    }
    if (normalized.includes("aws") || normalized.includes("azure")) {
        return "Cloud Lab";
    }
    return "Standard Tier";
}

export default function SupportQueuePage() {
    const [authReady, setAuthReady] = useState(false);
    const [hasToken, setHasToken] = useState(false);
    const [isStaff, setIsStaff] = useState(false);
    const [stateFilter, setStateFilter] = useState("ALL");
    const [searchTerm, setSearchTerm] = useState("");
    const [page, setPage] = useState(1);
    const perPage = 10;

    useEffect(() => {
        const { token, user } = loadAuthSnapshot();
        setHasToken(Boolean(token));
        setIsStaff(Boolean(user && isStaffRole(user.role)));
        setAuthReady(true);
    }, []);

    const queueQuery = useQuery({
        queryKey: ["admin", "queue", stateFilter, page, perPage],
        enabled: authReady && hasToken && isStaff,
        queryFn: async () => {
            const response = await api.get<PaginatedResponse<QueueOrder>>("/api/v1/admin/orders/queue", {
                params: { state: stateFilter, page, per_page: perPage },
            });
            return response.data;
        },
        refetchInterval: 60_000,
    });

    const openQueueQuery = useQuery({
        queryKey: ["admin", "queue", "open", "snapshot"],
        enabled: authReady && hasToken && isStaff,
        queryFn: async () => {
            const response = await api.get<PaginatedResponse<QueueOrder>>("/api/v1/admin/orders/queue", {
                params: { state: "ALL", page: 1, per_page: 100 },
            });
            return response.data;
        },
        refetchInterval: 60_000,
    });

    const integrationsQuery = useQuery({
        queryKey: ["integrations", "status", "ops-queue"],
        queryFn: async () => {
            const response = await api.get<IntegrationsStatusResponse>("/api/v1/integrations/status");
            return response.data;
        },
    });

    const rows = useMemo(() => queueQuery.data?.results ?? [], [queueQuery.data?.results]);
    const detailQueries = useQueries({
        queries: rows.map((order) => ({
            queryKey: ["admin", "order-detail", order.id],
            queryFn: async () => {
                const response = await api.get<AdminOrderDetail>(`/api/v1/admin/orders/${order.id}`);
                return response.data;
            },
            enabled: authReady && hasToken && isStaff,
            staleTime: 60_000,
        })),
    });

    const productByOrderId = useMemo(() => {
        const mapped = new Map<string, string>();
        rows.forEach((order, index) => {
            const product = detailQueries[index]?.data?.items?.[0]?.product_name;
            if (product) {
                mapped.set(order.id, product);
            }
        });
        return mapped;
    }, [rows, detailQueries]);

    const opsInsightByOrderId = useMemo(() => {
        const mapped = new Map<string, { issueReason: string | null; opsNote: string }>();
        rows.forEach((order, index) => {
            const detail = detailQueries[index]?.data;
            mapped.set(order.id, {
                issueReason: deriveIssueReason(order, detail),
                opsNote: deriveOpsNote(order, detail),
            });
        });
        return mapped;
    }, [rows, detailQueries]);

    const filteredRows = useMemo(() => {
        const normalized = searchTerm.trim().toLowerCase();
        if (!normalized) {
            return rows;
        }

        return rows.filter((order) => {
            const name = customerName(order.customer).toLowerCase();
            const email = order.customer.email.toLowerCase();
            const orderRef = formatOrderRef(order.id).toLowerCase();
            const product = (productByOrderId.get(order.id) ?? "").toLowerCase();
            return name.includes(normalized) || email.includes(normalized) || orderRef.includes(normalized) || product.includes(normalized);
        });
    }, [rows, searchTerm, productByOrderId]);

    const metricRows = useMemo(() => openQueueQuery.data?.results ?? [], [openQueueQuery.data?.results]);
    const queueLoad = openQueueQuery.data?.count ?? filteredRows.length;
    const openRows = metricRows.filter((row) => OPEN_QUEUE_STATES.has(row.state));
    const openCount = openRows.length;

    const avgQaMinutes = openRows.length > 0
        ? Math.round(openRows.reduce((sum, row) => sum + minutesSince(row.updated_at), 0) / openRows.length)
        : 0;

    const failedRows = openRows.filter((row) => row.state === "QA_FAILED");
    const mttrMinutes = failedRows.length > 0
        ? Math.round(failedRows.reduce((sum, row) => sum + minutesSince(row.updated_at), 0) / failedRows.length)
        : 0;

    const readyRows = openRows.filter((row) => row.state === "READY_FOR_DELIVERY").length;
    const successRate = openRows.length > 0 ? Number(((readyRows / openRows.length) * 100).toFixed(1)) : 0;

    const totalPages = Math.max(1, Math.ceil((queueQuery.data?.count ?? 0) / perPage));
    useEffect(() => {
        if (page > totalPages) {
            setPage(totalPages);
        }
    }, [page, totalPages]);

    useEffect(() => {
        setPage(1);
    }, [stateFilter]);

    const pageWindow = useMemo(() => {
        const windowValues = [page - 1, page, page + 1].filter((value) => value >= 1 && value <= totalPages);
        return Array.from(new Set(windowValues));
    }, [page, totalPages]);

    if (!authReady) {
        return (
            <DashboardLayout role="L1_SUPPORT">
                <div className="mx-auto max-w-7xl rounded-xl border border-gray-200 bg-white px-6 py-8 text-center text-sm text-gray-500">
                    Initializing staff session...
                </div>
            </DashboardLayout>
        );
    }

    if (!hasToken) {
        return (
            <DashboardLayout role="L1_SUPPORT">
                <div className="mx-auto max-w-7xl rounded-xl border border-gray-200 bg-white px-6 py-8 text-center text-sm text-gray-500">
                    <p className="text-sm">You are not signed in. Use staff login to access support operations.</p>
                    <Link href="/auth/staff-login" className="mt-3 inline-flex rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 py-2 text-sm font-semibold text-white transition">
                        Go To Staff Login
                    </Link>
                </div>
            </DashboardLayout>
        );
    }

    if (!isStaff) {
        return (
            <DashboardLayout role="L1_SUPPORT">
                <div className="mx-auto max-w-7xl rounded-xl border border-red-200 bg-red-50 px-6 py-8 text-center text-sm text-red-700">
                    This account is not permitted for staff operations. Sign in with a support/admin account.
                </div>
            </DashboardLayout>
        );
    }

    return (
        <DashboardLayout role="L1_SUPPORT">
            <div className="mx-auto flex w-full max-w-[1640px] flex-col gap-5">
                {/* Page header */}
                <div className="space-y-1">
                    <h1 className="text-2xl font-semibold text-gray-900">Support Operations Queue</h1>
                    <p className="text-sm text-gray-500">Monitor and action provisioning, QA, and delivery workflows.</p>
                </div>

                {/* Toolbar */}
                <div className="rounded-xl border border-gray-100 bg-white px-5 py-4 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                            <span className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                                <Circle size={8} className="fill-emerald-500 text-emerald-500" />
                                {openCount} Open Queue
                            </span>
                            <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-indigo-700">
                                Lead Time: {integrationsQuery.data?.scheduler.provisioning_lead_time_minutes ?? "--"}m
                            </span>
                            <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-indigo-700">
                                Booking Window: {integrationsQuery.data?.scheduler.booking_horizon_days ?? "--"}d
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                                Auto-refresh: 60s
                            </span>
                        </div>
                        <div className="flex items-center gap-2">
                            <div className="relative min-w-[220px]">
                                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                                <input
                                    type="text"
                                    value={searchTerm}
                                    onChange={(event) => setSearchTerm(event.target.value)}
                                    placeholder="Search orders, customers..."
                                    className="h-10 w-full rounded-xl border border-gray-200 bg-gray-50 pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                />
                            </div>
                            <button
                                type="button"
                                onClick={() => {
                                    void queueQuery.refetch();
                                    void openQueueQuery.refetch();
                                    void integrationsQuery.refetch();
                                }}
                                className="inline-flex h-10 items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 text-sm font-semibold text-gray-700 transition hover:bg-gray-50"
                            >
                                <RefreshCcw size={15} className={cn((queueQuery.isFetching || openQueueQuery.isFetching) && "animate-spin")} />
                                Refresh
                            </button>
                        </div>
                    </div>
                </div>

                {/* Metric cards */}
                <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <article className="rounded-2xl border border-gray-100 bg-white shadow-sm p-4">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-gray-500">Queue Load</p>
                        <div className="mt-2 flex items-end justify-between">
                            <h2 className="text-3xl font-bold text-gray-900">{queueLoad}</h2>
                            <span className="text-sm text-gray-400">items</span>
                        </div>
                    </article>
                    <article className="rounded-2xl border border-gray-100 bg-white shadow-sm p-4">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-gray-500">Avg. QA Time</p>
                        <div className="mt-2 flex items-end justify-between">
                            <h2 className="text-3xl font-bold text-gray-900">{avgQaMinutes}</h2>
                            <span className="text-sm text-gray-400">mins</span>
                        </div>
                    </article>
                    <article className="rounded-2xl border border-gray-100 bg-white shadow-sm p-4">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-gray-500">Success Rate</p>
                        <div className="mt-2 flex items-end justify-between">
                            <h2 className="text-3xl font-bold text-gray-900">{successRate}</h2>
                            <span className="text-sm text-gray-400">%</span>
                        </div>
                        <p className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                            <TrendingUp size={13} />
                            Target
                        </p>
                    </article>
                    <article className="rounded-2xl border border-gray-100 bg-white shadow-sm p-4">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-gray-500">MTTR</p>
                        <div className="mt-2 flex items-end justify-between">
                            <h2 className="text-3xl font-bold text-gray-900">{mttrMinutes}</h2>
                            <span className="text-sm text-gray-400">mins</span>
                        </div>
                        <p className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-gray-400">
                            <Timer size={13} />
                            Live estimate
                        </p>
                    </article>
                </section>

                {/* Queue table */}
                <section className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-4 py-3">
                        <div className="flex items-center gap-2">
                            <Filter size={15} className="text-gray-400" />
                            <label htmlFor="state-filter" className="text-xs font-semibold uppercase tracking-[0.12em] text-gray-500">
                                State
                            </label>
                            <select
                                id="state-filter"
                                value={stateFilter}
                                onChange={(event) => setStateFilter(event.target.value)}
                                className="rounded-xl border border-gray-200 bg-gray-50 px-2 py-1 text-xs font-semibold text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                            >
                                {STATE_FILTERS.map((value) => (
                                    <option key={value} value={value}>
                                        {value.replace(/_/g, " ")}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <p className="text-xs text-gray-500">
                            Showing {filteredRows.length} of {queueQuery.data?.count ?? 0} entries
                        </p>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="min-w-[1520px] w-full">
                            <colgroup>
                                <col style={{ width: "10%" }} />
                                <col style={{ width: "17%" }} />
                                <col style={{ width: "15%" }} />
                                <col style={{ width: "10%" }} />
                                <col style={{ width: "30%" }} />
                                <col style={{ width: "11%" }} />
                                <col style={{ width: "7%" }} />
                            </colgroup>
                            <thead className="bg-gray-50">
                                <tr className="text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-gray-500">
                                    <th className="px-4 py-3">Order ID</th>
                                    <th className="px-4 py-3">Customer</th>
                                    <th className="px-4 py-3">Product</th>
                                    <th className="px-4 py-3">Current State</th>
                                    <th className="px-4 py-3">Lifecycle</th>
                                    <th className="px-4 py-3">QA Progress</th>
                                    <th className="px-4 py-3 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {queueQuery.isLoading && (
                                    <tr>
                                        <td colSpan={7} className="px-4 py-8 text-sm text-gray-500">
                                            <Loader2 className="mr-2 inline animate-spin" size={15} />
                                            Loading support queue...
                                        </td>
                                    </tr>
                                )}
                                {!queueQuery.isLoading && queueQuery.isError && (
                                    <tr>
                                        <td colSpan={7} className="px-4 py-8 text-sm text-red-600">
                                            Queue request failed. Please refresh and verify staff credentials.
                                        </td>
                                    </tr>
                                )}
                                {!queueQuery.isLoading && !queueQuery.isError && filteredRows.length === 0 && (
                                    <tr>
                                        <td colSpan={7} className="px-4 py-8 text-sm text-gray-500">
                                            No orders match the current filter.
                                        </td>
                                    </tr>
                                )}

                                {!queueQuery.isLoading && !queueQuery.isError && filteredRows.map((order) => {
                                    const qa = order.qa_progress;
                                    const productName = productByOrderId.get(order.id) ?? "Loading product...";
                                    const qaFailed = qa.failed_required > 0;
                                    const stageIndex = lifecycleStageIndex(order.state);
                                    const tone = lifecycleTone(order.state);
                                    const isFailureTerminal = order.state === "FAILED" || order.state === "DESTROY_FAILED" || order.state === "CANCELLED";
                                    const insight = opsInsightByOrderId.get(order.id);
                                    const actionLabel = order.can_deliver
                                        ? "Deliver"
                                        : order.state === "QA_FAILED" || order.state === "DESTROY_FAILED"
                                            ? "View Audit"
                                            : "Start QA";

                                    return (
                                        <tr key={order.id} className="group hover:bg-gray-50">
                                            <td className="px-4 py-3.5">
                                                <p className="font-mono text-sm font-semibold text-gray-700">{formatOrderRef(order.id)}</p>
                                            </td>
                                            <td className="px-4 py-3.5">
                                                <p className="text-base font-semibold tracking-tight text-gray-900">{customerName(order.customer)}</p>
                                                <p className="mt-1 inline-flex rounded-md bg-indigo-50 px-2 py-1 text-[11px] font-medium text-indigo-700">
                                                    {productTag(productName)}
                                                </p>
                                            </td>
                                            <td className="px-4 py-3.5 text-sm text-gray-700">
                                                {productName}
                                            </td>
                                            <td className="px-4 py-3.5">
                                                <StatusBadge status={order.state} variant={badgeVariantForState(order.state)} />
                                            </td>
                                            <td className="px-4 py-3.5">
                                                <div className="min-w-[430px] space-y-2.5">
                                                    {LIFECYCLE_LANES.map((lane) => (
                                                        <div key={lane.key}>
                                                            <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-gray-400">{lane.label}</p>
                                                            <div
                                                                className="relative grid gap-2"
                                                                style={{ gridTemplateColumns: `repeat(${lane.nodes.length}, minmax(0, 1fr))` }}
                                                            >
                                                            {lane.nodes.map((node, idx) => {
                                                                const absoluteIndex = FLOW_NODE_INDEX[node.id];
                                                                let complete = absoluteIndex < stageIndex;
                                                                const active = absoluteIndex === stageIndex;
                                                                if (isFailureTerminal && node.id === "destroyed") {
                                                                    complete = false;
                                                                }
                                                                if (!isFailureTerminal && order.state === "DESTROYED" && node.id === "failed_cancelled") {
                                                                    complete = false;
                                                                }
                                                                return (
                                                                    <div key={node.id} className="relative text-center">
                                                                        {idx < lane.nodes.length - 1 && (
                                                                            <span
                                                                                className={cn(
                                                                                    "absolute left-[57%] right-[-43%] top-[7px] h-px",
                                                                                    complete ? tone.activeLine : "bg-gray-200"
                                                                                )}
                                                                            />
                                                                        )}
                                                                        <div className="flex justify-center">
                                                                            <span
                                                                                className={cn(
                                                                                    "h-4 w-4 rounded-full border border-gray-200 bg-gray-100",
                                                                                    complete && "border-gray-400 bg-gray-300",
                                                                                    active && tone.activeDot
                                                                                )}
                                                                            />
                                                                        </div>
                                                                        <p className={cn("mt-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-gray-400", (complete || active) && tone.label)}>
                                                                            {node.label}
                                                                        </p>
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                        </div>
                                                    ))}
                                                    <p className={cn(
                                                        "text-[11px] font-semibold",
                                                        insight?.issueReason ? "text-red-600" : "text-gray-500"
                                                    )}>
                                                        {insight?.issueReason ? `Issue: ${insight.issueReason}` : `Ops note: ${insight?.opsNote ?? "No additional diagnostics available."}`}
                                                    </p>
                                                    <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-gray-400">
                                                        Current: {order.state.replaceAll("_", " ")} • In state: {formatInState(order.updated_at)}
                                                    </p>
                                                </div>
                                            </td>
                                            <td className="px-4 py-3.5">
                                                <div className="w-24 rounded-full border border-gray-200 bg-gray-100">
                                                    <div
                                                        className={cn(
                                                            "h-1.5 rounded-full",
                                                            qaFailed ? "bg-red-500" : "bg-emerald-500"
                                                        )}
                                                        style={{ width: `${qaPercent(qa)}%` }}
                                                    />
                                                </div>
                                                <p className={cn("mt-2 text-sm font-semibold", qaFailed ? "text-red-600" : "text-emerald-700")}>
                                                    {qaText(qa)}
                                                </p>
                                            </td>
                                            <td className="px-4 py-3.5 text-right">
                                                <Link
                                                    href={`/admin/orders/${order.id}`}
                                                    className={cn(
                                                        "inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                                                        order.can_deliver
                                                            ? "bg-indigo-600 text-white hover:bg-indigo-700"
                                                            : "border border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                                                    )}
                                                >
                                                    {actionLabel}
                                                    <ShieldCheck size={14} />
                                                </Link>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 px-4 py-3">
                        <p className="text-sm text-gray-500">
                            Page {page} of {totalPages}
                        </p>
                        <div className="flex items-center gap-1">
                            <button
                                type="button"
                                onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                                disabled={page <= 1}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-gray-200 bg-white text-gray-500 disabled:opacity-40 hover:bg-gray-50 transition"
                            >
                                <ChevronLeft size={15} />
                            </button>
                            {pageWindow.map((value) => (
                                <button
                                    key={value}
                                    type="button"
                                    onClick={() => setPage(value)}
                                    className={cn(
                                        "inline-flex h-8 min-w-8 items-center justify-center rounded-md border px-2 text-sm font-semibold transition",
                                        value === page
                                            ? "border-indigo-500 bg-indigo-600 text-white"
                                            : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                                    )}
                                >
                                    {value}
                                </button>
                            ))}
                            <button
                                type="button"
                                onClick={() => setPage((prev) => Math.min(totalPages, prev + 1))}
                                disabled={page >= totalPages}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-gray-200 bg-white text-gray-500 disabled:opacity-40 hover:bg-gray-50 transition"
                            >
                                <ChevronRight size={15} />
                            </button>
                        </div>
                    </div>
                </section>

                <footer className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs text-gray-400">
                    <div className="inline-flex items-center gap-2">
                        <Circle size={8} className="fill-indigo-500 text-indigo-500" />
                        Auto-refresh every 60s
                        <Circle size={8} className="fill-emerald-500 text-emerald-500" />
                        Queue health {Math.max(0, 100 - (failedRows.length * 8))}%
                    </div>
                    <p className="uppercase tracking-[0.14em] text-gray-400">Operations Monitoring</p>
                </footer>
            </div>
        </DashboardLayout>
    );
}
