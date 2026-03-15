"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, RefreshCcw, X } from "lucide-react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import api from "@/lib/api";
import {
    PaginatedResponse,
    Product,
    ProductCreatePayload,
    labelForProductType,
    packagePerDayValue,
    packagePriceForProduct,
} from "@/lib/marketplace";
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
    const [showCreateModal, setShowCreateModal] = useState(false);

    const [createForm, setCreateForm] = useState<ProductCreatePayload>({
        name: "",
        product_type: "network_lab",
        per_day_cost_usd: "99.00",
        default_duration_days: 1,
        skill_level: "INTERMEDIATE",
    });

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

    const createMutation = useMutation({
        mutationFn: async (payload: ProductCreatePayload) => {
            const response = await api.post<Product>("/api/v1/admin/products/create", payload);
            return response.data;
        },
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ["admin", "labs", "inventory"] });
            setShowCreateModal(false);
            setCreateForm({
                name: "",
                product_type: "network_lab",
                per_day_cost_usd: "99.00",
                default_duration_days: 1,
                skill_level: "INTERMEDIATE",
            });
            setFeedback("Lab created successfully. Upload UNL file from the edit page.");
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
                        <button
                            type="button"
                            onClick={() => setShowCreateModal(true)}
                            className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/60 bg-emerald-600/20 px-3 py-2 text-sm font-semibold text-emerald-200 hover:bg-emerald-600/30"
                        >
                            <Plus size={14} />
                            Create New Lab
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

            {showCreateModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
                    <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#203864] bg-[#0c1836] p-6">
                        <div className="mb-4 flex items-center justify-between">
                            <h2 className="text-xl font-semibold text-slate-100">Create New Lab</h2>
                            <button
                                type="button"
                                onClick={() => setShowCreateModal(false)}
                                className="rounded-lg p-1 text-slate-400 hover:bg-[#1a3a6e] hover:text-slate-100"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        {errorMessage && (
                            <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-sm text-rose-200">
                                {errorMessage}
                            </div>
                        )}

                        <form
                            onSubmit={async (e) => {
                                e.preventDefault();
                                setErrorMessage(null);
                                try {
                                    await createMutation.mutateAsync(createForm);
                                } catch (error) {
                                    setErrorMessage(getErrorMessage(error));
                                }
                            }}
                            className="space-y-4"
                        >
                            <div className="grid gap-4 md:grid-cols-2">
                                <label className="space-y-1 text-sm text-slate-300">
                                    Lab Name *
                                    <input
                                        type="text"
                                        required
                                        value={createForm.name}
                                        onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                                        className="h-11 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100"
                                        placeholder="My Network Lab"
                                    />
                                </label>

                                <label className="space-y-1 text-sm text-slate-300">
                                    Category *
                                    <select
                                        required
                                        value={createForm.product_type}
                                        onChange={(e) => setCreateForm({ ...createForm, product_type: e.target.value })}
                                        className="h-11 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100"
                                    >
                                        <option value="network_lab">Network Lab</option>
                                        <option value="cloud_lab">Cloud Lab</option>
                                        <option value="data_center">Data Center</option>
                                    </select>
                                </label>

                                <label className="space-y-1 text-sm text-slate-300">
                                    Price per Day (USD) *
                                    <input
                                        type="number"
                                        required
                                        min="0.01"
                                        step="0.01"
                                        value={createForm.per_day_cost_usd}
                                        onChange={(e) => setCreateForm({ ...createForm, per_day_cost_usd: e.target.value })}
                                        className="h-11 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100"
                                    />
                                </label>

                                <label className="space-y-1 text-sm text-slate-300">
                                    Default Duration (days) *
                                    <input
                                        type="number"
                                        required
                                        min="1"
                                        value={createForm.default_duration_days}
                                        onChange={(e) => setCreateForm({ ...createForm, default_duration_days: parseInt(e.target.value) || 1 })}
                                        className="h-11 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100"
                                    />
                                </label>

                                <label className="space-y-1 text-sm text-slate-300">
                                    Skill Level *
                                    <select
                                        required
                                        value={createForm.skill_level}
                                        onChange={(e) => setCreateForm({ ...createForm, skill_level: e.target.value })}
                                        className="h-11 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100"
                                    >
                                        <option value="BEGINNER">Beginner</option>
                                        <option value="INTERMEDIATE">Intermediate</option>
                                        <option value="ADVANCED">Advanced</option>
                                        <option value="EXPERT">Expert</option>
                                    </select>
                                </label>
                            </div>

                            <div className="flex justify-end gap-3 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setShowCreateModal(false)}
                                    className="rounded-xl border border-[#2c426e] bg-[#111f3d] px-4 py-2 text-sm font-semibold text-slate-100"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={createMutation.isPending}
                                    className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/60 bg-emerald-600/20 px-4 py-2 text-sm font-semibold text-emerald-200 hover:bg-emerald-600/30 disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                    {createMutation.isPending ? (
                                        <>
                                            <Loader2 size={14} className="animate-spin" />
                                            Creating...
                                        </>
                                    ) : (
                                        "Create Lab"
                                    )}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </DashboardLayout>
    );
}
