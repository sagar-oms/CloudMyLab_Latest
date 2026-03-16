"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Braces, CheckCircle2, Filter, Loader2, RefreshCcw, Search, TriangleAlert, XCircle } from "lucide-react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import api from "@/lib/api";
import { extractApiErrorMessage } from "@/lib/marketplace";

interface StripeReconciliationSummary {
    total_events: number;
    matched_events: number;
    missing_events: number;
    daily_revenue_7d_usd: string;
}

interface StripePaymentDistribution {
    order: number;
    extension: number;
    unknown: number;
}

interface StripeReconciliationRow {
    stripe_event_id: string;
    event_type: string;
    processed_at: string;
    reference_id: string;
    customer_name: string;
    lab_name: string;
    amount_usd: string;
    currency: string;
    status: string;
    reconciliation_status: "MATCHED" | "MISSING";
    payment_scope: "ORDER" | "EXTENSION" | "UNKNOWN";
    order_id: string;
    extension_id: string;
    raw_payload: Record<string, unknown>;
}

interface StripeReconciliationResponse {
    summary: StripeReconciliationSummary;
    payment_distribution: StripePaymentDistribution;
    rows: StripeReconciliationRow[];
}

function formatUsd(value: string): string {
    const parsed = Number.parseFloat(value);
    if (!Number.isFinite(parsed)) {
        return "$0.00";
    }
    return parsed.toLocaleString("en-US", {
        style: "currency",
        currency: "USD",
    });
}

