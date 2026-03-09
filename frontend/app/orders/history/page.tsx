"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
    CalendarRange,
    ChevronLeft,
    ChevronRight,
    Download,
    Filter,
    FlaskConical,
    LoaderCircle,
    Search,
} from "lucide-react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import api from "@/lib/api";
import { extractApiErrorMessage } from "@/lib/marketplace";
import { cn } from "@/lib/utils";

interface PaginatedResponse<T> {
    count: number;
    next: string | null;
    previous: string | null;
    results: T[];
}

interface OrderHistoryEntry {
    id: string;
    state: string;
    total_amount_usd: string;
    created_at: string;
    updated_at: string;
    primary_product_id: string | null;
    primary_product_name: string | null;
    start_time: string | null;
    lab_start_time: string | null;
    lab_end_time: string | null;
    duration_days: number | null;
    provisioning_scheduled_at: string | null;
    provisioning_started_at: string | null;
    last_extended_at: string | null;
    total_extended_days: number;
}

type TimeFilter = "all" | "30d" | "365d";

const ACTIVE_STATES = new Set(["ACTIVE", "EXTENDED"]);
const COMPLETED_STATES = new Set(["DESTROYED"]);
const FAILED_STATES = new Set(["FAILED", "QA_FAILED", "CANCELLED"]);
const IN_PROGRESS_STATES = new Set([
    "PENDING_PAYMENT",
    "PAYMENT_CONFIRMED",
    "PROVISIONING_SCHEDULED",
    "PROVISIONING",
    "PROVISIONING_COMPLETE",
    "SUPPORT_QA",
    "READY_FOR_DELIVERY",
]);
const STATUS_OPTIONS = [
    "PENDING_PAYMENT",
    "PAYMENT_CONFIRMED",
    "PROVISIONING_SCHEDULED",
    "PROVISIONING",
    "PROVISIONING_COMPLETE",
    "SUPPORT_QA",
    "READY_FOR_DELIVERY",
    "ACTIVE",
    "EXTENDED",
    "DESTROYED",
    "FAILED",
    "QA_FAILED",
    "CANCELLED",
];

function parseAmount(value: string): number {
    const amount = Number.parseFloat(value);
    return Number.isNaN(amount) ? 0 : amount;
}

function formatAmount(value: string): string {
    return `$${parseAmount(value).toFixed(2)}`;
}

function formatDate(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return "-";
    }
    return date.toLocaleDateString([], {
        month: "short",
        day: "numeric",
        year: "numeric",
    });
}

