"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
    Search,
    UserCog,
    Users,
    Activity,
    ChevronRight,
    Loader2,
    SlidersHorizontal,
    Download,
    X,
    UserPlus,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { RoleAvatar } from "@/components/ui/Avatar";
import api from "@/lib/api";

// ─── Types ────────────────────────────────────────────────────────────────────

interface InternalUser {
    id: string;
    email: string;
    full_name: string;
    role: string;
    is_active: boolean;
    last_login: string | null;
    created_at: string;
    open_tickets: number;
}

interface PaginatedResponse<T> {
    count: number;
    next: string | null;
    previous: string | null;
    results: T[];
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const ROLE_STYLES: Record<string, string> = {
    L1_SUPPORT: "bg-blue-50 text-blue-700 border-blue-200",
    L2_SUPPORT: "bg-violet-50 text-violet-700 border-violet-200",
    ADMIN: "bg-red-50 text-red-700 border-red-200",
};

const ROLE_LABELS: Record<string, string> = {
    L1_SUPPORT: "L1 Support",
    L2_SUPPORT: "L2 Support",
    ADMIN: "Admin",
};

function timeAgo(dateStr: string | null): string {
    if (!dateStr) return "Never";
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    return `${Math.floor(hrs / 24)}d ago`;
}

// ─── Provision Modal ──────────────────────────────────────────────────────────

function ProvisionModal({ onClose, onSuccess }: { onClose: () => void; onSuccess: () => void }) {
    const [form, setForm] = useState({
        first_name: "",
        last_name: "",
        email: "",
        role: "L1_SUPPORT",
        send_invite: true,
    });
    const [error, setError] = useState<string | null>(null);

    const mutation = useMutation({
        mutationFn: async () => {
            const res = await api.post("/api/v1/admin/internal-users", form);
            return res.data;
        },
        onSuccess: () => { onSuccess(); onClose(); },
        onError: (err: any) => setError(err?.response?.data?.detail ?? "Something went wrong."),
    });

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
            <div className="w-full max-w-md rounded-2xl border border-gray-100 bg-white shadow-sm">
                <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
                    <div className="flex items-center gap-2">
                        <UserPlus className="w-4 h-4 text-indigo-600" />
                        <span className="text-sm font-semibold text-gray-900">Provision Internal User</span>
                    </div>
                    <button onClick={onClose} className="text-gray-400 hover:text-gray-700 transition-colors"><X className="w-4 h-4" /></button>
                </div>

                <div className="p-5 space-y-4">
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs text-gray-500 mb-1.5">First Name</label>
                            <input
                                value={form.first_name}
                                onChange={(e) => setForm((f) => ({ ...f, first_name: e.target.value }))}
                                className="w-full h-9 rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                placeholder="Jane"
                            />
                        </div>
                        <div>
                            <label className="block text-xs text-gray-500 mb-1.5">Last Name</label>
                            <input
                                value={form.last_name}
                                onChange={(e) => setForm((f) => ({ ...f, last_name: e.target.value }))}
                                className="w-full h-9 rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                placeholder="Smith"
                            />
                        </div>
                    </div>

                    <div>
                        <label className="block text-xs text-gray-500 mb-1.5">Work Email <span className="text-red-500">*</span></label>
                        <input
                            type="email"
                            value={form.email}
                            onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                            className="w-full h-9 rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                            placeholder="jane@company.com"
                        />
                    </div>

                    <div>
                        <label className="block text-xs text-gray-500 mb-1.5">Role <span className="text-red-500">*</span></label>
                        <select
                            value={form.role}
                            onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
                            className="w-full h-9 rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                        >
                            <option value="L1_SUPPORT">L1 Support</option>
                            <option value="L2_SUPPORT">L2 Support</option>
                            <option value="ADMIN">Admin</option>
                        </select>
                    </div>

                    <label className="flex items-center gap-3 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={form.send_invite}
                            onChange={(e) => setForm((f) => ({ ...f, send_invite: e.target.checked }))}
                            className="w-4 h-4 rounded border-gray-200 accent-indigo-600"
                        />
                        <span className="text-sm text-gray-700">Send invite email with credentials</span>
                    </label>

                    {error && (
                        <div className="text-xs border border-red-200 bg-red-50 text-red-700 rounded-lg px-3 py-2">{error}</div>
                    )}
                </div>

                <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-gray-100">
                    <button onClick={onClose} className="px-4 py-2 rounded-lg border border-gray-200 text-gray-700 text-sm hover:bg-gray-50 transition-colors">Cancel</button>
                    <button
                        onClick={() => mutation.mutate()}
                        disabled={!form.email || mutation.isPending}
                        className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50 transition-colors"
                    >
                        {mutation.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        Provision User
                    </button>
                </div>
            </div>
        </div>
    );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function InternalUsersPage() {
    const router = useRouter();
    const queryClient = useQueryClient();
    const [search, setSearch] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [page, setPage] = useState(1);
    const [showProvision, setShowProvision] = useState(false);

    const handleSearchChange = (value: string) => {
        setSearch(value);
        clearTimeout((window as any)._internalSearchTimeout);
        (window as any)._internalSearchTimeout = setTimeout(() => {
            setDebouncedSearch(value);
            setPage(1);
        }, 400);
    };

    const { data, isLoading } = useQuery<PaginatedResponse<InternalUser>>({
        queryKey: ["admin", "internal-users", debouncedSearch, page],
        queryFn: async () => {
            const params = new URLSearchParams({ page: String(page), page_size: "20" });
            if (debouncedSearch) params.set("search", debouncedSearch);
            const res = await api.get<PaginatedResponse<InternalUser>>(`/api/v1/admin/internal-users?${params}`);
            return res.data;
        },
    });

    const totalPages = data ? Math.ceil(data.count / 20) : 1;
    const totalUsers = data?.count ?? 0;
    const activeCount = data?.results.filter((u) => u.is_active).length ?? 0;
    const totalOpenTickets = data?.results.reduce((s, u) => s + u.open_tickets, 0) ?? 0;

    return (
        <DashboardLayout>
            <div className="min-h-screen bg-gray-50 p-6">
                {/* Header */}
                <div className="flex items-center justify-between mb-6">
                    <div>
                        <h1 className="text-2xl font-semibold text-gray-900">Internal Users</h1>
                        <p className="text-sm text-gray-500">Manage staff accounts, roles and access</p>
                    </div>
                    <button
                        onClick={() => setShowProvision(true)}
                        className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg px-4 py-2 text-sm font-medium transition-colors"
                    >
                        <UserPlus className="w-4 h-4" />
                        Provision User
                    </button>
                </div>

                {/* Stats cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
                    <div className="rounded-2xl border border-gray-100 bg-white shadow-sm p-5">
                        <div className="flex items-center justify-between mb-3">
                            <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Total Staff</span>
                            <div className="w-8 h-8 rounded-lg bg-violet-50 flex items-center justify-center">
                                <Users className="w-4 h-4 text-violet-600" />
                            </div>
                        </div>
                        <div className="text-3xl font-bold text-gray-900">{totalUsers.toLocaleString()}</div>
                        <div className="text-xs text-gray-400 mt-1">All internal accounts</div>
                    </div>

                    <div className="rounded-2xl border border-gray-100 bg-white shadow-sm p-5">
                        <div className="flex items-center justify-between mb-3">
                            <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Active Staff</span>
                            <div className="w-8 h-8 rounded-xl bg-emerald-50 flex items-center justify-center">
                                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                            </div>
                        </div>
                        <div className="text-3xl font-bold text-gray-900">{activeCount}</div>
                        <div className="text-xs text-gray-400 mt-1">Currently active accounts</div>
                    </div>

                    <div className="rounded-2xl border border-gray-100 bg-white shadow-sm p-5">
                        <div className="flex items-center justify-between mb-3">
                            <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Open Tickets (Team)</span>
                            <div className="w-8 h-8 rounded-lg bg-amber-50 flex items-center justify-center">
                                <Activity className="w-4 h-4 text-amber-500" />
                            </div>
                        </div>
                        <div className="text-3xl font-bold text-gray-900">{totalOpenTickets}</div>
                        <div className="text-xs text-gray-400 mt-1">Across visible page</div>
                    </div>
                </div>

                {/* Table */}
                <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
                    {/* Toolbar */}
                    <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
                        <div className="relative w-80">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => handleSearchChange(e.target.value)}
                                placeholder="Search by name or email…"
                                className="w-full pl-9 pr-4 h-9 rounded-xl border border-gray-200 bg-gray-50 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                            />
                        </div>
                        <div className="flex items-center gap-2">
                            <button className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 bg-white text-gray-500 text-xs hover:bg-gray-50 transition-colors">
                                <SlidersHorizontal className="w-3.5 h-3.5" /> Filter
                            </button>
                            <button className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 bg-white text-gray-500 text-xs hover:bg-gray-50 transition-colors">
                                <Download className="w-3.5 h-3.5" /> Export
                            </button>
                        </div>
                    </div>

                    <table className="w-full text-sm">
                        <thead>
                            <tr className="border-b border-gray-50">
                                <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Staff Member</th>
                                <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Role</th>
                                <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Status</th>
                                <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Open Tickets</th>
                                <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Last Login</th>
                                <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Joined</th>
                                <th className="px-5 py-3" />
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {isLoading ? (
                                <tr>
                                    <td colSpan={7} className="py-16 text-center text-gray-400">
                                        <Loader2 className="inline w-5 h-5 animate-spin mr-2" />Loading…
                                    </td>
                                </tr>
                            ) : !data?.results?.length ? (
                                <tr>
                                    <td colSpan={7} className="py-16 text-center text-gray-400">No internal users found.</td>
                                </tr>
                            ) : (
                                data.results.map((u) => (
                                    <tr
                                        key={u.id}
                                        onClick={() => router.push(`/admin/internal-users/${u.id}`)}
                                        className="hover:bg-gray-50 transition-colors cursor-pointer"
                                    >
                                        <td className="px-5 py-3.5 text-sm text-gray-700">
                                            <div className="flex items-center gap-3">
                                                <RoleAvatar role={u.role as any} seed={u.full_name || u.email} size="sm" />
                                                <div>
                                                    <div className="font-medium text-gray-900">{u.full_name || "—"}</div>
                                                    <div className="text-xs text-gray-400">{u.email}</div>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="px-5 py-3.5 text-sm text-gray-700">
                                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold border ${ROLE_STYLES[u.role] ?? "bg-gray-50 text-gray-500 border-gray-200"}`}>
                                                {ROLE_LABELS[u.role] ?? u.role}
                                            </span>
                                        </td>
                                        <td className="px-5 py-3.5 text-sm text-gray-700">
                                            {u.is_active ? (
                                                <span className="flex items-center gap-1.5 text-emerald-600 text-xs font-medium">
                                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />Active
                                                </span>
                                            ) : (
                                                <span className="flex items-center gap-1.5 text-red-600 text-xs font-medium">
                                                    <span className="w-1.5 h-1.5 rounded-full bg-red-500" />Suspended
                                                </span>
                                            )}
                                        </td>
                                        <td className="px-5 py-3.5 text-sm text-gray-700">
                                            <span className={`text-sm font-semibold ${u.open_tickets > 0 ? "text-amber-600" : "text-gray-400"}`}>
                                                {u.open_tickets}
                                            </span>
                                        </td>
                                        <td className="px-5 py-3.5 text-sm text-gray-700">{timeAgo(u.last_login)}</td>
                                        <td className="px-5 py-3.5 text-sm text-gray-700">
                                            {new Date(u.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                                        </td>
                                        <td className="px-5 py-3.5">
                                            <ChevronRight className="w-4 h-4 text-gray-400" />
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>

                    {/* Footer */}
                    <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100 text-xs text-gray-400">
                        <span>
                            {data ? `Showing ${(page - 1) * 20 + 1}–${Math.min(page * 20, data.count)} of ${data.count} users` : "—"}
                        </span>
                        {totalPages > 1 && (
                            <div className="flex gap-2">
                                <button
                                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                                    disabled={page === 1}
                                    className="px-3 py-1.5 rounded border border-gray-200 disabled:opacity-40 hover:bg-gray-50 transition-colors text-gray-700"
                                >
                                    Previous
                                </button>
                                <button
                                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                                    disabled={page === totalPages}
                                    className="px-3 py-1.5 rounded border border-gray-200 disabled:opacity-40 hover:bg-gray-50 transition-colors text-gray-700"
                                >
                                    Next
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {showProvision && (
                <ProvisionModal
                    onClose={() => setShowProvision(false)}
                    onSuccess={() => queryClient.invalidateQueries({ queryKey: ["admin", "internal-users"] })}
                />
            )}
        </DashboardLayout>
    );
}
