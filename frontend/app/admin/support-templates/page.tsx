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
    Account: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300",
    Billing: "bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-300",
    Technical: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
    General: "bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-300",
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
                    <p className="text-sm">You are not signed in. Use staff login to access Support template configuration.</p>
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
            <div className="mx-auto max-w-7xl px-6">
                <header className="border-b border-[#1f3158] bg-white/50 dark:bg-[#0f172a]/50 backdrop-blur-md sticky top-0 z-30">
                    <div className="max-w-7xl mx-auto h-16 flex items-center justify-between">
                        <div className="flex items-center gap-3">
                            <div className="bg-[#6366f1] p-2 rounded-lg">
                                <FileText className="text-white" size={20} />
                            </div>
                            <div>
                                <h1 className="text-lg font-bold tracking-tight text-white">Support Templates</h1>
                                <p className="text-xs text-slate-400">Manage canned responses for support tickets</p>
                            </div>
                        </div>
                        <div className="flex items-center gap-3">
                            <button
                                onClick={() => void refreshAll()}
                                className="p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
                            >
                                <RefreshCcw size={18} className={cn(templatesQuery.isFetching && "animate-spin")} />
                            </button>
                            <button
                                onClick={() => setIsAddModalOpen(true)}
                                className="bg-[#6366f1] hover:bg-indigo-600 text-white px-4 py-2 rounded-lg font-medium text-sm flex items-center gap-2 transition-all shadow-lg shadow-indigo-500/20"
                            >
                                <Plus size={16} />
                                Add Template
                            </button>
                        </div>
                    </div>
                </header>

                <main className="py-8">
                    {feedback && (
                        <div className="mb-6 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">
                            {feedback}
                        </div>
                    )}
                    {errorMessage && (
                        <div className="mb-6 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
                            {errorMessage}
                        </div>
                    )}

                    <div className="mb-6 flex flex-col md:flex-row gap-4 items-center justify-between">
                        <div className="relative w-full md:w-96">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Search by title, slug or content..."
                                className="w-full pl-10 pr-4 py-2 bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-[#1e293b] rounded-xl focus:ring-2 focus:ring-[#6366f1]/50 focus:border-[#6366f1] transition-all text-sm outline-none text-slate-900 dark:text-slate-100"
                            />
                        </div>
                        <div className="flex items-center gap-2 text-sm text-slate-500">
                            <span>Showing <span className="font-semibold text-slate-900 dark:text-white">{filteredTemplates.length}</span> templates</span>
                        </div>
                    </div>

                    <div className="bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-[#1e293b] rounded-xl overflow-hidden shadow-sm">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="bg-slate-50 dark:bg-[#0f172a]/50 border-b border-slate-200 dark:border-[#1e293b]">
                                    <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Title</th>
                                    <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Slug</th>
                                    <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Category</th>
                                    <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Status</th>
                                    <th className="px-6 py-4 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-[#1e293b]">
                                {templatesQuery.isLoading && (
                                    <tr>
                                        <td colSpan={5} className="px-6 py-8 text-center">
                                            <Loader2 className="mr-2 inline animate-spin text-slate-400" size={16} />
                                            <span className="text-slate-400">Loading templates...</span>
                                        </td>
                                    </tr>
                                )}
                                {!templatesQuery.isLoading && filteredTemplates.length === 0 && (
                                    <tr>
                                        <td colSpan={5} className="px-6 py-8 text-center text-slate-400">
                                            {searchQuery ? "No templates match your search." : "No support templates configured yet."}
                                        </td>
                                    </tr>
                                )}
                                {filteredTemplates.map((template) => (
                                    <tr 
                                        key={template.id} 
                                        className="group hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer transition-colors"
                                        onClick={() => openEditDrawer(template)}
                                    >
                                        <td className="px-6 py-4">
                                            <div className="font-medium text-slate-900 dark:text-slate-200">{template.title}</div>
                                        </td>
                                        <td className="px-6 py-4">
                                            <span className="font-mono text-xs px-2 py-1 bg-slate-100 dark:bg-slate-800 rounded text-slate-600 dark:text-slate-400">{template.slug}</span>
                                        </td>
                                        <td className="px-6 py-4">
                                            <span className={cn(
                                                "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium",
                                                CATEGORY_COLORS[template.category || "General"] || CATEGORY_COLORS["General"]
                                            )}>
                                                {template.category || "General"}
                                            </span>
                                        </td>
                                        <td className="px-6 py-4 text-sm">
                                            <div className="flex items-center gap-2">
                                                <span className={cn("h-2 w-2 rounded-full", template.is_active ? "bg-emerald-500" : "bg-slate-400")}></span>
                                                <span className="text-slate-600 dark:text-slate-400">{template.is_active ? "Active" : "Inactive"}</span>
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 text-right">
                                            <button
                                                className="p-2 opacity-0 group-hover:opacity-100 text-slate-400 hover:text-[#6366f1] transition-all"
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
                    <div className="absolute inset-0 bg-slate-950/60 backdrop-blur-md" onClick={() => setIsAddModalOpen(false)}></div>
                    <div className="bg-white dark:bg-[#0f172a] w-full max-w-lg rounded-2xl shadow-2xl relative overflow-hidden border border-slate-200 dark:border-[#1e293b]">
                        <div className="p-6 border-b border-slate-200 dark:border-[#1e293b] flex items-center justify-between">
                            <h3 className="text-xl font-bold text-slate-900 dark:text-white">New Support Template</h3>
                            <button className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200" onClick={() => setIsAddModalOpen(false)}>
                                <X size={20} />
                            </button>
                        </div>
                        <div className="p-6 space-y-4">
                            <div className="space-y-1.5">
                                <label className="text-xs font-semibold text-slate-500 uppercase">Template Title</label>
                                <input
                                    type="text"
                                    value={newTemplate.title}
                                    onChange={(e) => setNewTemplate((prev) => ({ ...prev, title: e.target.value }))}
                                    placeholder="e.g. Refund Policy"
                                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-800 border-none rounded-lg focus:ring-2 focus:ring-[#6366f1] outline-none text-slate-900 dark:text-slate-100"
                                />
                            </div>
                            <div className="space-y-1.5">
                                <label className="text-xs font-semibold text-slate-500 uppercase">Category</label>
                                <select
                                    value={newTemplate.category}
                                    onChange={(e) => setNewTemplate((prev) => ({ ...prev, category: e.target.value }))}
                                    className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-800 border-none rounded-lg focus:ring-2 focus:ring-[#6366f1] outline-none text-slate-900 dark:text-slate-100"
                                >
                                    {DEFAULT_CATEGORIES.map((cat) => (
                                        <option key={cat} value={cat}>{cat}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="space-y-1.5">
                                <label className="text-xs font-semibold text-slate-500 uppercase">Content</label>
                                <textarea
                                    value={newTemplate.body}
                                    onChange={(e) => setNewTemplate((prev) => ({ ...prev, body: e.target.value }))}
                                    placeholder="Write your canned response here..."
                                    rows={6}
                                    className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#6366f1] outline-none text-sm text-slate-900 dark:text-slate-100"
                                />
                            </div>
                            <div className="flex items-center gap-3 p-4 bg-slate-50 dark:bg-slate-800/50 rounded-xl">
                                <label className="relative inline-flex items-center cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={newTemplate.is_active}
                                        onChange={(e) => setNewTemplate((prev) => ({ ...prev, is_active: e.target.checked }))}
                                        className="sr-only peer"
                                    />
                                    <div className="w-11 h-6 bg-slate-200 dark:bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#6366f1]"></div>
                                </label>
                                <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Template Active</span>
                            </div>
                        </div>
                        <div className="p-6 bg-slate-50 dark:bg-slate-900/50 flex justify-end gap-3">
                            <button
                                onClick={() => setIsAddModalOpen(false)}
                                className="px-4 py-2 text-slate-600 dark:text-slate-300 font-medium text-sm hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={() => void handleAddTemplate()}
                                disabled={createMutation.isPending}
                                className="bg-[#6366f1] hover:bg-indigo-600 disabled:bg-[#4f46e5]/50 text-white px-6 py-2 rounded-lg font-medium text-sm shadow-lg shadow-indigo-500/20 transition-all"
                            >
                                {createMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : "Create Template"}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Edit Drawer */}
            <div className={`fixed inset-0 bg-slate-950/40 backdrop-blur-sm z-40 transition-all duration-300 ${isEditDrawerOpen ? "visible" : "hidden"}`} onClick={() => setIsEditDrawerOpen(false)}></div>
            <aside className={`fixed right-0 top-0 h-full w-full max-w-xl bg-white dark:bg-[#0f172a] shadow-2xl z-50 transform transition-transform duration-300 ease-in-out border-l border-slate-200 dark:border-[#1e293b] flex flex-col ${isEditDrawerOpen ? "translate-x-0" : "translate-x-full"}`}>
                <div className="p-6 border-b border-slate-200 dark:border-[#1e293b] flex items-center justify-between">
                    <div>
                        <h2 className="text-xl font-bold text-slate-900 dark:text-white">Edit Template</h2>
                        <p className="text-sm text-slate-500">Modify template metadata and content</p>
                    </div>
                    <button className="p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg" onClick={() => setIsEditDrawerOpen(false)}>
                        <X size={20} />
                    </button>
                </div>
                <div className="flex-1 overflow-y-auto p-6 space-y-6">
                    <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-slate-500 uppercase">Title</label>
                            <input
                                type="text"
                                value={editDraft.title}
                                onChange={(e) => setEditDraft((prev) => ({ ...prev, title: e.target.value }))}
                                className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-800 border-none rounded-lg focus:ring-2 focus:ring-[#6366f1] outline-none text-slate-900 dark:text-slate-100"
                            />
                        </div>
                        <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-slate-500 uppercase">Slug</label>
                            <input
                                type="text"
                                value={editDraft.slug}
                                onChange={(e) => setEditDraft((prev) => ({ ...prev, slug: e.target.value }))}
                                className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-800 border-none rounded-lg focus:ring-2 focus:ring-[#6366f1] outline-none text-slate-400"
                            />
                        </div>
                    </div>
                    <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-slate-500 uppercase">Category</label>
                        <select
                            value={editDraft.category || "General"}
                            onChange={(e) => setEditDraft((prev) => ({ ...prev, category: e.target.value }))}
                            className="w-full px-4 py-2 bg-slate-50 dark:bg-slate-800 border-none rounded-lg focus:ring-2 focus:ring-[#6366f1] outline-none text-slate-900 dark:text-slate-100"
                        >
                            {DEFAULT_CATEGORIES.map((cat) => (
                                <option key={cat} value={cat}>{cat}</option>
                            ))}
                        </select>
                    </div>
                    <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-slate-500 uppercase">Template Body</label>
                        <textarea
                            value={editDraft.body}
                            onChange={(e) => setEditDraft((prev) => ({ ...prev, body: e.target.value }))}
                            rows={12}
                            className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#6366f1] outline-none font-sans leading-relaxed text-sm text-slate-900 dark:text-slate-100"
                        />
                    </div>
                    <div className="flex items-center gap-3 p-4 bg-slate-50 dark:bg-slate-800/50 rounded-xl">
                        <label className="relative inline-flex items-center cursor-pointer">
                            <input
                                type="checkbox"
                                checked={editDraft.is_active}
                                onChange={(e) => setEditDraft((prev) => ({ ...prev, is_active: e.target.checked }))}
                                className="sr-only peer"
                            />
                            <div className="w-11 h-6 bg-slate-200 dark:bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#6366f1]"></div>
                        </label>
                        <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Template Active</span>
                    </div>
                </div>
                <div className="p-6 border-t border-slate-200 dark:border-[#1e293b] flex items-center justify-between bg-slate-50 dark:bg-slate-900/50">
                    <button
                        onClick={() => void handleDeleteTemplate()}
                        className="flex items-center gap-2 text-rose-500 hover:text-rose-600 font-medium text-sm transition-colors"
                    >
                        <X size={16} />
                        Delete Template
                    </button>
                    <div className="flex gap-3">
                        <button
                            onClick={() => setIsEditDrawerOpen(false)}
                            className="px-4 py-2 text-slate-600 dark:text-slate-300 font-medium text-sm hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
                        >
                            Cancel
                        </button>
                        <button
                            onClick={() => void handleUpdateTemplate()}
                            disabled={updateMutation.isPending}
                            className="bg-[#6366f1] hover:bg-indigo-600 disabled:bg-[#4f46e5]/50 text-white px-6 py-2 rounded-lg font-medium text-sm shadow-lg shadow-indigo-500/20 transition-all"
                        >
                            {updateMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : "Save Changes"}
                        </button>
                    </div>
                </div>
            </aside>
        </DashboardLayout>
    );
}
