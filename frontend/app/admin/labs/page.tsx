"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, RefreshCcw, Search, X } from "lucide-react";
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
                {/* Page header */}
                <div className="flex items-center justify-between">
                    <div>
                        <h1 className="text-2xl font-semibold text-gray-900">Lab Inventory &amp; Marketplace Manager</h1>
                        <p className="text-sm text-gray-500">Manage availability and storefront metadata for marketplace labs.</p>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => productsQuery.refetch()}
                            className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition"
                        >
                            <RefreshCcw size={14} className={cn(productsQuery.isFetching && "animate-spin")} />
                            Refresh
                        </button>
                        <button
                            type="button"
                            onClick={() => setShowCreateModal(true)}
                            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700 transition"
                        >
                            <Plus size={14} />
                            Create New Lab
                        </button>
                    </div>
                </div>

                {/* Stats */}
                <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <article className="rounded-2xl border border-gray-100 bg-white shadow-sm p-4">
                        <p className="text-xs font-medium uppercase tracking-wide text-gray-400">Total Labs</p>
                        <p className="mt-2 text-3xl font-semibold text-gray-900">{stats.total}</p>
                    </article>
                    <article className="rounded-2xl border border-gray-100 bg-white shadow-sm p-4">
                        <p className="text-xs font-medium uppercase tracking-wide text-gray-400">Live Products</p>
                        <p className="mt-2 text-3xl font-semibold text-emerald-600">{stats.live}</p>
                    </article>
                    <article className="rounded-2xl border border-gray-100 bg-white shadow-sm p-4">
                        <p className="text-xs font-medium uppercase tracking-wide text-gray-400">Offline Labs</p>
                        <p className="mt-2 text-3xl font-semibold text-amber-500">{stats.offline}</p>
                    </article>
                    <article className="rounded-2xl border border-gray-100 bg-white shadow-sm p-4">
                        <p className="text-xs font-medium uppercase tracking-wide text-gray-400">Avg. Price/Day</p>
                        <p className="mt-2 text-3xl font-semibold text-gray-900">{stats.avgPricePerDay}</p>
                    </article>
                </section>

                {/* Table card */}
                <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
                    {/* Toolbar */}
                    <div className="flex flex-wrap items-center gap-3 border-b border-gray-100 px-5 py-4">
                        <div className="relative w-72">
                            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
                            <input
                                type="search"
                                value={searchText}
                                onChange={(event) => setSearchText(event.target.value)}
                                placeholder="Search labs..."
                                className="w-full rounded-xl border border-gray-200 bg-gray-50 py-2 pl-9 pr-4 text-sm text-gray-900 placeholder-gray-400 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                            />
                        </div>
                        <select
                            value={statusFilter}
                            onChange={(event) => setStatusFilter(event.target.value as "ALL" | "LIVE" | "OFFLINE")}
                            className="h-9 rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                        >
                            <option value="ALL">All statuses</option>
                            <option value="LIVE">Live</option>
                            <option value="OFFLINE">Offline</option>
                        </select>
                    </div>

                    {feedback && (
                        <div className="mx-5 mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                            {feedback}
                        </div>
                    )}

                    {errorMessage && (
                        <div className="mx-5 mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                            {errorMessage}
                        </div>
                    )}

                    {productsQuery.isLoading ? (
                        <div className="px-5 py-8 text-sm text-gray-500">
                            <Loader2 size={14} className="mr-2 inline animate-spin" /> Loading labs...
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-gray-100 text-sm">
                                <thead>
                                    <tr>
                                        <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Lab</th>
                                        <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Category</th>
                                        <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Total Price</th>
                                        <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Duration</th>
                                        <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Status</th>
                                        <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-50">
                                    {filtered.map((product) => {
                                        const isOffline = product.marketplace_status === "OFFLINE";
                                        return (
                                            <tr key={product.id} className="hover:bg-gray-50 transition-colors cursor-pointer">
                                                <td className="px-4 py-3.5 text-sm text-gray-700">
                                                    <p className="font-semibold text-gray-900">{product.name}</p>
                                                    <p className="text-xs text-gray-400">{product.lab_name}</p>
                                                </td>
                                                <td className="px-4 py-3.5 text-sm text-gray-700">{product.display_category || labelForProductType(product.product_type)}</td>
                                                <td className="px-4 py-3.5 text-sm text-gray-700">
                                                    <p>{packagePriceForProduct(product)}</p>
                                                    <p className="text-xs text-gray-400">
                                                        auto {`$${packagePerDayValue(product).toFixed(2)}`}/day
                                                    </p>
                                                </td>
                                                <td className="px-4 py-3.5 text-sm text-gray-700">{product.default_duration_days} day(s)</td>
                                                <td className="px-4 py-3.5 text-sm text-gray-700">
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleProductStatus(product)}
                                                        disabled={updateMutation.isPending}
                                                        className={cn(
                                                            "inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-[0.1em]",
                                                            isOffline
                                                                ? "border-amber-200 bg-amber-50 text-amber-700"
                                                                : "border-emerald-200 bg-emerald-50 text-emerald-700"
                                                        )}
                                                    >
                                                        {product.marketplace_status}
                                                    </button>
                                                </td>
                                                <td className="px-4 py-3.5 text-sm text-gray-700">
                                                    <Link
                                                        href={`/admin/labs/${product.id}`}
                                                        className="inline-flex rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition"
                                                    >
                                                        Manage
                                                    </Link>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                    {filtered.length === 0 && (
                                        <tr>
                                            <td colSpan={6} className="px-4 py-8 text-center text-gray-400">
                                                No labs match current filters.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>

            {showCreateModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
                    <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-gray-100 bg-white shadow-sm p-6">
                        <div className="mb-4 flex items-center justify-between">
                            <h2 className="text-xl font-semibold text-gray-900">Create New Lab</h2>
                            <button
                                type="button"
                                onClick={() => setShowCreateModal(false)}
                                className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 transition"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        {errorMessage && (
                            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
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
                                <label className="space-y-1 text-sm text-gray-700">
                                    Lab Name *
                                    <input
                                        type="text"
                                        required
                                        value={createForm.name}
                                        onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                                        className="mt-1 h-10 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                        placeholder="My Network Lab"
                                    />
                                </label>

                                <label className="space-y-1 text-sm text-gray-700">
                                    Category *
                                    <select
                                        required
                                        value={createForm.product_type}
                                        onChange={(e) => setCreateForm({ ...createForm, product_type: e.target.value })}
                                        className="mt-1 h-10 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                    >
                                        <option value="network_lab">Network Lab</option>
                                        <option value="cloud_lab">Cloud Lab</option>
                                        <option value="data_center">Data Center</option>
                                    </select>
                                </label>

                                <label className="space-y-1 text-sm text-gray-700">
                                    Price per Day (USD) *
                                    <input
                                        type="number"
                                        required
                                        min="0.01"
                                        step="0.01"
                                        value={createForm.per_day_cost_usd}
                                        onChange={(e) => setCreateForm({ ...createForm, per_day_cost_usd: e.target.value })}
                                        className="mt-1 h-10 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                    />
                                </label>

                                <label className="space-y-1 text-sm text-gray-700">
                                    Default Duration (days) *
                                    <input
                                        type="number"
                                        required
                                        min="1"
                                        value={createForm.default_duration_days}
                                        onChange={(e) => setCreateForm({ ...createForm, default_duration_days: parseInt(e.target.value) || 1 })}
                                        className="mt-1 h-10 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                    />
                                </label>

                                <label className="space-y-1 text-sm text-gray-700">
                                    Skill Level *
                                    <select
                                        required
                                        value={createForm.skill_level}
                                        onChange={(e) => setCreateForm({ ...createForm, skill_level: e.target.value })}
                                        className="mt-1 h-10 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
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
                                    className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 transition"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={createMutation.isPending}
                                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 transition disabled:cursor-not-allowed disabled:opacity-60"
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
