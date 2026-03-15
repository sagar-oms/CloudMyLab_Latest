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
    CalendarClock,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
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

const STATE_COLORS: Record<string, string> = {
    ACTIVE: "bg-emerald-900/40 text-emerald-300 border-emerald-800",
    EXTENDED: "bg-emerald-900/40 text-emerald-300 border-emerald-800",
    READY_FOR_DELIVERY: "bg-blue-900/40 text-blue-300 border-blue-800",
    SUPPORT_QA: "bg-violet-900/40 text-violet-300 border-violet-800",
    PROVISIONING: "bg-cyan-900/40 text-cyan-300 border-cyan-800",
    PROVISIONING_COMPLETE: "bg-cyan-900/40 text-cyan-300 border-cyan-800",
    PAYMENT_CONFIRMED: "bg-amber-900/40 text-amber-300 border-amber-800",
    PENDING_PAYMENT: "bg-amber-900/40 text-amber-300 border-amber-800",
    FAILED: "bg-red-900/40 text-red-300 border-red-800",
    QA_FAILED: "bg-red-900/40 text-red-300 border-red-800",
    CANCELLED: "bg-slate-700/40 text-slate-400 border-slate-600",
    DESTROYED: "bg-slate-700/40 text-slate-400 border-slate-600",
};

const PRIORITY_COLORS: Record<string, string> = {
    URGENT: "bg-red-900/40 text-red-300 border-red-800",
    HIGH: "bg-orange-900/40 text-orange-300 border-orange-800",
    MEDIUM: "bg-amber-900/40 text-amber-300 border-amber-800",
    LOW: "bg-slate-700/40 text-slate-400 border-slate-600",
};

