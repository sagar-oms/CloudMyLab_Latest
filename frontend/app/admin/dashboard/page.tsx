"use client";

import { useQuery } from "@tanstack/react-query";
import {
    Users,
    ShoppingCart,
    DollarSign,
    MessageSquare,
    Server,
    RefreshCw,
    Activity,
    CheckCircle2,
    XCircle,
    Loader2,
    ChevronRight,
    LayoutDashboard,
    ListChecks,
    FileText,
    CreditCard,
    Eye,
    ClipboardList,
    Radio,
    Shield,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { StatCard } from "@/components/ui/StatCard";
import { StatusBadge } from "@/components/ui/StatusBadge";
import api from "@/lib/api";

// ─── Types ───────────────────────────────────────────────────────────────────

interface DashboardSummary {
    orders: {
        total_today: number;
        total_this_month: number;
        pending: number;
        revenue_today_usd: number;
        revenue_this_month_usd: number;
    };
    customers: {
        total: number;
        new_today: number;
        new_this_month: number;
        active: number;
    };
    support: {
        open: number;
        pending: number;
        urgent: number;
    };
    labs: {
        active_subscriptions: number;
        provisioning_in_progress: number;
    };
}

interface QueueOrder {
    id: string;
    state: string;
    total_amount_usd?: string;
    created_at: string;
    customer: { id: string; email: string; first_name: string; last_name: string };
}

interface Ticket {
    id: string;
    subject: string;
    status: string;
    priority: string;
    created_at: string;
    customer_name?: string;
    customer_email?: string;
}

interface HealthData {
    status: string;
    db: string;
    redis: string;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatUSD(val: number): string {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(val);
}

function timeAgo(dateStr: string): string {
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    return `${Math.floor(hrs / 24)}d ago`;
}

const PRIORITY_DOT: Record<string, string> = {
    URGENT: "bg-red-500",
    HIGH: "bg-orange-500",
    MEDIUM: "bg-amber-400",
    LOW: "bg-gray-300",
};

const QUICK_LINKS = [
    { label: "Customers 360", href: "/admin/customers", icon: Users, gradient: "from-violet-500 to-violet-700" },
    { label: "Support Inbox", href: "/admin/support", icon: MessageSquare, gradient: "from-blue-500 to-blue-700" },
    { label: "Support Queue", href: "/admin/queue", icon: ClipboardList, gradient: "from-indigo-500 to-indigo-700" },
    { label: "Cloud Instances", href: "/admin/cloud-instances", icon: Server, gradient: "from-sky-500 to-sky-700" },
    { label: "Stripe", href: "/admin/stripe", icon: CreditCard, gradient: "from-emerald-500 to-emerald-700" },
    { label: "Observability", href: "/admin/health", icon: Activity, gradient: "from-teal-500 to-teal-700" },
    { label: "Audit Logs", href: "/admin/logs/audit", icon: Shield, gradient: "from-orange-500 to-orange-700" },
    { label: "QA Templates", href: "/admin/qa-templates", icon: ListChecks, gradient: "from-amber-500 to-amber-700" },
    { label: "Support Templates", href: "/admin/support-templates", icon: FileText, gradient: "from-rose-500 to-rose-700" },
    { label: "Watchdog", href: "/admin/watchdog", icon: Radio, gradient: "from-red-500 to-red-700" },
    { label: "Lab Inventory", href: "/admin/labs", icon: Eye, gradient: "from-purple-500 to-purple-700" },
];

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function AdminDashboardPage() {
    const router = useRouter();
    const [refreshKey, setRefreshKey] = useState(0);

    const { data: summary, isLoading: summaryLoading, dataUpdatedAt } = useQuery<DashboardSummary>({
        queryKey: ["admin", "dashboard", "summary", refreshKey],
        queryFn: async () => {
            const res = await api.get<DashboardSummary>("/api/v1/admin/dashboard/summary");
            return res.data;
        },
        staleTime: 30_000,
    });

    const { data: recentOrders } = useQuery<{ results: QueueOrder[]; count: number }>({
        queryKey: ["admin", "dashboard", "orders", refreshKey],
        queryFn: async () => {
            const res = await api.get<{ results: QueueOrder[]; count: number }>(
                "/api/v1/admin/orders/queue?state=ALL&per_page=10"
            );
            return res.data;
        },
        staleTime: 30_000,
    });

    const { data: ticketsData } = useQuery<{ results: Ticket[] }>({
        queryKey: ["admin", "dashboard", "tickets", refreshKey],
        queryFn: async () => {
            const res = await api.get<{ results: Ticket[] }>(
                "/api/v1/admin/support/tickets?status=OPEN&priority=URGENT"
            );
            return res.data;
        },
        staleTime: 30_000,
    });

    const { data: healthData } = useQuery<HealthData>({
        queryKey: ["admin", "dashboard", "health", refreshKey],
        queryFn: async () => {
            const res = await api.get<HealthData>("/api/v1/health");
            return res.data;
        },
        staleTime: 60_000,
    });

    const lastUpdated = dataUpdatedAt ? timeAgo(new Date(dataUpdatedAt).toISOString()) : null;

    return (
        <DashboardLayout>
            <div className="space-y-6">
                {/* Page Header */}
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600">
                            <LayoutDashboard className="h-5 w-5 text-white" />
                        </div>
                        <div>
                            <h1 className="text-2xl font-semibold text-gray-900">Admin Dashboard</h1>
                            <p className="text-sm text-gray-500">
                                {lastUpdated ? `Last updated ${lastUpdated}` : "Loading…"}
                            </p>
                        </div>
                    </div>
                    <button
                        onClick={() => setRefreshKey((k) => k + 1)}
                        className="flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50 transition-colors"
                    >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Refresh
                    </button>
                </div>

                {/* KPI Cards */}
                <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-5">
                    <StatCard
                        label="Active Customers"
                        value={summary?.customers.total.toLocaleString() ?? "—"}
                        subLabel={summary ? `+${summary.customers.new_today} today` : undefined}
                        icon={Users}
                        color="violet"
                        loading={summaryLoading}
                    />
                    <StatCard
                        label="Orders Today"
                        value={summary?.orders.total_today.toLocaleString() ?? "—"}
                        subLabel={summary ? `${summary.orders.pending} pending` : undefined}
                        icon={ShoppingCart}
                        color="indigo"
                        loading={summaryLoading}
                    />
                    <StatCard
                        label="Revenue (MTD)"
                        value={summary ? formatUSD(summary.orders.revenue_this_month_usd) : "—"}
                        subLabel={summary ? `${formatUSD(summary.orders.revenue_today_usd)} today` : undefined}
                        icon={DollarSign}
                        color="emerald"
                        loading={summaryLoading}
                    />
                    <StatCard
                        label="Open Tickets"
                        value={summary?.support.open.toLocaleString() ?? "—"}
                        subLabel={summary?.support.urgent ? `${summary.support.urgent} urgent` : "None urgent"}
                        icon={MessageSquare}
                        color="amber"
                        loading={summaryLoading}
                    />
                    <StatCard
                        label="Active Labs"
                        value={summary?.labs.active_subscriptions.toLocaleString() ?? "—"}
                        subLabel={summary?.labs.provisioning_in_progress
                            ? `${summary.labs.provisioning_in_progress} provisioning`
                            : "None provisioning"}
                        icon={Server}
                        color="sky"
                        loading={summaryLoading}
                    />
                </div>

                {/* Main grid: Recent Orders + Urgent Tickets */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
                    {/* Recent Orders */}
                    <div className="lg:col-span-3 overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
                        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
                            <h2 className="text-base font-semibold text-gray-900">Recent Orders</h2>
                            <Link href="/admin/queue" className="flex items-center gap-1 text-sm text-indigo-600 hover:text-indigo-700 transition-colors">
                                View all <ChevronRight className="h-3.5 w-3.5" />
                            </Link>
                        </div>
                        <table className="w-full">
                            <thead>
                                <tr className="border-b border-gray-50">
                                    <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Customer</th>
                                    <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Status</th>
                                    <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Amount</th>
                                    <th className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">Time</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {!recentOrders?.results?.length ? (
                                    <tr>
                                        <td colSpan={4} className="py-10 text-center text-sm text-gray-400">No recent orders</td>
                                    </tr>
                                ) : (
                                    recentOrders.results.map((order) => (
                                        <tr
                                            key={order.id}
                                            onClick={() => router.push(`/admin/orders/${order.id}`)}
                                            className="cursor-pointer hover:bg-gray-50 transition-colors"
                                        >
                                            <td className="px-5 py-3 text-sm text-gray-700">{order.customer?.email ?? "—"}</td>
                                            <td className="px-5 py-3">
                                                <StatusBadge status={order.state} />
                                            </td>
                                            <td className="px-5 py-3 text-sm tabular-nums text-gray-700">
                                                {order.total_amount_usd ? formatUSD(parseFloat(order.total_amount_usd)) : "—"}
                                            </td>
                                            <td className="px-5 py-3 text-sm text-gray-400">{timeAgo(order.created_at)}</td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* Urgent Tickets */}
                    <div className="lg:col-span-2 overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
                        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
                            <h2 className="text-base font-semibold text-gray-900">Urgent Tickets</h2>
                            <Link href="/admin/support" className="flex items-center gap-1 text-sm text-indigo-600 hover:text-indigo-700 transition-colors">
                                Go to queue <ChevronRight className="h-3.5 w-3.5" />
                            </Link>
                        </div>
                        <div className="divide-y divide-gray-50">
                            {!ticketsData?.results?.length ? (
                                <div className="py-10 text-center text-sm text-gray-400">No urgent open tickets</div>
                            ) : (
                                ticketsData.results.map((ticket) => (
                                    <div
                                        key={ticket.id}
                                        onClick={() => router.push("/admin/support")}
                                        className="flex cursor-pointer items-start gap-3 px-5 py-4 hover:bg-gray-50 transition-colors"
                                    >
                                        <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${PRIORITY_DOT[ticket.priority] ?? "bg-gray-300"}`} />
                                        <div className="min-w-0 flex-1">
                                            <p className="truncate text-sm font-medium text-gray-800">{ticket.subject}</p>
                                            <p className="text-xs text-gray-400 mt-0.5">{ticket.customer_name || "—"} · {timeAgo(ticket.created_at)}</p>
                                        </div>
                                        <StatusBadge status={ticket.priority} />
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>

                {/* Bottom: System Health + Quick Actions */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
                    {/* System Health */}
                    <div className="lg:col-span-2 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
                        <div className="mb-4 flex items-center justify-between">
                            <h2 className="text-base font-semibold text-gray-900">System Health</h2>
                            <Link href="/admin/health" className="flex items-center gap-1 text-sm text-indigo-600 hover:text-indigo-700 transition-colors">
                                Details <ChevronRight className="h-3.5 w-3.5" />
                            </Link>
                        </div>
                        <div className="space-y-3">
                            {[{ label: "Database", key: "db" }, { label: "Redis", key: "redis" }].map(({ label, key }) => {
                                const val = healthData ? ((healthData as unknown) as Record<string, string>)[key] : null;
                                const isOk = val === "ok";
                                return (
                                    <div key={key} className="flex items-center justify-between rounded-xl bg-gray-50 px-4 py-3">
                                        <span className="text-sm font-medium text-gray-700">{label}</span>
                                        <div className="flex items-center gap-2">
                                            {val === null ? (
                                                <Loader2 className="h-4 w-4 animate-spin text-gray-300" />
                                            ) : isOk ? (
                                                <>
                                                    <span className="h-2 w-2 rounded-full bg-emerald-500 shadow-sm shadow-emerald-200" />
                                                    <span className="text-xs font-semibold text-emerald-600">Healthy</span>
                                                </>
                                            ) : (
                                                <>
                                                    <span className="h-2 w-2 rounded-full bg-red-500 shadow-sm shadow-red-200" />
                                                    <span className="text-xs font-semibold text-red-600 capitalize">{val}</span>
                                                </>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                            {healthData && (
                                <div className="mt-1 flex items-center justify-between rounded-xl border border-gray-100 px-4 py-3">
                                    <span className="text-sm font-medium text-gray-700">Overall Status</span>
                                    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${healthData.status === "operational" ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-red-50 text-red-700 border border-red-200"}`}>
                                        <span className={`h-1.5 w-1.5 rounded-full ${healthData.status === "operational" ? "bg-emerald-500" : "bg-red-500"}`} />
                                        {healthData.status}
                                    </span>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Quick Actions */}
                    <div className="lg:col-span-3 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
                        <h2 className="mb-4 text-base font-semibold text-gray-900">Quick Actions</h2>
                        <div className="grid grid-cols-4 gap-3">
                            {QUICK_LINKS.map(({ label, href, icon: Icon, gradient }) => (
                                <Link
                                    key={href}
                                    href={href}
                                    className="group flex flex-col items-center gap-2.5 rounded-2xl border border-gray-100 bg-white p-3.5 text-center shadow-sm hover:shadow-lg hover:-translate-y-1 hover:border-transparent transition-all duration-200"
                                >
                                    <div className={`flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br ${gradient} shadow-md group-hover:shadow-lg transition-shadow duration-200`}>
                                        <Icon className="h-5 w-5 text-white" strokeWidth={1.75} />
                                    </div>
                                    <span className="text-[11px] font-medium leading-tight text-gray-500 group-hover:text-gray-800 transition-colors">{label}</span>
                                </Link>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        </DashboardLayout>
    );
}
