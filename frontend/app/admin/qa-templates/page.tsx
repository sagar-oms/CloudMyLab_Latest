"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, RefreshCcw, Save, Trash2 } from "lucide-react";
import api from "@/lib/api";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { AuthUser } from "@/lib/types";
import { cn } from "@/lib/utils";

interface Product {
    id: string;
    name: string;
    product_type: string;
    lab_name: string;
    per_day_cost_usd: string;
    default_duration_days: number;
    max_duration_days: number;
}

interface QATemplate {
    id: string;
    product: string;
    checklist_key: string;
    label: string;
    description: string;
    is_required: boolean;
    order: number;
}

interface PaginatedResponse<T> {
    count: number;
    next: string | null;
    previous: string | null;
    results: T[];
}

interface QATemplateListResponse {
    results: QATemplate[];
}

interface TemplateDraft {
    label: string;
    description: string;
    is_required: boolean;
    order: number;
}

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

function asNumber(value: string): number {
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) ? parsed : 0;
}

function errorMessageFrom(error: unknown): string {
    if (typeof error === "object" && error !== null) {
        const maybeResponse = (error as { response?: { data?: { detail?: string; message?: string } } }).response;
        return maybeResponse?.data?.detail || maybeResponse?.data?.message || "Request failed.";
    }
    return "Request failed.";
}