const QUICK_LINKS = [
    { label: "Orders", href: "/admin/orders", icon: ShoppingCart },
    { label: "Customers", href: "/admin/customers", icon: Users },
    { label: "Support Inbox", href: "/admin/support", icon: MessageSquare },
    { label: "Support Queue", href: "/admin/queue", icon: ClipboardList },
    { label: "Cloud Instances", href: "/admin/cloud-instances", icon: Server },
    { label: "Stripe", href: "/admin/stripe", icon: CreditCard },
    { label: "Observability", href: "/admin/health", icon: Activity },
    { label: "Audit Logs", href: "/admin/logs/audit", icon: Shield },
    { label: "QA Templates", href: "/admin/qa-templates", icon: ListChecks },
    { label: "Support Templates", href: "/admin/support-templates", icon: FileText },
    { label: "Watchdog", href: "/admin/watchdog", icon: Radio },
    { label: "Roster", href: "/admin/roster", icon: CalendarClock },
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

    const kpis = [
        {
            label: "Total Customers",
            icon: Users,
            iconBg: "bg-blue-900/40",
            iconColor: "text-blue-400",
            value: summary?.customers.total.toLocaleString() ?? "—",
            sub: summary ? `+${summary.customers.new_today} today` : "",
        },
        {
            label: "Orders Today",
            icon: ShoppingCart,
            iconBg: "bg-violet-900/40",
            iconColor: "text-violet-400",
            value: summary?.orders.total_today.toLocaleString() ?? "—",
            sub: summary ? `${summary.orders.pending} pending` : "",
            subColor: summary?.orders.pending ? "text-amber-400" : undefined,
        },
        {
            label: "Revenue This Month",
            icon: DollarSign,
            iconBg: "bg-emerald-900/40",
            iconColor: "text-emerald-400",
            value: summary ? formatUSD(summary.orders.revenue_this_month_usd) : "—",
            sub: summary ? `${formatUSD(summary.orders.revenue_today_usd)} today` : "",
        },
        {
            label: "Open Tickets",
            icon: MessageSquare,
            iconBg: "bg-rose-900/40",
            iconColor: "text-rose-400",
            value: summary?.support.open.toLocaleString() ?? "—",
            sub: summary?.support.urgent ? `${summary.support.urgent} urgent` : "none urgent",
            subColor: summary?.support.urgent ? "text-red-400" : undefined,
        },
        {
            label: "Active Labs",
            icon: Server,
            iconBg: "bg-cyan-900/40",
            iconColor: "text-cyan-400",
            value: summary?.labs.active_subscriptions.toLocaleString() ?? "—",
            sub: summary?.labs.provisioning_in_progress
                ? `${summary.labs.provisioning_in_progress} provisioning`
                : "none provisioning",
            subColor: summary?.labs.provisioning_in_progress ? "text-blue-400" : undefined,
        },
    ];

    const healthChecks = [
        { label: "Database", key: "db" },
        { label: "Redis", key: "redis" },
    ];

    return (
        <DashboardLayout>
            <div className="min-h-screen bg-[#060f1e] p-6">
                <Breadcrumbs />

                {/* Header */}
                <div className="flex items-center justify-between mb-6">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-blue-600/20 border border-blue-700/40 flex items-center justify-center">
                            <LayoutDashboard className="w-5 h-5 text-blue-400" />
                        </div>
                        <div>
                            <h1 className="text-2xl font-bold text-slate-100">Admin Dashboard</h1>
                            <p className="text-xs text-slate-500 mt-0.5">
                                {lastUpdated ? `Last updated ${lastUpdated}` : "Loading…"}
                            </p>
                        </div>
                    </div>
                    <button
                        onClick={() => setRefreshKey((k) => k + 1)}
                        className="flex items-center gap-2 px-4 py-2 rounded-lg border border-[#1e3a5f] bg-[#0a1628] text-slate-300 text-sm hover:bg-[#0f2247] transition-colors"
                    >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Refresh
                    </button>
                </div>

                {/* KPI Cards */}
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4 mb-6">
                    {kpis.map((kpi) => (
                        <div key={kpi.label} className="rounded-xl border border-[#1e3a5f] bg-[#0a1628] p-4">
                            <div className="flex items-center justify-between mb-3">
                                <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider leading-tight">{kpi.label}</span>
                                <div className={`w-8 h-8 rounded-lg ${kpi.iconBg} flex items-center justify-center flex-shrink-0`}>
                                    <kpi.icon className={`w-4 h-4 ${kpi.iconColor}`} />
                                </div>
                            </div>
                            {summaryLoading ? (
                                <div className="h-8 w-16 bg-[#1e3a5f]/50 rounded animate-pulse" />
                            ) : (
                                <div className="text-2xl font-bold text-slate-100">{kpi.value}</div>
                            )}
                            {kpi.sub && (
                                <div className={`text-xs mt-1 ${kpi.subColor ?? "text-slate-500"}`}>{kpi.sub}</div>
                            )}
                        </div>
                    ))}
                </div>

                {/* Main two-column grid */}
                <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 mb-4">
                    {/* Recent Orders */}
                    <div className="lg:col-span-3 rounded-xl border border-[#1e3a5f] bg-[#0a1628] overflow-hidden">
                        <div className="flex items-center justify-between px-4 py-3 border-b border-[#1e3a5f]">
                            <span className="text-sm font-semibold text-slate-200">Recent Orders</span>
                            <Link href="/admin/queue" className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1">
                                View all <ChevronRight className="w-3 h-3" />
                            </Link>
                        </div>
                        <table className="w-full text-xs">
                            <thead>
                                <tr className="border-b border-[#1e3a5f]">
                                    <th className="px-4 py-2 text-left text-slate-500 font-semibold uppercase tracking-wider">Customer</th>
                                    <th className="px-4 py-2 text-left text-slate-500 font-semibold uppercase tracking-wider">State</th>
                                    <th className="px-4 py-2 text-left text-slate-500 font-semibold uppercase tracking-wider">Time</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[#1e3a5f]">
                                {!recentOrders?.results?.length ? (
                                    <tr>
                                        <td colSpan={3} className="py-8 text-center text-slate-500">No recent orders</td>
                                    </tr>
                                ) : (
                                    recentOrders.results.map((order) => (
                                        <tr
                                            key={order.id}
                                            onClick={() => router.push(`/admin/orders/${order.id}`)}
                                            className="hover:bg-[#0f2247] cursor-pointer transition-colors"
                                        >
                                            <td className="px-4 py-2.5 text-slate-300">{order.customer?.email ?? "—"}</td>
                                            <td className="px-4 py-2.5">
                                                <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border ${STATE_COLORS[order.state] ?? "bg-slate-700/40 text-slate-400 border-slate-600"}`}>
                                                    {order.state.replace(/_/g, " ")}
                                                </span>
                                            </td>
                                            <td className="px-4 py-2.5 text-slate-500">{timeAgo(order.created_at)}</td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* Support Queue */}
                    <div className="lg:col-span-2 rounded-xl border border-[#1e3a5f] bg-[#0a1628] overflow-hidden">
                        <div className="flex items-center justify-between px-4 py-3 border-b border-[#1e3a5f]">
                            <span className="text-sm font-semibold text-slate-200">Urgent Tickets</span>
                            <Link href="/admin/support" className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1">
                                View all <ChevronRight className="w-3 h-3" />
                            </Link>
                        </div>
                        <div className="divide-y divide-[#1e3a5f]">
                            {!ticketsData?.results?.length ? (
                                <div className="py-8 text-center text-slate-500 text-xs">No urgent open tickets</div>
                            ) : (
                                ticketsData.results.map((ticket) => (
                                    <div
                                        key={ticket.id}
                                        onClick={() => router.push(`/admin/support`)}
                                        className="px-4 py-3 hover:bg-[#0f2247] cursor-pointer transition-colors"
                                    >
                                        <div className="flex items-start justify-between gap-2 mb-1">
                                            <p className="text-xs text-slate-200 font-medium leading-snug line-clamp-1">{ticket.subject}</p>
                                            <span className={`flex-shrink-0 inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold border ${PRIORITY_COLORS[ticket.priority] ?? "bg-slate-700/40 text-slate-400 border-slate-600"}`}>
                                                {ticket.priority}
                                            </span>
                                        </div>
                                        <div className="flex items-center justify-between">
                                            <span className="text-[11px] text-slate-500">{ticket.customer_name || "—"}</span>
                                            <span className="text-[11px] text-slate-600">{timeAgo(ticket.created_at)}</span>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>

                {/* Bottom two-column grid */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* System Health */}
                    <div className="rounded-xl border border-[#1e3a5f] bg-[#0a1628] p-4">
                        <div className="flex items-center justify-between mb-4">
                            <span className="text-sm font-semibold text-slate-200">System Health</span>
                            <Link href="/admin/health" className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1">
                                Details <ChevronRight className="w-3 h-3" />
                            </Link>
                        </div>
                        <div className="space-y-3">
                            {healthChecks.map(({ label, key }) => {
                                const val = healthData ? (healthData as Record<string, string>)[key] : null;
                                const isOk = val === "ok";
                                return (
                                    <div key={key} className="flex items-center justify-between">
                                        <span className="text-sm text-slate-400">{label}</span>
                                        <div className="flex items-center gap-2">
                                            {val === null ? (
                                                <Loader2 className="w-3.5 h-3.5 text-slate-600 animate-spin" />
                                            ) : isOk ? (
                                                <>
                                                    <span className="w-2 h-2 rounded-full bg-emerald-400" />
                                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                                                    <span className="text-xs text-emerald-400 font-medium">Healthy</span>
                                                </>
                                            ) : (
                                                <>
                                                    <span className="w-2 h-2 rounded-full bg-red-400" />
                                                    <XCircle className="w-3.5 h-3.5 text-red-400" />
                                                    <span className="text-xs text-red-400 font-medium capitalize">{val}</span>
                                                </>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                            {/* Overall status */}
                            {healthData && (
                                <div className="pt-2 mt-2 border-t border-[#1e3a5f] flex items-center justify-between">
                                    <span className="text-sm text-slate-400">Overall</span>
                                    <span className={`text-xs font-semibold capitalize ${healthData.status === "operational" ? "text-emerald-400" : "text-red-400"}`}>
                                        {healthData.status}
                                    </span>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Quick Links */}
                    <div className="rounded-xl border border-[#1e3a5f] bg-[#0a1628] p-4">
                        <div className="mb-4">
                            <span className="text-sm font-semibold text-slate-200">Quick Links</span>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                            {QUICK_LINKS.map(({ label, href, icon: Icon }) => (
                                <Link
                                    key={href}
                                    href={href}
                                    className="flex flex-col items-center gap-1.5 p-3 rounded-lg border border-[#1e3a5f] hover:bg-[#0f2247] hover:border-blue-800/60 transition-colors group"
                                >
                                    <Icon className="w-4 h-4 text-slate-500 group-hover:text-blue-400 transition-colors" />
                                    <span className="text-[11px] text-slate-500 group-hover:text-slate-300 text-center leading-tight transition-colors">{label}</span>
                                </Link>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        </DashboardLayout>
    );
}
