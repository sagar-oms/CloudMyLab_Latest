"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
    Search,
    Users,
    UserPlus,
    ChevronRight,
    Download,
    SlidersHorizontal,
    Loader2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { StatCard } from "@/components/ui/StatCard";
import { StatusBadge } from "@/components/ui/StatusBadge";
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
    "bg-blue-600", "bg-violet-600", "bg-emerald-600", "bg-rose-600",
    "bg-amber-600", "bg-cyan-600", "bg-indigo-600", "bg-teal-600",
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
            <div className="space-y-6">
                {/* Page Header */}
                <div className="flex items-center justify-between">
                    <div>
                        <h1 className="text-2xl font-semibold text-gray-900">Customers 360</h1>
                        <p className="mt-0.5 text-sm text-gray-500">Search and manage all customer accounts</p>
                    </div>
                    <button className="flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700 transition-colors">
                        <UserPlus className="h-4 w-4" />
                        Create Customer
                    </button>
                </div>

                {/* Stat Cards */}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <StatCard
                        label="Total Customers"
                        value={totalCustomers.toLocaleString()}
                        subLabel="Lifetime active records"
                        icon={Users}
                        color="indigo"
                        loading={isLoading}
                    />
                    <StatCard
                        label="Active Sessions"
                        value="—"
                        subLabel="Real-time engagement"
                        icon={Users}
                        color="emerald"
                    />
                    <StatCard
                        label="New Sign-ups"
                        value="—"
                        subLabel="Daily growth metric"
                        icon={UserPlus}
                        color="violet"
                    />
                </div>

                {/* Table Card */}
                <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
                    {/* Toolbar */}
                    <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
                        <div className="relative w-80">
                            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
                            <input
                                type="text"
                                value={search}
                                onChange={(e) => handleSearchChange(e.target.value)}
                                placeholder="Search by name, email, phone, ID…"
                                className="w-full rounded-xl border border-gray-200 bg-gray-50 py-2 pl-9 pr-4 text-sm text-gray-900 placeholder-gray-400 focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                            />
                        </div>
                        <div className="flex items-center gap-2">
                            <button className="flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-600 hover:bg-gray-50 transition-colors">
                                <SlidersHorizontal className="h-3.5 w-3.5" /> Filter
                            </button>
                            <button className="flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-600 hover:bg-gray-50 transition-colors">
                                <Download className="h-3.5 w-3.5" /> Export
                            </button>
                        </div>
                    </div>

                    {/* Table */}
                    <table className="w-full">
                        <thead>
                            <tr className="border-b border-gray-50">
                                <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Customer</th>
                                <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Phone</th>
                                <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Role</th>
                                <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Status</th>
                                <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Joined</th>
                                <th className="px-5 py-3" />
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {isLoading ? (
                                <tr>
                                    <td colSpan={6} className="py-16 text-center text-sm text-gray-400">
                                        <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
                                        Loading…
                                    </td>
                                </tr>
                            ) : !data?.results?.length ? (
                                <tr>
                                    <td colSpan={6} className="py-16 text-center text-sm text-gray-400">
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
                                            className="cursor-pointer hover:bg-gray-50 transition-colors"
                                        >
                                            <td className="px-5 py-3.5">
                                                <div className="flex items-center gap-3">
                                                    <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${color}`}>
                                                        <span className="text-xs font-bold text-white">{initials}</span>
                                                    </div>
                                                    <div>
                                                        <p className="text-sm font-medium text-gray-900">{c.full_name || "—"}</p>
                                                        <p className="text-xs text-gray-400">{c.email}</p>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-5 py-3.5 text-sm text-gray-600">{c.phone || "—"}</td>
                                            <td className="px-5 py-3.5">
                                                <StatusBadge status={c.role} variant="indigo" />
                                            </td>
                                            <td className="px-5 py-3.5">
                                                <StatusBadge
                                                    status={c.is_active ? "Active" : "Suspended"}
                                                    variant={c.is_active ? "emerald" : "red"}
                                                />
                                            </td>
                                            <td className="px-5 py-3.5 text-sm text-gray-400">
                                                {new Date(c.created_at).toLocaleDateString("en-US", {
                                                    month: "short", day: "numeric", year: "numeric",
                                                })}
                                            </td>
                                            <td className="px-5 py-3.5">
                                                <ChevronRight className="h-4 w-4 text-gray-300" />
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>

                    {/* Pagination Footer */}
                    <div className="flex items-center justify-between border-t border-gray-100 px-5 py-3">
                        <span className="text-xs text-gray-400">
                            {data
                                ? `Showing ${(page - 1) * 20 + 1}–${Math.min(page * 20, data.count)} of ${data.count} customers`
                                : "—"}
                        </span>
                        {totalPages > 1 && (
                            <div className="flex gap-2">
                                <button
                                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                                    disabled={page === 1}
                                    className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 disabled:opacity-40 hover:bg-gray-50 transition-colors"
                                >
                                    Previous
                                </button>
                                <button
                                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                                    disabled={page === totalPages}
                                    className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 disabled:opacity-40 hover:bg-gray-50 transition-colors"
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