function formatDateTime(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return "-";
    }
    return date.toLocaleString([], {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
}

function normalizeState(state: string): string {
    return state.replace(/_/g, " ");
}

function orderCode(id: string): string {
    return `#CM-${id.replace(/-/g, "").slice(0, 5).toUpperCase()}`;
}

function csvEscape(value: string): string {
    const escaped = value.replaceAll("\"", "\"\"");
    return `"${escaped}"`;
}

function statusClasses(state: string): string {
    if (ACTIVE_STATES.has(state)) {
        return "border-emerald-500/35 bg-emerald-500/15 text-emerald-300";
    }
    if (FAILED_STATES.has(state)) {
        return "border-rose-500/35 bg-rose-500/15 text-rose-300";
    }
    if (IN_PROGRESS_STATES.has(state)) {
        return "border-blue-500/35 bg-blue-500/15 text-blue-200";
    }
    return "border-slate-500/30 bg-slate-500/10 text-slate-300";
}

function lifecycleAccentClasses(state: string): { activeDot: string; activeLine: string; label: string } {
    if (FAILED_STATES.has(state)) {
        return {
            activeDot: "border-rose-300/90 bg-rose-400 shadow-[0_0_18px_-7px_rgba(251,113,133,1)]",
            activeLine: "bg-rose-400/80",
            label: "text-rose-200",
        };
    }
    if (ACTIVE_STATES.has(state) || COMPLETED_STATES.has(state)) {
        return {
            activeDot: "border-emerald-200/90 bg-emerald-400 shadow-[0_0_18px_-7px_rgba(52,211,153,1)]",
            activeLine: "bg-emerald-400/75",
            label: "text-emerald-200",
        };
    }
    return {
        activeDot: "border-sky-200/90 bg-sky-400 shadow-[0_0_18px_-7px_rgba(56,189,248,1)]",
        activeLine: "bg-sky-400/70",
        label: "text-sky-200",
    };
}

function hasProvisioned(order: OrderHistoryEntry): boolean {
    if (order.provisioning_started_at) {
        return true;
    }
    return !["PENDING_PAYMENT", "PAYMENT_CONFIRMED", "PROVISIONING_SCHEDULED"].includes(order.state);
}

function hasLabStarted(order: OrderHistoryEntry): boolean {
    if (order.lab_start_time) {
        const start = new Date(order.lab_start_time);
        if (!Number.isNaN(start.getTime()) && start <= new Date()) {
            return true;
        }
    }
    return ACTIVE_STATES.has(order.state) || COMPLETED_STATES.has(order.state) || FAILED_STATES.has(order.state);
}

function hasLabEnded(order: OrderHistoryEntry): boolean {
    if (order.lab_end_time) {
        const end = new Date(order.lab_end_time);
        if (!Number.isNaN(end.getTime()) && end <= new Date()) {
            return true;
        }
    }
    return COMPLETED_STATES.has(order.state) || FAILED_STATES.has(order.state);
}

function formatLifecycleTime(value: string | null): string {
    if (!value) {
        return "--";
    }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return "--";
    }
    return date.toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
}

function resolveDateFrom(range: TimeFilter): string | null {
    if (range === "all") {
        return null;
    }
    const windowMs = range === "30d" ? 30 * 24 * 60 * 60 * 1000 : 365 * 24 * 60 * 60 * 1000;
    const boundary = new Date(Date.now() - windowMs);
    return boundary.toISOString().slice(0, 10);
}

