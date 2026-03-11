"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, RefreshCcw } from "lucide-react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import api from "@/lib/api";
import { PaginatedResponse, Product, labelForProductType, packagePerDayValue, packagePriceForProduct } from "@/lib/marketplace";
import { cn } from "@/lib/utils";

interface AdminProductUpdatePayload {
    marketplace_status?: "LIVE" | "OFFLINE";
}

function avgPricePerDay(products: Product[]): string {
    if (products.length === 0) {
        return "$0.00";
    }
    const total = products.reduce((sum, product) => {
        const parsed = Number.parseFloat(product.per_day_cost_usd);
        return Number.isNaN(parsed) ? sum : sum + parsed;
    }, 0);
    return `$${(total / products.length).toFixed(2)}`;
}

function getErrorMessage(error: unknown): string {
    if (typeof error === "object" && error !== null) {
        const maybeResponse = (error as { response?: { data?: { detail?: string; message?: string } } }).response;
        return maybeResponse?.data?.detail || maybeResponse?.data?.message || "Request failed.";
    }
    return "Request failed.";
}

export default function AdminLabsInventoryPage() {
    const queryClient = useQueryClient();
    const [searchText, setSearchText] = useState("");
    const [statusFilter, setStatusFilter] = useState<"ALL" | "LIVE" | "OFFLINE">("ALL");
    const [feedback, setFeedback] = useState<string | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const productsQuery = useQuery({
        queryKey: ["admin", "labs", "inventory"],
        queryFn: async () => {
            const response = await api.get<PaginatedResponse<Product>>("/api/v1/admin/products", {
                params: { per_page: 500, page: 1 },
            });
            return response.data;
        },
    });

    const updateMutation = useMutation({
        mutationFn: async ({ productId, payload }: { productId: string; payload: AdminProductUpdatePayload }) => {
            const response = await api.patch<Product>(`/api/v1/admin/products/${productId}`, payload);
            return response.data;
        },
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ["admin", "labs", "inventory"] });
        },
    });

    const products = useMemo(() => productsQuery.data?.results ?? [], [productsQuery.data?.results]);

    const filtered = useMemo(() => {
        const needle = searchText.trim().toLowerCase();
        return products.filter((product) => {
            if (statusFilter !== "ALL" && product.marketplace_status !== statusFilter) {
                return false;
            }
            if (!needle) {
                return true;
            }
            const haystack = [
                product.name,
                product.lab_name,
                product.display_category,
                product.display_label,
                product.skill_level,
                product.product_type,
            ]
                .join(" ")
                .toLowerCase();
            return haystack.includes(needle);
        });
    }, [products, searchText, statusFilter]);

    const stats = useMemo(() => {
        const total = products.length;
        const live = products.filter((product) => product.marketplace_status === "LIVE").length;
        const offline = products.filter((product) => product.marketplace_status === "OFFLINE").length;
        return {
            total,
            live,
            offline,
            avgPricePerDay: avgPricePerDay(products),
        };
    }, [products]);

    async function toggleProductStatus(product: Product): Promise<void> {
        setFeedback(null);
        setErrorMessage(null);

        const nextStatus = product.marketplace_status === "LIVE" ? "OFFLINE" : "LIVE";
        try {
            await updateMutation.mutateAsync({
                productId: product.id,
                payload: { marketplace_status: nextStatus },
            });
            setFeedback(`${product.name} marked ${nextStatus}.`);
        } catch (error) {
            setErrorMessage(getErrorMessage(error));
        }
    }

    return (
        <DashboardLayout role="ADMIN">
            <div className="mx-auto w-full max-w-7xl space-y-6">
                <section className="rounded-2xl border border-[#1f3158] bg-[#0c1836] p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h1 className="text-3xl font-semibold text-slate-100">Lab Inventory & Marketplace Manager</h1>
                            <p className="mt-1 text-sm text-slate-400">Manage availability and storefront metadata for marketplace labs.</p>
                        </div>
                        <button
                            type="button"
                            onClick={() => productsQuery.refetch()}
                            className="inline-flex items-center gap-2 rounded-xl border border-[#33568f] bg-[#102246] px-3 py-2 text-sm font-semibold text-slate-100"
                        >
                            <RefreshCcw size={14} className={cn(productsQuery.isFetching && "animate-spin")} />
                            Refresh
                        </button>
                    </div>
                </section>

                <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <article className="rounded-2xl border border-[#22395f] bg-[#0c1a38] p-4">
                        <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Total Labs</p>
                        <p className="mt-2 text-3xl font-semibold text-slate-100">{stats.total}</p>
                    </article>
                    <article className="rounded-2xl border border-[#22395f] bg-[#0c1a38] p-4">
                        <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Live Products</p>
                        <p className="mt-2 text-3xl font-semibold text-emerald-300">{stats.live}</p>
                    </article>
                    <article className="rounded-2xl border border-[#22395f] bg-[#0c1a38] p-4">
                        <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Offline Labs</p>
                        <p className="mt-2 text-3xl font-semibold text-amber-300">{stats.offline}</p>
                    </article>
                    <article className="rounded-2xl border border-[#22395f] bg-[#0c1a38] p-4">
                        <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Avg. Price/Day</p>
                        <p className="mt-2 text-3xl font-semibold text-slate-100">{stats.avgPricePerDay}</p>
                    </article>
                </section>

                <section className="rounded-2xl border border-[#1f3158] bg-[#0c1836] p-5">
                    <div className="mb-4 flex flex-wrap items-center gap-2">
                        <input
                            type="search"
                            value={searchText}
                            onChange={(event) => setSearchText(event.target.value)}
                            placeholder="Search labs..."
                            className="h-11 flex-1 rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-primary/50"
                        />
                        <select
                            value={statusFilter}
                            onChange={(event) => setStatusFilter(event.target.value as "ALL" | "LIVE" | "OFFLINE")}
                            className="h-11 rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-primary/50"
                        >
                            <option value="ALL">All statuses</option>
                            <option value="LIVE">Live</option>
                            <option value="OFFLINE">Offline</option>
                        </select>
                    </div>

                    {feedback && (
                        <div className="mb-3 rounded-xl border border-emerald-500/40 bg-emerald-950/30 px-3 py-2 text-sm text-emerald-200">
                            {feedback}
                        </div>
                    )}

                    {errorMessage && (
                        <div className="mb-3 rounded-xl border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-sm text-rose-200">
                            {errorMessage}
                        </div>
                    )}

                    {productsQuery.isLoading ? (
                        <div className="rounded-xl border border-[#2b416d] bg-[#102041] px-3 py-3 text-sm text-slate-300">
                            <Loader2 size={14} className="mr-2 inline animate-spin" /> Loading labs...
                        </div>
                    ) : (
                        <div className="overflow-x-auto rounded-xl border border-[#203864]">
                            <table className="min-w-full divide-y divide-[#203864] text-sm">
                                <thead className="bg-[#0f2346] text-slate-300">
                                    <tr>
                                        <th className="px-3 py-3 text-left font-semibold">Lab</th>
                                        <th className="px-3 py-3 text-left font-semibold">Category</th>
                                        <th className="px-3 py-3 text-left font-semibold">Total Price</th>
                                        <th className="px-3 py-3 text-left font-semibold">Duration</th>
                                        <th className="px-3 py-3 text-left font-semibold">Status</th>
                                        <th className="px-3 py-3 text-left font-semibold">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[#1f3158] bg-[#0b1733] text-slate-200">
                                    {filtered.map((product) => {
                                        const isOffline = product.marketplace_status === "OFFLINE";
                                        return (
                                            <tr key={product.id}>
                                                <td className="px-3 py-3">
                                                    <p className="font-semibold text-slate-100">{product.name}</p>
                                                    <p className="text-xs text-slate-400">{product.lab_name}</p>
                                                </td>
                                                <td className="px-3 py-3">{product.display_category || labelForProductType(product.product_type)}</td>
                                                <td className="px-3 py-3">
                                                    <p>{packagePriceForProduct(product)}</p>
                                                    <p className="text-xs text-slate-400">
                                                        auto {`$${packagePerDayValue(product).toFixed(2)}`}/day
                                                    </p>
                                                </td>
                                                <td className="px-3 py-3">{product.default_duration_days} day(s)</td>
                                                <td className="px-3 py-3">
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleProductStatus(product)}
                                                        disabled={updateMutation.isPending}
                                                        className={cn(
                                                            "inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-[0.1em]",
                                                            isOffline
                                                                ? "border-amber-400/60 bg-amber-950/40 text-amber-200"
                                                                : "border-emerald-400/60 bg-emerald-950/40 text-emerald-200"
                                                        )}
                                                    >
                                                        {product.marketplace_status}
                                                    </button>
                                                </td>
                                                <td className="px-3 py-3">
                                                    <Link
                                                        href={`/admin/labs/${product.id}`}
                                                        className="inline-flex rounded-lg border border-[#2f5ca8] bg-[#123066] px-3 py-1.5 text-xs font-semibold text-slate-100 hover:border-[#4775c7]"
                                                    >
                                                        Manage
                                                    </Link>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                    {filtered.length === 0 && (
                                        <tr>
                                            <td colSpan={6} className="px-3 py-8 text-center text-slate-400">
                                                No labs match current filters.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    )}
                </section>
            </div>
        </DashboardLayout>
    );
}