export default function AdminQATemplatesPage() {
    const queryClient = useQueryClient();
    const [authReady, setAuthReady] = useState(false);
    const [hasToken, setHasToken] = useState(false);
    const [isAdmin, setIsAdmin] = useState(false);
    const [preferredProductId, setPreferredProductId] = useState<string | null>(null);

    const [selectedProductId, setSelectedProductId] = useState<string>("");
    const [drafts, setDrafts] = useState<Record<string, TemplateDraft>>({});
    const [feedback, setFeedback] = useState<string | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [newTemplate, setNewTemplate] = useState({
        checklist_key: "",
        label: "",
        description: "",
        is_required: true,
        order: 0,
    });

    useEffect(() => {
        const { token, user } = loadAuthSnapshot();
        setHasToken(Boolean(token));
        setIsAdmin(user?.role === "ADMIN");
        setAuthReady(true);

        const params = new URLSearchParams(window.location.search);
        setPreferredProductId(params.get("product_id"));
    }, []);

    const productsQuery = useQuery({
        queryKey: ["admin", "products", "qa-template-config"],
        enabled: authReady && hasToken && isAdmin,
        queryFn: async () => {
            const response = await api.get<PaginatedResponse<Product>>("/api/v1/admin/products", {
                params: { per_page: 200, page: 1 },
            });
            return response.data;
        },
    });

    const products = useMemo(() => productsQuery.data?.results ?? [], [productsQuery.data?.results]);

    useEffect(() => {
        if (products.length === 0) {
            return;
        }

        if (!selectedProductId && preferredProductId && products.some((product) => product.id === preferredProductId)) {
            setSelectedProductId(preferredProductId);
            return;
        }

        if (!selectedProductId) {
            setSelectedProductId(products[0].id);
        }
    }, [selectedProductId, products, preferredProductId]);

    const templatesQuery = useQuery({
        queryKey: ["admin", "products", selectedProductId, "qa-templates"],
        enabled: authReady && hasToken && isAdmin && Boolean(selectedProductId),
        queryFn: async () => {
            const response = await api.get<QATemplateListResponse>(`/api/v1/admin/products/${selectedProductId}/qa-templates`);
            return response.data;
        },
    });

    const templates = useMemo(() => templatesQuery.data?.results ?? [], [templatesQuery.data?.results]);

    useEffect(() => {
        const nextDrafts: Record<string, TemplateDraft> = {};
        templates.forEach((template) => {
            nextDrafts[template.id] = {
                label: template.label,
                description: template.description || "",
                is_required: template.is_required,
                order: template.order,
            };
        });
        setDrafts(nextDrafts);
    }, [templates]);

    const createMutation = useMutation({
        mutationFn: async () => {
            const response = await api.post<QATemplate>(`/api/v1/admin/products/${selectedProductId}/qa-templates`, {
                checklist_key: newTemplate.checklist_key.trim(),
                label: newTemplate.label.trim(),
                description: newTemplate.description.trim(),
                is_required: newTemplate.is_required,
                order: newTemplate.order,
            });
            return response.data;
        },
    });

    const updateMutation = useMutation({
        mutationFn: async ({ templateId, payload }: { templateId: string; payload: TemplateDraft }) => {
            const response = await api.patch<QATemplate>(`/api/v1/admin/products/${selectedProductId}/qa-templates/${templateId}`, payload);
            return response.data;
        },
    });

    const deleteMutation = useMutation({
        mutationFn: async (templateId: string) => {
            await api.delete(`/api/v1/admin/products/${selectedProductId}/qa-templates/${templateId}`);
        },
    });

    const selectedProduct = useMemo(
        () => products.find((product) => product.id === selectedProductId) ?? null,
        [products, selectedProductId]
    );

    const refreshAll = async () => {
        await Promise.all([
            queryClient.invalidateQueries({ queryKey: ["admin", "products", "qa-template-config"] }),
            queryClient.invalidateQueries({ queryKey: ["admin", "products", selectedProductId, "qa-templates"] }),
        ]);
    };

    const submitCreate = async () => {
        setFeedback(null);
        setErrorMessage(null);
        if (!newTemplate.checklist_key.trim() || !newTemplate.label.trim()) {
            setErrorMessage("checklist_key and label are required.");
            return;
        }

        try {
            await createMutation.mutateAsync();
            setFeedback("QA template created.");
            setNewTemplate({
                checklist_key: "",
                label: "",
                description: "",
                is_required: true,
                order: 0,
            });
            await refreshAll();
        } catch (error) {
            setErrorMessage(errorMessageFrom(error));
        }
    };

    const submitUpdate = async (templateId: string) => {
        const draft = drafts[templateId];
        if (!draft) {
            return;
        }

        setFeedback(null);
        setErrorMessage(null);

        try {
            await updateMutation.mutateAsync({ templateId, payload: draft });
            setFeedback("QA template updated.");
            await refreshAll();
        } catch (error) {
            setErrorMessage(errorMessageFrom(error));
        }
    };

    const submitDelete = async (templateId: string, checklistKey: string) => {
        const confirmed = window.confirm(`Delete QA template '${checklistKey}'?`);
        if (!confirmed) {
            return;
        }

        setFeedback(null);
        setErrorMessage(null);

        try {
            await deleteMutation.mutateAsync(templateId);
            setFeedback("QA template deleted.");
            await refreshAll();
        } catch (error) {
            setErrorMessage(errorMessageFrom(error));
        }
    };

    const isActionPending = createMutation.isPending || updateMutation.isPending || deleteMutation.isPending;

    if (!authReady) {
        return (
            <DashboardLayout role="ADMIN">
                <div className="mx-auto max-w-7xl rounded-2xl border border-[#263a67] bg-[#0e1a37] p-6 text-slate-300">
                    Initializing admin session...
                </div>
            </DashboardLayout>
        );
    }

    if (!hasToken) {
        return (
            <DashboardLayout role="ADMIN">
                <div className="mx-auto max-w-7xl rounded-2xl border border-[#263a67] bg-[#0e1a37] p-6 text-slate-300">
                    <p className="text-sm">You are not signed in. Use staff login to access QA template configuration.</p>
                    <Link href="/auth/staff-login" className="mt-3 inline-flex rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white">
                        Go To Staff Login
                    </Link>
                </div>
            </DashboardLayout>
        );
    }

    if (!isAdmin) {
        return (
            <DashboardLayout role="ADMIN">
                <div className="mx-auto max-w-7xl rounded-2xl border border-rose-500/40 bg-rose-950/30 p-6 text-rose-200">
                    This page is restricted to ADMIN users.
                </div>
            </DashboardLayout>
        );
    }

    return (
        <DashboardLayout role="ADMIN">
            <div className="mx-auto grid w-full max-w-7xl gap-6 xl:grid-cols-[300px_1fr]">
                <aside className="rounded-2xl border border-[#1f3158] bg-[#0c1836] p-4">
                    <div className="mb-3 flex items-center justify-between">
                        <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-slate-300">Products</h2>
                        {productsQuery.isFetching && <Loader2 className="animate-spin text-slate-500" size={14} />}
                    </div>
                    <div className="space-y-2">
                        {productsQuery.isLoading && (
                            <p className="rounded-lg border border-[#29406a] bg-[#102349] px-3 py-2 text-sm text-slate-400">
                                Loading products...
                            </p>
                        )}
                        {!productsQuery.isLoading && products.length === 0 && (
                            <p className="rounded-lg border border-[#29406a] bg-[#102349] px-3 py-2 text-sm text-slate-400">
                                No products found.
                            </p>
                        )}
                        {products.map((product) => (
                            <button
                                key={product.id}
                                type="button"
                                onClick={() => setSelectedProductId(product.id)}
                                className={cn(
                                    "w-full rounded-lg border px-3 py-2 text-left transition",
                                    selectedProductId === product.id
                                        ? "border-[#2c65d8] bg-[#123264] text-[#8bb4ff]"
                                        : "border-[#29406a] bg-[#102349] text-slate-300 hover:text-white"
                                )}
                            >
                                <p className="font-semibold">{product.name}</p>
                                <p className="mt-0.5 text-xs text-slate-400">{product.lab_name}</p>
                            </button>
                        ))}
                    </div>
                </aside>

                <section className="space-y-6">
                    <header className="rounded-2xl border border-[#1f3158] bg-[#0b1733]/95 px-5 py-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <h1 className="text-2xl font-bold tracking-tight text-white">QA Template Configuration</h1>
                                <p className="mt-1 text-sm text-slate-400">
                                    Configure checklist items for each product. New orders in SUPPORT_QA use these templates.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => {
                                    void refreshAll();
                                }}
                                className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#2b4574] bg-[#102349] px-3 text-sm font-semibold text-slate-200"
                            >
                                <RefreshCcw size={15} className={cn((productsQuery.isFetching || templatesQuery.isFetching) && "animate-spin")} />
                                Refresh
                            </button>
                        </div>
                        {selectedProduct && (
                            <div className="mt-3 inline-flex rounded-full border border-[#2c65d8] bg-[#123264] px-3 py-1 text-xs font-semibold text-[#8bb4ff]">
                                Selected: {selectedProduct.name}
                            </div>
                        )}
                        {feedback && (
                            <p className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300">
                                {feedback}
                            </p>
                        )}
                        {errorMessage && (
                            <p className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
                                {errorMessage}
                            </p>
                        )}
                    </header>

                    <section className="rounded-2xl border border-[#1f3158] bg-[#0c1836] p-5">
                        <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-slate-300">Add QA Item</h2>
                        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                            <input
                                type="text"
                                value={newTemplate.checklist_key}
                                onChange={(event) => setNewTemplate((prev) => ({ ...prev, checklist_key: event.target.value }))}
                                placeholder="checklist_key"
                                className="h-10 rounded-md border border-[#2b4574] bg-[#102349] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
                            />
                            <input
                                type="text"
                                value={newTemplate.label}
                                onChange={(event) => setNewTemplate((prev) => ({ ...prev, label: event.target.value }))}
                                placeholder="Display label"
                                className="h-10 rounded-md border border-[#2b4574] bg-[#102349] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
                            />
                            <input
                                type="text"
                                value={newTemplate.description}
                                onChange={(event) => setNewTemplate((prev) => ({ ...prev, description: event.target.value }))}
                                placeholder="Description"
                                className="h-10 rounded-md border border-[#2b4574] bg-[#102349] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
                            />
                            <div className="flex items-center gap-2">
                                <input
                                    type="number"
                                    min={0}
                                    value={newTemplate.order}
                                    onChange={(event) => setNewTemplate((prev) => ({ ...prev, order: asNumber(event.target.value) }))}
                                    className="h-10 w-24 rounded-md border border-[#2b4574] bg-[#102349] px-3 text-sm text-slate-100 focus:outline-none"
                                />
                                <label className="inline-flex items-center gap-2 text-sm text-slate-300">
                                    <input
                                        type="checkbox"
                                        checked={newTemplate.is_required}
                                        onChange={(event) => setNewTemplate((prev) => ({ ...prev, is_required: event.target.checked }))}
                                    />
                                    Required
                                </label>
                                <button
                                    type="button"
                                    disabled={isActionPending || !selectedProductId}
                                    onClick={() => {
                                        void submitCreate();
                                    }}
                                    className="ml-auto inline-flex h-10 items-center gap-2 rounded-md bg-[#2563eb] px-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-[#22375d] disabled:text-slate-400"
                                >
                                    {createMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                                    Add
                                </button>
                            </div>
                        </div>
                    </section>

                    <section className="overflow-hidden rounded-2xl border border-[#1f3158] bg-[#0c1836]">
                        <div className="overflow-x-auto">
                            <table className="min-w-full">
                                <thead className="bg-[#152846]">
                                    <tr className="text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                                        <th className="px-4 py-3">Key</th>
                                        <th className="px-4 py-3">Label</th>
                                        <th className="px-4 py-3">Description</th>
                                        <th className="px-4 py-3">Order</th>
                                        <th className="px-4 py-3">Required</th>
                                        <th className="px-4 py-3 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[#1f3158]">
                                    {templatesQuery.isLoading && (
                                        <tr>
                                            <td colSpan={6} className="px-4 py-6 text-sm text-slate-400">
                                                <Loader2 className="mr-2 inline animate-spin" size={14} />
                                                Loading templates...
                                            </td>
                                        </tr>
                                    )}
                                    {!templatesQuery.isLoading && templates.length === 0 && (
                                        <tr>
                                            <td colSpan={6} className="px-4 py-6 text-sm text-slate-400">
                                                No QA templates configured for this product.
                                            </td>
                                        </tr>
                                    )}
                                    {templates.map((template) => {
                                        const draft = drafts[template.id];
                                        if (!draft) {
                                            return null;
                                        }
                                        return (
                                            <tr key={template.id}>
                                                <td className="px-4 py-3 text-sm font-mono text-[#8bb4ff]">{template.checklist_key}</td>
                                                <td className="px-4 py-3">
                                                    <input
                                                        type="text"
                                                        value={draft.label}
                                                        onChange={(event) => setDrafts((prev) => ({
                                                            ...prev,
                                                            [template.id]: { ...prev[template.id], label: event.target.value },
                                                        }))}
                                                        className="h-9 w-full rounded-md border border-[#2b4574] bg-[#102349] px-3 text-sm text-slate-100 focus:outline-none"
                                                    />
                                                </td>
                                                <td className="px-4 py-3">
                                                    <input
                                                        type="text"
                                                        value={draft.description}
                                                        onChange={(event) => setDrafts((prev) => ({
                                                            ...prev,
                                                            [template.id]: { ...prev[template.id], description: event.target.value },
                                                        }))}
                                                        className="h-9 w-full rounded-md border border-[#2b4574] bg-[#102349] px-3 text-sm text-slate-100 focus:outline-none"
                                                    />
                                                </td>
                                                <td className="px-4 py-3">
                                                    <input
                                                        type="number"
                                                        min={0}
                                                        value={draft.order}
                                                        onChange={(event) => setDrafts((prev) => ({
                                                            ...prev,
                                                            [template.id]: { ...prev[template.id], order: asNumber(event.target.value) },
                                                        }))}
                                                        className="h-9 w-20 rounded-md border border-[#2b4574] bg-[#102349] px-3 text-sm text-slate-100 focus:outline-none"
                                                    />
                                                </td>
                                                <td className="px-4 py-3">
                                                    <input
                                                        type="checkbox"
                                                        checked={draft.is_required}
                                                        onChange={(event) => setDrafts((prev) => ({
                                                            ...prev,
                                                            [template.id]: { ...prev[template.id], is_required: event.target.checked },
                                                        }))}
                                                    />
                                                </td>
                                                <td className="px-4 py-3">
                                                    <div className="flex items-center justify-end gap-2">
                                                        <button
                                                            type="button"
                                                            disabled={isActionPending}
                                                            onClick={() => {
                                                                void submitUpdate(template.id);
                                                            }}
                                                            className="inline-flex h-9 items-center gap-1 rounded-md border border-[#2b4574] bg-[#102349] px-3 text-xs font-semibold text-slate-200 disabled:opacity-50"
                                                        >
                                                            <Save size={13} />
                                                            Save
                                                        </button>
                                                        <button
                                                            type="button"
                                                            disabled={isActionPending}
                                                            onClick={() => {
                                                                void submitDelete(template.id, template.checklist_key);
                                                            }}
                                                            className="inline-flex h-9 items-center gap-1 rounded-md border border-rose-500/40 bg-rose-950/40 px-3 text-xs font-semibold text-rose-300 disabled:opacity-50"
                                                        >
                                                            <Trash2 size={13} />
                                                            Delete
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </section>
                </section>
            </div>
        </DashboardLayout>
    );
}
