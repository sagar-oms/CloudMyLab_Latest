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
    L1_SUPPORT: "bg-blue-900/40 text-blue-300 border-blue-800",
    L2_SUPPORT: "bg-violet-900/40 text-violet-300 border-violet-800",
    ADMIN: "bg-rose-900/40 text-rose-300 border-rose-800",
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
            <div className="w-full max-w-md rounded-xl border border-[#1e3a5f] bg-[#0a1628] shadow-2xl">
                <div className="flex items-center justify-between px-5 py-4 border-b border-[#1e3a5f]">
                    <div className="flex items-center gap-2">
                        <UserPlus className="w-4 h-4 text-blue-400" />
                        <span className="text-sm font-semibold text-slate-100">Provision Internal User</span>
                    </div>
                    <button onClick={onClose} className="text-slate-500 hover:text-slate-200 transition-colors"><X className="w-4 h-4" /></button>
                </div>

                <div className="p-5 space-y-4">
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="block text-xs text-slate-400 mb-1.5">First Name</label>
                            <input
                                value={form.first_name}
                                onChange={(e) => setForm((f) => ({ ...f, first_name: e.target.value }))}
                                className="w-full px-3 py-2 rounded-lg border border-[#1e3a5f] bg-[#060f1e] text-slate-100 text-sm placeholder-slate-600 focus:outline-none focus:border-blue-500"
                                placeholder="Jane"
                            />
                        </div>
                        <div>
                            <label className="block text-xs text-slate-400 mb-1.5">Last Name</label>
                            <input
                                value={form.last_name}
                                onChange={(e) => setForm((f) => ({ ...f, last_name: e.target.value }))}
                                className="w-full px-3 py-2 rounded-lg border border-[#1e3a5f] bg-[#060f1e] text-slate-100 text-sm placeholder-slate-600 focus:outline-none focus:border-blue-500"
                                placeholder="Smith"
                            />
                        </div>
                    </div>

                    <div>
                        <label className="block text-xs text-slate-400 mb-1.5">Work Email <span className="text-red-400">*</span></label>
                        <input
                            type="email"
                            value={form.email}
                            onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                            className="w-full px-3 py-2 rounded-lg border border-[#1e3a5f] bg-[#060f1e] text-slate-100 text-sm placeholder-slate-600 focus:outline-none focus:border-blue-500"
                            placeholder="jane@company.com"
                        />
                    </div>

                    <div>
                        <label className="block text-xs text-slate-400 mb-1.5">Role <span className="text-red-400">*</span></label>
                        <select
                            value={form.role}
                            onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
                            className="w-full px-3 py-2 rounded-lg border border-[#1e3a5f] bg-[#060f1e] text-slate-100 text-sm focus:outline-none focus:border-blue-500"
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
                            className="w-4 h-4 rounded border-[#1e3a5f] bg-[#060f1e] accent-blue-500"
                        />
                        <span className="text-sm text-slate-300">Send invite email with credentials</span>
                    </label>

                    {error && (
                        <div className="text-xs text-red-400 bg-red-900/20 border border-red-800 rounded px-3 py-2">{error}</div>
                    )}
                </div>

                <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-[#1e3a5f]">
                    <button onClick={onClose} className="px-4 py-2 rounded-lg border border-[#1e3a5f] text-slate-300 text-sm hover:bg-[#0f2247] transition-colors">Cancel</button>
                    <button
                        onClick={() => mutation.mutate()}
                        disabled={!form.email || mutation.isPending}
                        className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium disabled:opacity-50 transition-colors"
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
            <div className="min-h-screen bg-[#060f1e] p-6">
                {/* Header */}
                <div className="flex items-center justify-between mb-6">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-violet-600/20 border border-violet-700/40 flex items-center justify-center">
                            <UserCog className="w-5 h-5 text-violet-400" />
                        </div>
                        <div>
                            <h1 className="text-2xl font-bold text-slate-100">Internal Users</h1>
                            <p className="text-sm text-slate-400 mt-0.5">Manage staff accounts, roles and access</p>
                        </div>
                    </div>
                    <button
                        onClick={() => setShowProvision(true)}
                        className="flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors"
                    >
                        <UserPlus className="w-4 h-4" />
                        Provision User
                    </button>
                </div>

                {/* Stats cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
                    <div className="rounded-xl border border-[#1e3a5f] bg-[#0a1628] p-5">
                        <div className="flex items-center justify-between mb-3">
                            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Total Staff</span>
                            <div className="w-8 h-8 rounded-lg bg-violet-900/40 flex items-center justify-center">
                                <Users className="w-4 h-4 text-violet-400" />
                            </div>
                        </div>
                        <div className="text-3xl font-bold text-slate-100">{totalUsers.toLocaleString()}</div>
                        <div className="text-xs text-slate-500 mt-1">All internal accounts</div>
                    </div>

                    <div className="rounded-xl border border-[#1e3a5f] bg-[#0a1628] p-5">
                        <div className="flex items-center justify-between mb-3">
                            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Active Staff</span>
                            <div className="w-8 h-8 rounded-lg bg-emerald-900/40 flex items-center justify-center">
                                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                            </div>
                        </div>
                        <div className="text-3xl font-bold text-slate-100">{activeCount}</div>
                        <div className="text-xs text-slate-500 mt-1">Currently active accounts</div>
                    </div>

                    <div className="rounded-xl border border-[#1e3a5f] bg-[#0a1628] p-5">
                        <div className="flex items-center justify-between mb-3">
                            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Open Tickets (Team)</span>
                            <div className="w-8 h-8 rounded-lg bg-amber-900/40 flex items-center justify-center">
                                <Activity className="w-4 h-4 text-amber-400" />
                            </div>
                        </div>
                        <div className="text-3xl font-bold text-slate-100">{totalOpenTickets}</div>
                        <div className="text-xs text-slate-500 mt-1">Across visible page</div>
                    </div>
                </div>

                {/* Table */}
                <div className="rounded-xl border border-[#1e3a5f] bg-[#0a1628] overflow-hidden">
                    {/* Toolbar */}
                    <div className="flex items-center justify-between px-4 py-3 border-b border-[#1e3a5f]">
                        <div className="relative w-80">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => handleSearchChange(e.target.value)}
                                placeholder="Search by name or email…"
                                className="w-full pl-9 pr-4 py-2 rounded-lg border border-[#1e3a5f] bg-[#060f1e] text-slate-100 text-sm placeholder-slate-600 focus:outline-none focus:border-blue-500"
                            />
                        </div>
                        <div className="flex items-center gap-2">
                            <button className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#1e3a5f] bg-transparent text-slate-400 text-xs hover:bg-[#0f2247] transition-colors">
                                <SlidersHorizontal className="w-3.5 h-3.5" /> Filter
                            </button>
                            <button className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#1e3a5f] bg-transparent text-slate-400 text-xs hover:bg-[#0f2247] transition-colors">
                                <Download className="w-3.5 h-3.5" /> Export
                            </button>
                        </div>
                    </div>

                    <table className="w-full text-sm">
                        <thead>
                            <tr className="border-b border-[#1e3a5f]">
                                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Staff Member</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Role</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Status</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Open Tickets</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Last Login</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Joined</th>
                                <th className="px-4 py-3" />
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1e3a5f]">
                            {isLoading ? (
                                <tr>
                                    <td colSpan={7} className="py-16 text-center text-slate-400">
                                        <Loader2 className="inline w-5 h-5 animate-spin mr-2" />Loading…
                                    </td>
                                </tr>
                            ) : !data?.results?.length ? (
                                <tr>
                                    <td colSpan={7} className="py-16 text-center text-slate-500">No internal users found.</td>
                                </tr>
                            ) : (
                                data.results.map((u) => (
                                    <tr
                                        key={u.id}
                                        onClick={() => router.push(`/admin/internal-users/${u.id}`)}
                                        className="hover:bg-[#0f2247] cursor-pointer transition-colors"
                                    >
                                        <td className="px-4 py-3.5">
                                            <div className="flex items-center gap-3">
                                                <RoleAvatar role={u.role as any} seed={u.full_name || u.email} size="sm" />
                                                <div>
                                                    <div className="font-medium text-slate-100">{u.full_name || "—"}</div>
                                                    <div className="text-xs text-slate-500">{u.email}</div>
                                                </div>
                                            </div>
                                        </td>
                                            <td className="px-4 py-3.5">
                                                <span className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold border ${ROLE_STYLES[u.role] ?? "bg-slate-700/40 text-slate-400 border-slate-600"}`}>
                                                    {ROLE_LABELS[u.role] ?? u.role}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3.5">
                                                {u.is_active ? (
                                                    <span className="flex items-center gap-1.5 text-emerald-400 text-xs font-medium">
                                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />Active
                                                    </span>
                                                ) : (
                                                    <span className="flex items-center gap-1.5 text-red-400 text-xs font-medium">
                                                        <span className="w-1.5 h-1.5 rounded-full bg-red-400" />Suspended
                                                    </span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3.5">
                                                <span className={`text-sm font-semibold ${u.open_tickets > 0 ? "text-amber-400" : "text-slate-500"}`}>
                                                    {u.open_tickets}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3.5 text-slate-400 text-xs">{timeAgo(u.last_login)}</td>
                                            <td className="px-4 py-3.5 text-slate-400 text-xs">
                                                {new Date(u.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                                            </td>
                                            <td className="px-4 py-3.5">
                                                <ChevronRight className="w-4 h-4 text-slate-600" />
                                            </td>
                                        </tr>
                                ))
                            )}
                        </tbody>
                    </table>

                    {/* Footer */}
                    <div className="flex items-center justify-between px-4 py-3 border-t border-[#1e3a5f] text-xs text-slate-500">
                        <span>
                            {data ? `Showing ${(page - 1) * 20 + 1}–${Math.min(page * 20, data.count)} of ${data.count} users` : "—"}
                        </span>
                        {totalPages > 1 && (
                            <div className="flex gap-2">
                                <button
                                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                                    disabled={page === 1}
                                    className="px-3 py-1.5 rounded border border-[#1e3a5f] disabled:opacity-40 hover:bg-[#0f2247] transition-colors text-slate-300"
                                >
                                    Previous
                                </button>
                                <button
                                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                                    disabled={page === totalPages}
                                    className="px-3 py-1.5 rounded border border-[#1e3a5f] disabled:opacity-40 hover:bg-[#0f2247] transition-colors text-slate-300"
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
