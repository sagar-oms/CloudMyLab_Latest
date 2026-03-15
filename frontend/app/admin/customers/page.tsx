"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
    Search,
    Users,
    UserPlus,
    Activity,
    CheckCircle2,
    XCircle,
    Loader2,
    ChevronRight,
    Download,
    SlidersHorizontal,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import api from "@/lib/api";

interface Customer {
    id: string;
    email: string;
    full_name: string;
    first_name: string;
    last_name: string;
    phone: string;
    role: string;
    is_active: boolean;
    email_verified: boolean;
    created_at: string;
}

interface PaginatedResponse<T> {
    count: number;
    next: string | null;
    previous: string | null;
    results: T[];
}

function getInitials(name: string, email: string): string {
    if (name.trim()) {
        const parts = name.trim().split(" ");
        return parts.length >= 2
            ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
            : parts[0].slice(0, 2).toUpperCase();
    }
    return email.slice(0, 2).toUpperCase();
}

const AVATAR_COLORS = [
    "bg-blue-600",
    "bg-violet-600",
    "bg-emerald-600",
    "bg-rose-600",
    "bg-amber-600",
    "bg-cyan-600",
    "bg-indigo-600",
    "bg-teal-600",
];

function avatarColor(id: string): string {
    let hash = 0;
    for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) & 0xffff;
    return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export default function AdminCustomersPage() {
    const router = useRouter();
    const [search, setSearch] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [page, setPage] = useState(1);

    const handleSearchChange = (value: string) => {
        setSearch(value);
        clearTimeout((window as any)._customerSearchTimeout);
        (window as any)._customerSearchTimeout = setTimeout(() => {
            setDebouncedSearch(value);
            setPage(1);
        }, 400);
    };

    const { data, isLoading } = useQuery<PaginatedResponse<Customer>>({
        queryKey: ["admin", "customers", debouncedSearch, page],
        queryFn: async () => {
            const params = new URLSearchParams({ page: String(page), page_size: "20" });
            if (debouncedSearch) params.set("search", debouncedSearch);
            const res = await api.get<PaginatedResponse<Customer>>(`/api/v1/admin/customers?${params}`);
            return res.data;
        },
    });

    const totalPages = data ? Math.ceil(data.count / 20) : 1;
    const totalCustomers = data?.count ?? 0;

    return (
        <DashboardLayout>
            <div className="min-h-screen bg-[#060f1e] p-6">
                <Breadcrumbs />

                {/* Page header */}
                <div className="flex items-center justify-between mb-6">
                    <div>
                        <h1 className="text-2xl font-bold text-slate-100">Customers</h1>
                        <p className="text-sm text-slate-400 mt-0.5">Search and open a Customer 360 profile to manage accounts</p>
                    </div>
                    <button className="flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors">
                        <UserPlus className="w-4 h-4" />
                        Create Customer
                    </button>
                </div>

                {/* Stats cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
                    <div className="rounded-xl border border-[#1e3a5f] bg-[#0a1628] p-5">
                        <div className="flex items-center justify-between mb-3">
                            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Total Customers</span>
                            <div className="w-8 h-8 rounded-lg bg-blue-900/40 flex items-center justify-center">
                                <Users className="w-4 h-4 text-blue-400" />
                            </div>
                        </div>
                        <div className="text-3xl font-bold text-slate-100">{totalCustomers.toLocaleString()}</div>
                        <div className="text-xs text-slate-500 mt-1">Lifetime active records</div>
                    </div>

                    <div className="rounded-xl border border-[#1e3a5f] bg-[#0a1628] p-5">
                        <div className="flex items-center justify-between mb-3">
                            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Active Sessions</span>
                            <div className="w-8 h-8 rounded-lg bg-emerald-900/40 flex items-center justify-center">
                                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                            </div>
                        </div>
                        <div className="text-3xl font-bold text-slate-100">—</div>
                        <div className="text-xs text-slate-500 mt-1">Real-time engagement</div>
                    </div>

                    <div className="rounded-xl border border-[#1e3a5f] bg-[#0a1628] p-5">
                        <div className="flex items-center justify-between mb-3">
                            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">New Sign-ups</span>
                            <div className="w-8 h-8 rounded-lg bg-violet-900/40 flex items-center justify-center">
                                <UserPlus className="w-4 h-4 text-violet-400" />
                            </div>
                        </div>
                        <div className="text-3xl font-bold text-slate-100">—</div>
                        <div className="text-xs text-slate-500 mt-1">Daily growth metric</div>
                    </div>
                </div>

                {/* Search + table */}
                <div className="rounded-xl border border-[#1e3a5f] bg-[#0a1628] overflow-hidden">
                    {/* Toolbar */}
                    <div className="flex items-center justify-between px-4 py-3 border-b border-[#1e3a5f]">
                        <div className="relative w-80">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => handleSearchChange(e.target.value)}
                                placeholder="Search by name, email, phone, ID..."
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
                                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Customer</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Phone</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Role</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Status</th>
                                <th className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">Joined Date</th>
                                <th className="px-4 py-3" />
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1e3a5f]">
                            {isLoading ? (
                                <tr>
                                    <td colSpan={6} className="py-16 text-center text-slate-400">
                                        <Loader2 className="inline w-5 h-5 animate-spin mr-2" />
                                        Loading…
                                    </td>
                                </tr>
                            ) : !data?.results?.length ? (
                                <tr>
                                    <td colSpan={6} className="py-16 text-center text-slate-500">
                                        No customers found.
                                    </td>
                                </tr>
                            ) : (
                                data.results.map((c) => {
                                    const initials = getInitials(c.full_name, c.email);
                                    const color = avatarColor(c.id);
                                    return (
                                        <tr
                                            key={c.id}
                                            onClick={() => router.push(`/admin/customers/${c.id}`)}
                                            className="hover:bg-[#0f2247] cursor-pointer transition-colors"
                                        >
                                            <td className="px-4 py-3.5">
                                                <div className="flex items-center gap-3">
                                                    <div className={`w-9 h-9 rounded-full ${color} flex items-center justify-center flex-shrink-0`}>
                                                        <span className="text-xs font-bold text-white">{initials}</span>
                                                    </div>
                                                    <div>
                                                        <div className="font-medium text-slate-100">{c.full_name || "—"}</div>
                                                        <div className="text-xs text-slate-500">{c.email}</div>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-4 py-3.5 text-slate-300">{c.phone || "—"}</td>
                                            <td className="px-4 py-3.5">
                                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-blue-900/40 text-blue-300 border border-blue-800">
                                                    {c.role}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3.5">
                                                {c.is_active ? (
                                                    <span className="flex items-center gap-1.5 text-emerald-400 text-xs font-medium">
                                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                                                        Active
                                                    </span>
                                                ) : (
                                                    <span className="flex items-center gap-1.5 text-red-400 text-xs font-medium">
                                                        <span className="w-1.5 h-1.5 rounded-full bg-red-400" />
                                                        Suspended
                                                    </span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3.5 text-slate-400 text-xs">
                                                {new Date(c.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                                            </td>
                                            <td className="px-4 py-3.5">
                                                <ChevronRight className="w-4 h-4 text-slate-600" />
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>

                    {/* Footer */}
                    <div className="flex items-center justify-between px-4 py-3 border-t border-[#1e3a5f] text-xs text-slate-500">
                        <span>
                            {data
                                ? `Showing ${(page - 1) * 20 + 1} to ${Math.min(page * 20, data.count)} of ${data.count} customers`
                                : "—"}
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
        </DashboardLayout>
    );
}