export default function OrderHistoryPage() {
    const [hasToken, setHasToken] = useState(false);
    const [timeFilter, setTimeFilter] = useState<TimeFilter>("all");
    const [searchTerm, setSearchTerm] = useState("");
    const [statusFilter, setStatusFilter] = useState("all");
    const [rowsPerPage, setRowsPerPage] = useState(10);
    const [currentPage, setCurrentPage] = useState(1);
    const [isExporting, setIsExporting] = useState(false);
    const [exportError, setExportError] = useState<string | null>(null);

    useEffect(() => {
        setHasToken(Boolean(localStorage.getItem("access_token")));
    }, []);

    const dateFrom = resolveDateFrom(timeFilter);

    const ordersQuery = useQuery({
        queryKey: ["customer", "orders", "history", currentPage, rowsPerPage, searchTerm, statusFilter, dateFrom],
        enabled: hasToken,
        queryFn: async () => {
            const response = await api.get<PaginatedResponse<OrderHistoryEntry>>("/api/v1/orders", {
                params: {
                    page: currentPage,
                    per_page: rowsPerPage,
                    search: searchTerm || undefined,
                    state: statusFilter !== "all" ? statusFilter : undefined,
                    date_from: dateFrom || undefined,
                },
            });
            return response.data;
        },
    });

    const orders = useMemo(() => ordersQuery.data?.results ?? [], [ordersQuery.data?.results]);
    const totalCount = ordersQuery.data?.count ?? 0;
    const totalPages = Math.max(1, Math.ceil(totalCount / rowsPerPage));
    const page = Math.min(currentPage, totalPages);

    useEffect(() => {
        setCurrentPage(1);
    }, [searchTerm, statusFilter, timeFilter, rowsPerPage]);

    useEffect(() => {
        if (currentPage > totalPages) {
            setCurrentPage(totalPages);
        }
    }, [currentPage, totalPages]);

    const summary = useMemo(() => {
        return {
            totalSpentUsd: orders.reduce((sum, order) => sum + parseAmount(order.total_amount_usd), 0),
            activeSubscriptions: orders.filter((order) => ACTIVE_STATES.has(order.state)).length,
            completedOrders: orders.filter((order) => COMPLETED_STATES.has(order.state)).length,
        };
    }, [orders]);

    async function exportCsv(): Promise<void> {
        if (!hasToken || isExporting) {
            return;
        }
        setIsExporting(true);
        setExportError(null);
        try {
            const collected: OrderHistoryEntry[] = [];
            let nextPage = 1;
            let hasMore = true;
            while (hasMore) {
                const response = await api.get<PaginatedResponse<OrderHistoryEntry>>("/api/v1/orders", {
                    params: {
                        page: nextPage,
                        per_page: 100,
                        search: searchTerm || undefined,
                        state: statusFilter !== "all" ? statusFilter : undefined,
                        date_from: dateFrom || undefined,
                    },
                });
                collected.push(...response.data.results);
                hasMore = Boolean(response.data.next);
                nextPage += 1;
            }

            if (collected.length === 0) {
                setExportError("No rows available for export with current filters.");
                return;
            }

            const header = [
                "order_id",
                "date",
                "product_name",
                "status",
                "provisioning_started_at",
                "lab_start_time",
                "lab_end_time",
                "last_extended_at",
                "total_amount_usd",
            ];
            const lines = collected.map((order) =>
                [
                    csvEscape(orderCode(order.id)),
                    csvEscape(formatDate(order.created_at)),
                    csvEscape(order.primary_product_name ?? "Lab Order"),
                    csvEscape(normalizeState(order.state)),
                    csvEscape(order.provisioning_started_at ? formatDateTime(order.provisioning_started_at) : "-"),
                    csvEscape(order.lab_start_time ? formatDateTime(order.lab_start_time) : "-"),
                    csvEscape(order.lab_end_time ? formatDateTime(order.lab_end_time) : "-"),
                    csvEscape(order.last_extended_at ? formatDateTime(order.last_extended_at) : "-"),
                    parseAmount(order.total_amount_usd).toFixed(2),
                ].join(",")
            );
            const csv = [header.join(","), ...lines].join("\n");
            const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement("a");
            anchor.href = url;
            anchor.download = "order-history.csv";
            document.body.append(anchor);
            anchor.click();
            anchor.remove();
            URL.revokeObjectURL(url);
        } catch (error) {
            setExportError(extractApiErrorMessage(error));
        } finally {
            setIsExporting(false);
        }
    }

    return (
        <DashboardLayout role="CUSTOMER">
            <div className="mx-auto w-full max-w-[1640px] space-y-5">
                {!hasToken && (
                    <section className="rounded-3xl border border-[#2b3a63] bg-[#0c1832] p-6 text-slate-300">
                        Sign in to view your order history.
                        <Link
                            href="/auth/login"
                            className="ml-3 inline-flex rounded-xl bg-[#225fe8] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#1d54d0]"
                        >
                            Open Login
                        </Link>
                    </section>
                )}

                <section className="rounded-3xl border border-[#20345f] bg-[#08162f]/95 p-5">
                    <div className="flex flex-wrap items-start justify-between gap-5">
                        <div>
                            <h2 className="text-4xl font-semibold tracking-tight text-slate-100">Order History</h2>
                            <p className="mt-1.5 text-base text-slate-400">
                                Manage your lab access subscriptions and one-time payments.
                            </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            <div className="inline-flex rounded-2xl border border-[#2a406d] bg-[#122241] p-1">
                                {[
                                    { value: "all", label: "All Time" },
                                    { value: "30d", label: "Last 30 Days" },
                                    { value: "365d", label: "Past Year" },
                                ].map((option) => (
                                    <button
                                        key={option.value}
                                        type="button"
                                        onClick={() => setTimeFilter(option.value as TimeFilter)}
                                        className={cn(
                                            "rounded-xl px-3 py-1.5 text-xs font-semibold transition",
                                            timeFilter === option.value
                                                ? "bg-[#2f4f8d] text-white"
                                                : "text-slate-300 hover:text-white"
                                        )}
                                    >
                                        {option.label}
                                    </button>
                                ))}
                            </div>

                            <button
                                type="button"
                                onClick={() => void exportCsv()}
                                disabled={totalCount === 0 || isExporting}
                                className="inline-flex items-center gap-2 rounded-xl border border-[#28406d] bg-[#101e3c] px-4 py-2 text-xs font-semibold text-slate-200 transition hover:border-[#3760a8] disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                {isExporting ? <LoaderCircle size={15} className="animate-spin" /> : <Download size={15} />}
                                {isExporting ? "Exporting..." : "Export"}
                            </button>
                        </div>
                    </div>

                    {exportError && (
                        <div className="mt-3 rounded-xl border border-rose-500/35 bg-rose-950/30 px-3 py-2 text-sm text-rose-200">
                            {exportError}
                        </div>
                    )}

                    <div className="mt-4 grid gap-3 md:grid-cols-[1fr_220px]">
                        <label className="relative">
                            <Search size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-500" />
                            <input
                                value={searchTerm}
                                onChange={(event) => setSearchTerm(event.target.value)}
                                placeholder="Search orders, products, or amounts..."
                                className="h-11 w-full rounded-2xl border border-[#24375f] bg-[#0d1b38] pl-11 pr-4 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#2a6cff]/50"
                            />
                        </label>

                        <label className="relative">
                            <Filter size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-500" />
                            <select
                                value={statusFilter}
                                onChange={(event) => setStatusFilter(event.target.value)}
                                className="h-11 w-full appearance-none rounded-2xl border border-[#24375f] bg-[#0d1b38] pl-10 pr-4 text-sm font-medium text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#2a6cff]/50"
                            >
                                <option value="all">All statuses</option>
                                {STATUS_OPTIONS.map((state) => (
                                    <option key={state} value={state}>
                                        {normalizeState(state)}
                                    </option>
                                ))}
                            </select>
                        </label>
                    </div>

                    <div className="mt-4 overflow-hidden rounded-3xl border border-[#1f3158] bg-[#0a162f]">
                        <div className="overflow-x-auto">
                            <table className="min-w-[1420px] w-full">
                                <colgroup>
                                    <col style={{ width: "12%" }} />
                                    <col style={{ width: "11%" }} />
                                    <col style={{ width: "23%" }} />
                                    <col style={{ width: "13%" }} />
                                    <col style={{ width: "26%" }} />
                                    <col style={{ width: "9%" }} />
                                    <col style={{ width: "6%" }} />
                                </colgroup>
                                <thead className="bg-[#13233f] text-left text-[11px] font-bold uppercase tracking-[0.13em] text-slate-400">
                                    <tr>
                                        <th className="px-4 py-3">Order ID</th>
                                        <th className="px-4 py-3">Date</th>
                                        <th className="px-4 py-3">Product Name</th>
                                        <th className="px-4 py-3">Status</th>
                                        <th className="px-4 py-3">Lifecycle</th>
                                        <th className="px-4 py-3">Amount</th>
                                        <th className="px-4 py-3 text-right">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[#1f3158]">
                                    {ordersQuery.isLoading && (
                                        <tr>
                                            <td colSpan={7} className="px-4 py-7 text-sm text-slate-300">
                                                <LoaderCircle size={16} className="mr-2 inline animate-spin" />
                                                Loading orders...
                                            </td>
                                        </tr>
                                    )}

                                    {ordersQuery.isError && !ordersQuery.isLoading && (
                                        <tr>
                                            <td colSpan={7} className="px-4 py-7 text-sm text-rose-300">
                                                Could not load order history. Please refresh.
                                            </td>
                                        </tr>
                                    )}

                                    {!ordersQuery.isLoading && !ordersQuery.isError && orders.length === 0 && (
                                        <tr>
                                            <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-300">
                                                No orders match the selected filters.
                                            </td>
                                        </tr>
                                    )}

                                    {orders.map((order) => {
                                        const accent = lifecycleAccentClasses(order.state);
                                        const stageStatus = [
                                            hasProvisioned(order),
                                            hasLabStarted(order),
                                            hasLabEnded(order),
                                        ];
                                        const stages = [
                                            {
                                                label: "Provisioned",
                                                stamp: order.provisioning_started_at ?? order.provisioning_scheduled_at,
                                            },
                                            {
                                                label: "Lab Started",
                                                stamp: order.lab_start_time,
                                            },
                                            {
                                                label: "Lab Ended",
                                                stamp: order.lab_end_time,
                                            },
                                        ];

                                        return (
                                            <tr key={order.id} className="text-sm text-slate-100">
                                                <td className="px-4 py-4 font-semibold text-slate-200">{orderCode(order.id)}</td>
                                                <td className="px-4 py-4 text-sm text-slate-300">{formatDate(order.created_at)}</td>
                                                <td className="px-4 py-4">
                                                <div className="flex items-center gap-3">
                                                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#2b4272] bg-[#10244a] text-[#67a2ff]">
                                                        <FlaskConical size={14} />
                                                    </span>
                                                    <div>
                                                        <p className="font-semibold text-slate-100">{order.primary_product_name ?? "Lab Order"}</p>
                                                        <p className="text-[11px] text-slate-400">
                                                            {order.start_time ? `Start ${formatDate(order.start_time)}` : "Start date pending"}
                                                        </p>
                                                    </div>
                                                </div>
                                                </td>
                                                <td className="px-4 py-4">
                                                <span
                                                    className={cn(
                                                        "inline-flex rounded-full border px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.09em]",
                                                        statusClasses(order.state)
                                                    )}
                                                >
                                                    {normalizeState(order.state)}
                                                </span>
                                                </td>
                                                <td className="px-4 py-4">
                                                    <div className="min-w-[320px] space-y-2">
                                                        <div className="relative grid grid-cols-3 gap-3">
                                                            <div className="absolute left-[10%] right-[10%] top-1/2 h-px -translate-y-1/2 bg-[#2c4067]" />
                                                            <div className={cn("absolute left-[10%] top-1/2 h-px -translate-y-1/2", stageStatus[0] ? accent.activeLine : "bg-transparent", stageStatus[1] ? "right-1/2" : "right-[66%]")} />
                                                            <div className={cn("absolute right-[10%] top-1/2 h-px -translate-y-1/2", stageStatus[1] ? accent.activeLine : "bg-transparent", stageStatus[2] ? "left-1/2" : "left-[66%]")} />
                                                            {stages.map((stage, index) => (
                                                                <div key={stage.label} className="relative text-center">
                                                                    <div className="flex justify-center">
                                                                        <span
                                                                            className={cn(
                                                                                "h-4 w-4 rounded-full border border-[#41567f] bg-[#223a60]",
                                                                                stageStatus[index] && accent.activeDot
                                                                            )}
                                                                        />
                                                                    </div>
                                                                    <p className={cn("mt-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-400", stageStatus[index] && accent.label)}>
                                                                        {stage.label}
                                                                    </p>
                                                                    <p className="mt-0.5 text-[10px] text-slate-500">{formatLifecycleTime(stage.stamp)}</p>
                                                                </div>
                                                            ))}
                                                        </div>
                                                        {order.last_extended_at && (
                                                            <p className="text-[11px] text-emerald-300">
                                                                Extended {formatLifecycleTime(order.last_extended_at)}
                                                                {order.total_extended_days > 0
                                                                    ? ` (+${order.total_extended_days} day${order.total_extended_days === 1 ? "" : "s"})`
                                                                    : ""}
                                                            </p>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="px-4 py-4 text-2xl font-semibold tracking-tight">{formatAmount(order.total_amount_usd)}</td>
                                                <td className="px-4 py-4 text-right">
                                                    <Link
                                                        href={`/orders/${order.id}`}
                                                        className="inline-flex items-center rounded-xl border border-[#2a406d] bg-[#0f1c38] px-3 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-[#3a63ac] hover:text-white"
                                                    >
                                                        Open
                                                    </Link>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#1f3158] px-4 py-3 text-sm text-slate-300">
                            <div className="flex items-center gap-3">
                                <span>Rows per page:</span>
                                <select
                                    value={rowsPerPage}
                                    onChange={(event) => setRowsPerPage(Number.parseInt(event.target.value, 10))}
                                    className="rounded-lg border border-[#2a406d] bg-[#0f1c38] px-2 py-1 text-xs text-slate-100"
                                >
                                    <option value={10}>10</option>
                                    <option value={20}>20</option>
                                    <option value={50}>50</option>
                                </select>
                                <span>
                                    Showing {totalCount === 0 ? 0 : (page - 1) * rowsPerPage + 1}-
                                    {Math.min(page * rowsPerPage, totalCount)} of {totalCount} results
                                </span>
                            </div>

                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => setCurrentPage((value) => Math.max(1, value - 1))}
                                    disabled={page <= 1}
                                    className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#2a406d] bg-[#0f1c38] text-slate-200 transition hover:border-[#3a63ac] disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                    <ChevronLeft size={16} />
                                </button>
                                <span className="text-xs uppercase tracking-[0.1em] text-slate-400">
                                    Page {page} / {totalPages}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setCurrentPage((value) => Math.min(totalPages, value + 1))}
                                    disabled={page >= totalPages}
                                    className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#2a406d] bg-[#0f1c38] text-slate-200 transition hover:border-[#3a63ac] disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                    <ChevronRight size={16} />
                                </button>
                            </div>
                        </div>
                    </div>
                </section>

                <section className="grid gap-4 xl:grid-cols-3">
                    <article className="rounded-3xl border border-[#1f3158] bg-[#0a152f] p-5">
                        <p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">Total Spent</p>
                        <p className="mt-2 text-4xl font-semibold tracking-tight text-slate-100">${summary.totalSpentUsd.toFixed(2)}</p>
                        <p className="mt-1.5 text-sm text-emerald-300">Current page subtotal.</p>
                    </article>

                    <article className="rounded-3xl border border-[#1f3158] bg-[#0a152f] p-5">
                        <p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">Active Subscriptions</p>
                        <p className="mt-2 text-4xl font-semibold tracking-tight text-slate-100">{summary.activeSubscriptions}</p>
                        <p className="mt-1.5 text-sm text-slate-300">Active/extended orders on this page.</p>
                    </article>

                    <article className="rounded-3xl border border-[#1f3158] bg-[#0a152f] p-5">
                        <p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">Completed Orders</p>
                        <p className="mt-2 text-4xl font-semibold tracking-tight text-slate-100">{summary.completedOrders}</p>
                        <p className="mt-1.5 text-sm text-slate-300">Completed orders on this page.</p>
                    </article>
                </section>

                <section className="rounded-3xl border border-[#1f3158] bg-[#0a152f] p-5 text-sm text-slate-300">
                    <p className="inline-flex items-center gap-2 font-semibold text-slate-100">
                        <CalendarRange size={16} className="text-[#6fa1ff]" />
                        Notes
                    </p>
                    <p className="mt-2">
                        Order History is sourced from <code>/api/v1/orders</code> with server-side search, state, date, and pagination filters.
                    </p>
                </section>
            </div>
        </DashboardLayout>
    );
}
