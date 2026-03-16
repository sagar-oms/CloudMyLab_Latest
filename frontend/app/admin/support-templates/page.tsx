"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, RefreshCcw, Search, FileText, X } from "lucide-react";
import api from "@/lib/api";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { AuthUser } from "@/lib/types";
import { cn } from "@/lib/utils";

interface SupportTemplate {
    id: string;
    title: string;
    slug: string;
    category: string;
    body: string;
    available_variables: string[];
    is_active: boolean;
    usage_count: number;
    created_at: string;
    updated_at: string;
}

interface SupportTemplateListResponse {
    results: SupportTemplate[];
}

interface TemplateDraft {
    title: string;
    slug: string;
    category: string;
    body: string;
    available_variables: string[];
    is_active: boolean;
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

function errorMessageFrom(error: unknown): string {
    if (typeof error === "object" && error !== null) {
        const maybeResponse = (error as { response?: { data?: { detail?: string; message?: string } } }).response;
        return maybeResponse?.data?.detail || maybeResponse?.data?.message || "Request failed.";
    }
    return "Request failed.";
}

const CATEGORY_COLORS: Record<string, string> = {
    Account: "bg-blue-100 text-blue-700",
    Billing: "bg-purple-100 text-purple-700",
    Technical: "bg-amber-100 text-amber-700",
    General: "bg-gray-100 text-gray-600",
};

const DEFAULT_CATEGORIES = ["Account", "Billing", "General", "Technical"];

export default function AdminSupportTemplatesPage() {
    const queryClient = useQueryClient();
    const [authReady, setAuthReady] = useState(false);
    const [hasToken, setHasToken] = useState(false);
    const [isAdmin, setIsAdmin] = useState(false);

    const [searchQuery, setSearchQuery] = useState("");
    const [feedback, setFeedback] = useState<string | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const [isAddModalOpen, setIsAddModalOpen] = useState(false);
    const [isEditDrawerOpen, setIsEditDrawerOpen] = useState(false);
    const [editingTemplate, setEditingTemplate] = useState<SupportTemplate | null>(null);

    const [newTemplate, setNewTemplate] = useState({
        title: "",
        slug: "",
        category: "General",
        body: "",
        available_variables: [] as string[],
        is_active: true,
    });

    const [editDraft, setEditDraft] = useState<TemplateDraft>({
        title: "",
        slug: "",
        category: "",
        body: "",
        available_variables: [],
        is_active: true,
    });

    useEffect(() => {
        const { token, user } = loadAuthSnapshot();
        setHasToken(Boolean(token));
        setIsAdmin(user?.role === "ADMIN");
        setAuthReady(true);
    }, []);

    const templatesQuery = useQuery({
        queryKey: ["admin", "support", "templates"],
        enabled: authReady && hasToken && isAdmin,
        queryFn: async () => {
            const response = await api.get<SupportTemplateListResponse>("/api/v1/admin/support/canned-responses?include_inactive=true");
            return response.data;
        },
    });

    const templates = useMemo(() => templatesQuery.data?.results ?? [], [templatesQuery.data?.results]);

    const filteredTemplates = useMemo(() => {
        if (!searchQuery.trim()) return templates;
        const query = searchQuery.toLowerCase();
        return templates.filter(
            (t) =>
                t.title.toLowerCase().includes(query) ||
                t.slug.toLowerCase().includes(query) ||
                t.body.toLowerCase().includes(query) ||
                t.category?.toLowerCase().includes(query)
        );
    }, [templates, searchQuery]);

    const createMutation = useMutation({
        mutationFn: async () => {
            const payload = {
                title: newTemplate.title.trim(),
                slug: newTemplate.slug.trim() || undefined,
                category: newTemplate.category.trim(),
                body: newTemplate.body.trim(),
                available_variables: newTemplate.available_variables,
                is_active: newTemplate.is_active,
            };
            const response = await api.post<SupportTemplate>("/api/v1/admin/support/canned-responses", payload);
            return response.data;
        },
    });

    const updateMutation = useMutation({
        mutationFn: async ({ templateId, payload }: { templateId: string; payload: TemplateDraft }) => {
            const response = await api.patch<SupportTemplate>(
                `/api/v1/admin/support/canned-responses/${templateId}`,
                payload
            );
            return response.data;
        },
    });

    const deleteMutation = useMutation({
        mutationFn: async (templateId: string) => {
            await api.delete(`/api/v1/admin/support/canned-responses/${templateId}`);
        },
    });

    const refreshAll = async () => {
        await queryClient.invalidateQueries({ queryKey: ["admin", "support", "templates"] });
    };

    const handleAddTemplate = async () => {
        setFeedback(null);
        setErrorMessage(null);
        if (!newTemplate.title.trim()) {
            setErrorMessage("Title is required.");
            return;
        }

        try {
            await createMutation.mutateAsync();
            setFeedback("Support template created.");
            setIsAddModalOpen(false);
            setNewTemplate({
                title: "",
                slug: "",
                category: "General",
                body: "",
                available_variables: [],
                is_active: true,
            });
            await refreshAll();
        } catch (error) {
            setErrorMessage(errorMessageFrom(error));
        }
    };

    const handleUpdateTemplate = async () => {
        if (!editingTemplate) return;

        setFeedback(null);
        setErrorMessage(null);

        try {
            await updateMutation.mutateAsync({ templateId: editingTemplate.id, payload: editDraft });
            setFeedback("Support template updated.");
            setIsEditDrawerOpen(false);
            setEditingTemplate(null);
            await refreshAll();
        } catch (error) {
            setErrorMessage(errorMessageFrom(error));
        }
    };

    const handleDeleteTemplate = async () => {
        if (!editingTemplate) return;

        const confirmed = window.confirm(`Delete support template '${editingTemplate.title}'?`);
        if (!confirmed) return;

        setFeedback(null);
        setErrorMessage(null);

        try {
            await deleteMutation.mutateAsync(editingTemplate.id);
            setFeedback("Support template deleted.");
            setIsEditDrawerOpen(false);
            setEditingTemplate(null);
            await refreshAll();
        } catch (error) {
            setErrorMessage(errorMessageFrom(error));
        }
    };

    const openEditDrawer = (template: SupportTemplate) => {
        setEditingTemplate(template);
        setEditDraft({
            title: template.title,
            slug: template.slug,
            category: template.category || "",
            body: template.body || "",
            available_variables: template.available_variables || [],
            is_active: template.is_active,
        });
        setIsEditDrawerOpen(true);
    };

    const isActionPending = createMutation.isPending || updateMutation.isPending || deleteMutation.isPending;

    if (!authReady) {
        return (
            <DashboardLayout role="ADMIN">
                <div className="mx-auto max-w-7xl rounded-2xl border border-gray-100 bg-white shadow-sm p-6 text-gray-500">
                    Initializing admin session...
                </div>
            </DashboardLayout>
        );
    }

    if (!hasToken) {
        return (
            <DashboardLayout role="ADMIN">
                <div className="mx-auto max-w-7xl rounded-2xl border border-gray-100 bg-white shadow-sm p-6 text-gray-700">
                    <p className="text-sm">You are not signed in. Use staff login to access Support template configuration.</p>
                    <Link href="/auth/staff-login" className="mt-3 inline-flex rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 py-2 text-sm font-medium text-white">
                        Go To Staff Login
                    </Link>
                </div>
            </DashboardLayout>
        );
    }

    if (!isAdmin) {
        return (
            <DashboardLayout role="ADMIN">
                <div className="mx-auto max-w-7xl border border-red-200 bg-red-50 text-red-700 rounded-lg px-4 py-3">
                    This page is restricted to ADMIN users.
                </div>
            </DashboardLayout>
        );
    }

    return (
        <DashboardLayout role="ADMIN">
            <div className="mx-auto max-w-7xl px-6">
                <div className="flex items-center justify-between mb-6">
                    <div className="flex items-center gap-3">
                        <div className="bg-indigo-600 p-2 rounded-lg">
                            <FileText className="text-white" size={20} />
                        </div>
                        <div>
                            <h1 className="text-2xl font-semibold text-gray-900">Support Templates</h1>
                            <p className="text-sm text-gray-500">Manage canned responses for support tickets</p>
                        </div>
                    </div>
                    <div className="flex items-center gap-3">
                        <button
                            onClick={() => void refreshAll()}
                            className="p-2 text-gray-400 hover:bg-gray-100 rounded-lg transition-colors"
                        >
                            <RefreshCcw size={18} className={cn(templatesQuery.isFetching && "animate-spin")} />
                        </button>
                        <button
                            onClick={() => setIsAddModalOpen(true)}
                            className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg font-medium text-sm flex items-center gap-2 transition-all"
                        >
                            <Plus size={16} />
                            Add Template
                        </button>
                    </div>
                </div>

                <main className="py-4">
                    {feedback && (
                        <div className="mb-6 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
                            {feedback}
                        </div>
                    )}
                    {errorMessage && (
                        <div className="mb-6 border border-red-200 bg-red-50 text-red-700 rounded-lg px-4 py-3 text-sm">
                            {errorMessage}
                        </div>
                    )}

                    <div className="mb-6 flex flex-col md:flex-row gap-4 items-center justify-between">
                        <div className="relative w-full md:w-96">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Search by title, slug or content..."
                                className="w-full pl-10 pr-4 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                            />
                        </div>
                        <div className="flex items-center gap-2 text-sm text-gray-500">
                            <span>Showing <span className="font-semibold text-gray-900">{filteredTemplates.length}</span> templates</span>
                        </div>
                    </div>

                    <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="border-b border-gray-50">
                                    <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Title</th>
                                    <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Slug</th>
                                    <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Category</th>
                                    <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Status</th>
                                    <th className="px-5 py-3 text-right text-xs font-medium uppercase tracking-wide text-gray-400">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {templatesQuery.isLoading && (
                                    <tr>
                                        <td colSpan={5} className="px-5 py-8 text-center">
                                            <Loader2 className="mr-2 inline animate-spin text-gray-400" size={16} />
                                            <span className="text-gray-400">Loading templates...</span>
                                        </td>
                                    </tr>
                                )}
                                {!templatesQuery.isLoading && filteredTemplates.length === 0 && (
                                    <tr>
                                        <td colSpan={5} className="px-5 py-8 text-center text-gray-400">
                                            {searchQuery ? "No templates match your search." : "No support templates configured yet."}
                                        </td>
                                    </tr>
                                )}
                                {filteredTemplates.map((template) => (
                                    <tr
                                        key={template.id}
                                        className="group hover:bg-gray-50 cursor-pointer transition-colors"
                                        onClick={() => openEditDrawer(template)}
                                    >
                                        <td className="px-5 py-3.5 text-sm text-gray-700">
                                            <div className="font-medium text-gray-900">{template.title}</div>
                                        </td>
                                        <td className="px-5 py-3.5 text-sm text-gray-700">
                                            <span className="font-mono text-xs px-2 py-1 bg-gray-100 rounded text-gray-600">{template.slug}</span>
                                        </td>
                                        <td className="px-5 py-3.5 text-sm text-gray-700">
                                            <span className={cn(
                                                "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium",
                                                CATEGORY_COLORS[template.category || "General"] || CATEGORY_COLORS["General"]
                                            )}>
                                                {template.category || "General"}
                                            </span>
                                        </td>
                                        <td className="px-5 py-3.5 text-sm text-gray-700">
                                            <div className="flex items-center gap-2">
                                                <span className={cn("h-2 w-2 rounded-full", template.is_active ? "bg-emerald-500" : "bg-gray-300")}></span>
                                                <span className="text-gray-600">{template.is_active ? "Active" : "Inactive"}</span>
                                            </div>
                                        </td>
                                        <td className="px-5 py-3.5 text-right">
                                            <button
                                                className="p-2 opacity-0 group-hover:opacity-100 text-gray-400 hover:text-indigo-600 transition-all"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    openEditDrawer(template);
                                                }}
                                            >
                                                <FileText size={18} />
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </main>
            </div>

            {/* Add Modal */}
            {isAddModalOpen && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
                    <div className="absolute inset-0 bg-gray-900/40 backdrop-blur-sm" onClick={() => setIsAddModalOpen(false)}></div>
                    <div className="bg-white w-full max-w-lg rounded-xl shadow-2xl relative overflow-hidden border border-gray-100">
                        <div className="p-6 border-b border-gray-100 flex items-center justify-between">
                            <h3 className="text-xl font-semibold text-gray-900">New Support Template</h3>
                            <button className="text-gray-400 hover:text-gray-600" onClick={() => setIsAddModalOpen(false)}>
                                <X size={20} />
                            </button>
                        </div>
                        <div className="p-6 space-y-4">
                            <div className="space-y-1.5">
                                <label className="text-xs font-semibold text-gray-500 uppercase">Template Title</label>
                                <input
                                    type="text"
                                    value={newTemplate.title}
                                    onChange={(e) => setNewTemplate((prev) => ({ ...prev, title: e.target.value }))}
                                    placeholder="e.g. Refund Policy"
                                    className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                />
                            </div>
                            <div className="space-y-1.5">
                                <label className="text-xs font-semibold text-gray-500 uppercase">Category</label>
                                <select
                                    value={newTemplate.category}
                                    onChange={(e) => setNewTemplate((prev) => ({ ...prev, category: e.target.value }))}
                                    className="w-full h-9 rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none"
                                >
                                    {DEFAULT_CATEGORIES.map((cat) => (
                                        <option key={cat} value={cat}>{cat}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="space-y-1.5">
                                <label className="text-xs font-semibold text-gray-500 uppercase">Content</label>
                                <textarea
                                    value={newTemplate.body}
                                    onChange={(e) => setNewTemplate((prev) => ({ ...prev, body: e.target.value }))}
                                    placeholder="Write your canned response here..."
                                    rows={6}
                                    className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                />
                            </div>
                            <div className="flex items-center gap-3 p-4 bg-gray-50 rounded-xl">
                                <label className="relative inline-flex items-center cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={newTemplate.is_active}
                                        onChange={(e) => setNewTemplate((prev) => ({ ...prev, is_active: e.target.checked }))}
                                        className="sr-only peer"
                                    />
                                    <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                                </label>
                                <span className="text-sm font-medium text-gray-700">Template Active</span>
                            </div>
                        </div>
                        <div className="p-6 bg-gray-50 flex justify-end gap-3">
                            <button
                                onClick={() => setIsAddModalOpen(false)}
                                className="border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 rounded-lg px-4 py-2 text-sm font-medium"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={() => void handleAddTemplate()}
                                disabled={createMutation.isPending}
                                className="bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-2 rounded-lg font-medium text-sm transition-all disabled:opacity-50"
                            >
                                {createMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : "Create Template"}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Edit Drawer */}
            <div className={`fixed inset-0 bg-gray-900/30 backdrop-blur-sm z-40 transition-all duration-300 ${isEditDrawerOpen ? "visible" : "hidden"}`} onClick={() => setIsEditDrawerOpen(false)}></div>
            <aside className={`fixed right-0 top-0 h-full w-full max-w-xl bg-white shadow-2xl z-50 transform transition-transform duration-300 ease-in-out border-l border-gray-100 flex flex-col ${isEditDrawerOpen ? "translate-x-0" : "translate-x-full"}`}>
                <div className="p-6 border-b border-gray-100 flex items-center justify-between">
                    <div>
                        <h2 className="text-xl font-semibold text-gray-900">Edit Template</h2>
                        <p className="text-sm text-gray-500">Modify template metadata and content</p>
                    </div>
                    <button className="p-2 text-gray-400 hover:bg-gray-100 rounded-lg" onClick={() => setIsEditDrawerOpen(false)}>
                        <X size={20} />
                    </button>
                </div>
                <div className="flex-1 overflow-y-auto p-6 space-y-6">
                    <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-gray-500 uppercase">Title</label>
                            <input
                                type="text"
                                value={editDraft.title}
                                onChange={(e) => setEditDraft((prev) => ({ ...prev, title: e.target.value }))}
                                className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                            />
                        </div>
                        <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-gray-500 uppercase">Slug</label>
                            <input
                                type="text"
                                value={editDraft.slug}
                                onChange={(e) => setEditDraft((prev) => ({ ...prev, slug: e.target.value }))}
                                className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-400 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                            />
                        </div>
                    </div>
                    <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-gray-500 uppercase">Category</label>
                        <select
                            value={editDraft.category || "General"}
                            onChange={(e) => setEditDraft((prev) => ({ ...prev, category: e.target.value }))}
                            className="w-full h-9 rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none"
                        >
                            {DEFAULT_CATEGORIES.map((cat) => (
                                <option key={cat} value={cat}>{cat}</option>
                            ))}
                        </select>
                    </div>
                    <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-gray-500 uppercase">Template Body</label>
                        <textarea
                            value={editDraft.body}
                            onChange={(e) => setEditDraft((prev) => ({ ...prev, body: e.target.value }))}
                            rows={12}
                            className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition leading-relaxed"
                        />
                    </div>
                    <div className="flex items-center gap-3 p-4 bg-gray-50 rounded-xl">
                        <label className="relative inline-flex items-center cursor-pointer">
                            <input
                                type="checkbox"
                                checked={editDraft.is_active}
                                onChange={(e) => setEditDraft((prev) => ({ ...prev, is_active: e.target.checked }))}
                                className="sr-only peer"
                            />
                            <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                        </label>
                        <span className="text-sm font-medium text-gray-700">Template Active</span>
                    </div>
                </div>
                <div className="p-6 border-t border-gray-100 flex items-center justify-between bg-gray-50">
                    <button
                        onClick={() => void handleDeleteTemplate()}
                        className="border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 rounded-lg px-3 py-1.5 text-sm font-medium flex items-center gap-2"
                    >
                        <X size={16} />
                        Delete Template
                    </button>
                    <div className="flex gap-3">
                        <button
                            onClick={() => setIsEditDrawerOpen(false)}
                            className="border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 rounded-lg px-4 py-2 text-sm font-medium"
                        >
                            Cancel
                        </button>
                        <button
                            onClick={() => void handleUpdateTemplate()}
                            disabled={updateMutation.isPending}
                            className="bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-2 rounded-lg font-medium text-sm transition-all disabled:opacity-50"
                        >
                            {updateMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : "Save Changes"}
                        </button>
                    </div>
                </div>
            </aside>
        </DashboardLayout>
    );
}
