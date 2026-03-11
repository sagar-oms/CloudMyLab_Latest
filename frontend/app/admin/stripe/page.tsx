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
                <section className="rounded-2xl border border-[#1f3158] bg-[#0c1836] p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                            <h1 className="text-4xl font-semibold text-slate-100">Stripe Reconciliation View</h1>
                            <p className="mt-1 text-sm text-slate-400">Compare Stripe webhook payloads with CloudMyLab internal records.</p>
                        </div>
                        <div className="flex items-center gap-2">
                            <label className="inline-flex items-center gap-2 rounded-xl border border-[#2f4778] bg-[#102245] px-3 py-2 text-sm text-slate-200">
                                <Filter size={14} />
                                <select
                                    value={statusFilter}
                                    onChange={(event) => setStatusFilter(event.target.value as "ALL" | "MATCHED" | "MISSING")}
                                    className="bg-transparent text-sm text-slate-100 outline-none"
                                >
                                    <option value="ALL" className="bg-[#0d1a37]">All</option>
                                    <option value="MATCHED" className="bg-[#0d1a37]">Matched</option>
                                    <option value="MISSING" className="bg-[#0d1a37]">Missing</option>
                                </select>
                            </label>
                            <button
                                type="button"
                                onClick={() => syncMutation.mutate()}
                                disabled={syncMutation.isPending}
                                className="inline-flex items-center gap-2 rounded-xl bg-[#2362ea] px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                {syncMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <RefreshCcw size={14} />}
                                Sync Database
                            </button>
                        </div>
                    </div>

                    {errorMessage && (
                        <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-sm text-rose-200">
                            {errorMessage}
                        </div>
                    )}
                </section>

                <section className="grid gap-3 lg:grid-cols-4">
                    <article className="rounded-2xl border border-[#22395f] bg-[#0c1a38] p-4 lg:col-span-2">
                        <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Daily Revenue (7 Days)</p>
                        <p className="mt-2 text-4xl font-semibold text-slate-100">
                            {summary ? formatUsd(summary.daily_revenue_7d_usd) : "$0.00"}
                        </p>
                    </article>
                    <article className="rounded-2xl border border-[#22395f] bg-[#0c1a38] p-4">
                        <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Matched Events</p>
                        <p className="mt-2 text-3xl font-semibold text-emerald-300">{summary?.matched_events ?? 0}</p>
                    </article>
                    <article className="rounded-2xl border border-[#22395f] bg-[#0c1a38] p-4">
                        <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Missing Events</p>
                        <p className="mt-2 text-3xl font-semibold text-amber-300">{summary?.missing_events ?? 0}</p>
                    </article>
                </section>

                <section className="rounded-2xl border border-[#1f3158] bg-[#0c1836] p-5">
                    <h2 className="text-2xl font-semibold text-slate-100">Payment Distribution</h2>
                    <p className="mt-1 text-sm text-slate-400">
                        Total events: {summary?.total_events ?? 0}
                    </p>
                    <div className="mt-4 grid gap-4 md:grid-cols-3">
                        {([
                            { key: "order", label: "Order Payments", color: "bg-[#2f72ff]", value: distribution?.order ?? 0 },
                            { key: "extension", label: "Extensions", color: "bg-[#24c29a]", value: distribution?.extension ?? 0 },
                            { key: "unknown", label: "Unknown Scope", color: "bg-[#f4b740]", value: distribution?.unknown ?? 0 },
                        ] as const).map((entry) => {
                            const percent = totalDistribution > 0 ? (entry.value / totalDistribution) * 100 : 0;
                            return (
                                <div key={entry.key} className="rounded-xl border border-[#203864] bg-[#0b1733] p-3">
                                    <div className="flex items-center justify-between text-sm text-slate-300">
                                        <span>{entry.label}</span>
                                        <span>{entry.value}</span>
                                    </div>
                                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#1a2b4e]">
                                        <div className={`h-full rounded-full ${entry.color}`} style={{ width: `${percent}%` }} />
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </section>

                <section className="rounded-2xl border border-[#1f3158] bg-[#0c1836] p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <h2 className="text-3xl font-semibold text-slate-100">Transaction Reconciliation</h2>
                        <div className="relative min-w-[240px]">
                            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={15} />
                            <input
                                type="search"
                                value={searchText}
                                onChange={(event) => setSearchText(event.target.value)}
                                placeholder="Search events, refs, customers..."
                                className="h-10 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] pl-9 pr-3 text-sm text-slate-100"
                            />
                        </div>
                    </div>

                    {reconciliationQuery.isLoading && (
                        <div className="mt-4 rounded-xl border border-[#2b416d] bg-[#102041] px-3 py-3 text-sm text-slate-300">
                            <Loader2 size={14} className="mr-2 inline animate-spin" /> Loading Stripe reconciliation...
                        </div>
                    )}

                    {reconciliationQuery.isError && (
                        <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-950/30 px-3 py-3 text-sm text-rose-200">
                            {extractApiErrorMessage(reconciliationQuery.error)}
                        </div>
                    )}

                    {!reconciliationQuery.isLoading && !reconciliationQuery.isError && (
                        <div className="mt-4 overflow-x-auto rounded-xl border border-[#203864]">
                            <table className="min-w-full divide-y divide-[#203864] text-sm">
                                <thead className="bg-[#0f2346] text-slate-300">
                                    <tr>
                                        <th className="w-[180px] max-w-[180px] px-3 py-3 text-left font-semibold">Reference ID</th>
                                        <th className="px-3 py-3 text-left font-semibold">Customer</th>
                                        <th className="px-3 py-3 text-left font-semibold">Lab</th>
                                        <th className="px-3 py-3 text-left font-semibold">Amount</th>
                                        <th className="px-3 py-3 text-left font-semibold">Stripe Status</th>
                                        <th className="px-3 py-3 text-left font-semibold">Reconcile</th>
                                        <th className="px-3 py-3 text-left font-semibold">Scope</th>
                                        <th className="px-3 py-3 text-left font-semibold">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[#1f3158] bg-[#0b1733] text-slate-200">
                                    {filteredRows.map((row) => (
                                        <tr key={row.stripe_event_id}>
                                            <td className="px-3 py-3">
                                                <p className="max-w-[160px] truncate font-mono text-xs text-slate-100" title={row.reference_id}>
                                                    {row.reference_id}
                                                </p>
                                                <p className="mt-1 text-xs text-slate-500">{formatDateTime(row.processed_at)}</p>
                                            </td>
                                            <td className="px-3 py-3">{row.customer_name}</td>
                                            <td className="px-3 py-3">{row.lab_name || "-"}</td>
                                            <td className="px-3 py-3">{formatUsd(row.amount_usd)}</td>
                                            <td className="px-3 py-3">
                                                <span className="rounded-full border border-[#2e4a7d] bg-[#112448] px-2 py-0.5 text-xs uppercase tracking-[0.08em] text-slate-200">
                                                    {row.status}
                                                </span>
                                            </td>
                                            <td className="px-3 py-3">
                                                {row.reconciliation_status === "MATCHED" ? (
                                                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/60 bg-emerald-950/40 px-2 py-0.5 text-xs font-semibold uppercase tracking-[0.08em] text-emerald-200">
                                                        <CheckCircle2 size={12} /> Matched
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/60 bg-amber-950/40 px-2 py-0.5 text-xs font-semibold uppercase tracking-[0.08em] text-amber-200">
                                                        <TriangleAlert size={12} /> Missing
                                                    </span>
                                                )}
                                            </td>
                                            <td className="px-3 py-3">{row.payment_scope}</td>
                                            <td className="px-3 py-3">
                                                <button
                                                    type="button"
                                                    onClick={() => setSelectedRow(row)}
                                                    className="inline-flex items-center gap-1 rounded-lg border border-[#2f5ca8] bg-[#123066] px-3 py-1.5 text-xs font-semibold text-slate-100 hover:border-[#4775c7]"
                                                >
                                                    <Braces size={13} />
                                                    Payload
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                    {filteredRows.length === 0 && (
                                        <tr>
                                            <td colSpan={8} className="px-3 py-8 text-center text-slate-400">
                                                No Stripe events match current filters.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    )}
                </section>

                {selectedRow && (
                    <div className="fixed inset-0 z-50">
                        <button
                            type="button"
                            aria-label="Close payload view"
                            onClick={() => setSelectedRow(null)}
                            className="absolute inset-0 bg-[#030814]/80 backdrop-blur-sm"
                        />
                        <section className="absolute left-1/2 top-1/2 w-[min(94vw,920px)] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl border border-[#2b416d] bg-[#0b1733] shadow-[0_35px_100px_-45px_rgba(0,0,0,0.95)]">
                            <header className="flex items-center justify-between border-b border-[#203864] px-4 py-3">
                                <div>
                                    <p className="text-lg font-semibold text-slate-100">Raw Stripe API Response Payload</p>
                                    <p className="text-xs text-slate-400">{selectedRow.stripe_event_id}</p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setSelectedRow(null)}
                                    className="rounded-lg border border-[#2f4778] bg-[#102245] p-2 text-slate-300 hover:text-white"
                                >
                                    <XCircle size={16} />
                                </button>
                            </header>
                            <pre className="max-h-[65vh] overflow-auto bg-[#07102a] p-4 text-sm text-emerald-300">
                                <code>{payloadPreview}</code>
                            </pre>
                        </section>
                    </div>
                )}
            </div>
        </DashboardLayout>
    );
}