function formatDateTime(value: string): string {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
        return "-";
    }
    return parsed.toLocaleString([], {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
}

export default function AdminStripeReconciliationPage() {
    const queryClient = useQueryClient();
    const [statusFilter, setStatusFilter] = useState<"ALL" | "MATCHED" | "MISSING">("ALL");
    const [searchText, setSearchText] = useState("");
    const [selectedRow, setSelectedRow] = useState<StripeReconciliationRow | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const reconciliationQuery = useQuery({
        queryKey: ["admin", "stripe", "reconciliation"],
        queryFn: async () => {
            const response = await api.get<StripeReconciliationResponse>("/api/v1/admin/stripe/reconciliation");
            return response.data;
        },
    });

    const syncMutation = useMutation({
        mutationFn: async () => {
            const response = await api.post("/api/v1/admin/stripe/reconciliation/sync", {});
            return response.data;
        },
        onSuccess: async () => {
            setErrorMessage(null);
            await queryClient.invalidateQueries({ queryKey: ["admin", "stripe", "reconciliation"] });
        },
        onError: (error) => {
            setErrorMessage(extractApiErrorMessage(error));
        },
    });

    const rows = useMemo(
        () => reconciliationQuery.data?.rows ?? [],
        [reconciliationQuery.data?.rows]
    );
    const summary = reconciliationQuery.data?.summary;
    const distribution = reconciliationQuery.data?.payment_distribution;
    const totalDistribution = (distribution?.order ?? 0) + (distribution?.extension ?? 0) + (distribution?.unknown ?? 0);

    const filteredRows = useMemo(() => {
        const normalizedNeedle = searchText.trim().toLowerCase();
        return rows.filter((row) => {
            if (statusFilter !== "ALL" && row.reconciliation_status !== statusFilter) {
                return false;
            }
            if (!normalizedNeedle) {
                return true;
            }
            const haystack = [
                row.stripe_event_id,
                row.reference_id,
                row.customer_name,
                row.lab_name,
                row.event_type,
                row.order_id,
                row.extension_id,
            ]
                .join(" ")
                .toLowerCase();
            return haystack.includes(normalizedNeedle);
        });
    }, [rows, searchText, statusFilter]);

    const payloadPreview = selectedRow ? JSON.stringify(selectedRow.raw_payload, null, 2) : "";

    return (
        <DashboardLayout role="ADMIN">
            <div className="mx-auto w-full max-w-7xl space-y-6">
                {/* Header card */}
                <section className="rounded-2xl border border-gray-100 bg-white shadow-sm p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                            <h1 className="text-2xl font-semibold text-gray-900">Stripe Reconciliation View</h1>
                            <p className="mt-1 text-sm text-gray-500">Compare Stripe webhook payloads with CloudMyLab internal records.</p>
                        </div>
                        <div className="flex items-center gap-2">
                            <label className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
                                <Filter size={14} className="text-gray-400" />
                                <select
                                    value={statusFilter}
                                    onChange={(event) => setStatusFilter(event.target.value as "ALL" | "MATCHED" | "MISSING")}
                                    className="bg-transparent text-sm text-gray-900 outline-none"
                                >
                                    <option value="ALL">All</option>
                                    <option value="MATCHED">Matched</option>
                                    <option value="MISSING">Missing</option>
                                </select>
                            </label>
                            <button
                                type="button"
                                onClick={() => syncMutation.mutate()}
                                disabled={syncMutation.isPending}
                                className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg px-4 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-60 transition-colors"
                            >
                                {syncMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <RefreshCcw size={14} />}
                                Sync Database
                            </button>
                        </div>
                    </div>

                    {errorMessage && (
                        <div className="mt-4 border border-red-200 bg-red-50 text-red-700 rounded-lg px-4 py-3 text-sm">
                            {errorMessage}
                        </div>
                    )}
                </section>

                {/* Summary stat cards */}
                <section className="grid gap-3 lg:grid-cols-4">
                    <article className="rounded-2xl border border-gray-100 bg-white shadow-sm p-4 lg:col-span-2">
                        <p className="text-xs uppercase tracking-wide text-gray-400">Daily Revenue (7 Days)</p>
                        <p className="mt-2 text-4xl font-semibold text-gray-900">
                            {summary ? formatUsd(summary.daily_revenue_7d_usd) : "$0.00"}
                        </p>
                    </article>
                    <article className="rounded-2xl border border-gray-100 bg-white shadow-sm p-4">
                        <p className="text-xs uppercase tracking-wide text-gray-400">Matched Events</p>
                        <p className="mt-2 text-3xl font-semibold text-emerald-600">{summary?.matched_events ?? 0}</p>
                    </article>
                    <article className="rounded-2xl border border-gray-100 bg-white shadow-sm p-4">
                        <p className="text-xs uppercase tracking-wide text-gray-400">Missing Events</p>
                        <p className="mt-2 text-3xl font-semibold text-amber-600">{summary?.missing_events ?? 0}</p>
                    </article>
                </section>

                {/* Payment Distribution */}
                <section className="rounded-2xl border border-gray-100 bg-white shadow-sm p-5">
                    <div className="flex items-center justify-between border-b border-gray-100 pb-4 mb-4">
                        <h2 className="text-base font-semibold text-gray-900">Payment Distribution</h2>
                        <span className="text-sm text-gray-500">Total events: {summary?.total_events ?? 0}</span>
                    </div>
                    <div className="grid gap-4 md:grid-cols-3">
                        {([
                            { key: "order", label: "Order Payments", color: "bg-indigo-500", value: distribution?.order ?? 0 },
                            { key: "extension", label: "Extensions", color: "bg-emerald-500", value: distribution?.extension ?? 0 },
                            { key: "unknown", label: "Unknown Scope", color: "bg-amber-400", value: distribution?.unknown ?? 0 },
                        ] as const).map((entry) => {
                            const percent = totalDistribution > 0 ? (entry.value / totalDistribution) * 100 : 0;
                            return (
                                <div key={entry.key} className="rounded-xl border border-gray-100 bg-gray-50 p-3">
                                    <div className="flex items-center justify-between text-sm text-gray-700">
                                        <span>{entry.label}</span>
                                        <span className="font-semibold">{entry.value}</span>
                                    </div>
                                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-gray-200">
                                        <div className={`h-full rounded-full ${entry.color}`} style={{ width: `${percent}%` }} />
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </section>

                {/* Transaction table */}
                <section className="rounded-2xl border border-gray-100 bg-white shadow-sm p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                        <h2 className="text-base font-semibold text-gray-900">Transaction Reconciliation</h2>
                        <div className="relative min-w-[240px]">
                            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={15} />
                            <input
                                type="search"
                                value={searchText}
                                onChange={(event) => setSearchText(event.target.value)}
                                placeholder="Search events, refs, customers..."
                                className="h-9 w-full rounded-xl border border-gray-200 bg-gray-50 pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                            />
                        </div>
                    </div>

                    {reconciliationQuery.isLoading && (
                        <div className="rounded-lg border border-gray-100 bg-gray-50 px-4 py-3 text-sm text-gray-500">
                            <Loader2 size={14} className="mr-2 inline animate-spin" /> Loading Stripe reconciliation...
                        </div>
                    )}

                    {reconciliationQuery.isError && (
                        <div className="border border-red-200 bg-red-50 text-red-700 rounded-lg px-4 py-3 text-sm">
                            {extractApiErrorMessage(reconciliationQuery.error)}
                        </div>
                    )}

                    {!reconciliationQuery.isLoading && !reconciliationQuery.isError && (
                        <div className="overflow-x-auto rounded-xl border border-gray-100">
                            <table className="min-w-full divide-y divide-gray-50 text-sm">
                                <thead>
                                    <tr className="border-b border-gray-50">
                                        <th className="w-[180px] max-w-[180px] px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Reference ID</th>
                                        <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Customer</th>
                                        <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Lab</th>
                                        <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Amount</th>
                                        <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Stripe Status</th>
                                        <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Reconcile</th>
                                        <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Scope</th>
                                        <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-50">
                                    {filteredRows.map((row) => (
                                        <tr key={row.stripe_event_id} className="hover:bg-gray-50 transition-colors">
                                            <td className="px-5 py-3.5 text-sm text-gray-700">
                                                <p className="max-w-[160px] truncate font-mono text-xs text-gray-900" title={row.reference_id}>
                                                    {row.reference_id}
                                                </p>
                                                <p className="mt-1 text-xs text-gray-400">{formatDateTime(row.processed_at)}</p>
                                            </td>
                                            <td className="px-5 py-3.5 text-sm text-gray-700">{row.customer_name}</td>
                                            <td className="px-5 py-3.5 text-sm text-gray-700">{row.lab_name || "-"}</td>
                                            <td className="px-5 py-3.5 text-sm text-gray-700">{formatUsd(row.amount_usd)}</td>
                                            <td className="px-5 py-3.5 text-sm text-gray-700">
                                                <span className="rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-xs uppercase tracking-wide text-gray-700">
                                                    {row.status}
                                                </span>
                                            </td>
                                            <td className="px-5 py-3.5 text-sm text-gray-700">
                                                {row.reconciliation_status === "MATCHED" ? (
                                                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-emerald-700">
                                                        <CheckCircle2 size={12} /> Matched
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-amber-700">
                                                        <TriangleAlert size={12} /> Missing
                                                    </span>
                                                )}
                                            </td>
                                            <td className="px-5 py-3.5 text-sm text-gray-700">{row.payment_scope}</td>
                                            <td className="px-5 py-3.5 text-sm text-gray-700">
                                                <button
                                                    type="button"
                                                    onClick={() => setSelectedRow(row)}
                                                    className="inline-flex items-center gap-1 rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 transition-colors"
                                                >
                                                    <Braces size={13} />
                                                    Payload
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                    {filteredRows.length === 0 && (
                                        <tr>
                                            <td colSpan={8} className="px-5 py-8 text-center text-gray-400">
                                                No Stripe events match current filters.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    )}
                </section>

                {/* Payload modal */}
                {selectedRow && (
                    <div className="fixed inset-0 z-50">
                        <button
                            type="button"
                            aria-label="Close payload view"
                            onClick={() => setSelectedRow(null)}
                            className="absolute inset-0 bg-black/40 backdrop-blur-sm"
                        />
                        <section className="absolute left-1/2 top-1/2 w-[min(94vw,920px)] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
                            <header className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
                                <div>
                                    <p className="text-base font-semibold text-gray-900">Raw Stripe API Response Payload</p>
                                    <p className="text-xs text-gray-400">{selectedRow.stripe_event_id}</p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setSelectedRow(null)}
                                    className="rounded-xl border border-gray-200 bg-gray-50 p-2 text-gray-500 hover:text-gray-900 transition-colors"
                                >
                                    <XCircle size={16} />
                                </button>
                            </header>
                            <pre className="max-h-[65vh] overflow-auto bg-gray-50 p-4 text-sm text-gray-700">
                                <code>{payloadPreview}</code>
                            </pre>
                        </section>
                    </div>
                )}
            </div>
        </DashboardLayout>
    );
}
