"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
    ArrowRight,
    CalendarClock,
    CircleAlert,
    CircleCheck,
    Clock3,
    CreditCard,
    FlaskConical,
    LoaderCircle,
    Plus,
    RefreshCw,
    ShieldCheck,
    Timer,
} from "lucide-react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import api from "@/lib/api";
import { AuthUser } from "@/lib/types";
import { cn } from "@/lib/utils";

interface PaginatedResponse<T> {
    count: number;
    next: string | null;
    previous: string | null;
    results: T[];
}

interface OrderSummary {
    id: string;
    state: string;
    total_amount_usd: string;
    created_at: string;
    updated_at: string;
}

interface ExpiryNotificationItem {
    order_id: string;
    state: string;
    expiry_time: string;
}

interface ExpiryNotificationsResponse {
    within_hours: number;
    results: ExpiryNotificationItem[];
}

interface SchedulerConfigResponse {
    stripe: { mode: string };
    awx: { launch_mode: string; real_awx_ready: boolean; base_url: string };
    scheduler: {
        provisioning_lead_time_minutes: number;
        booking_horizon_days: number;
    };
}

const ACTIVE_STATES = new Set(["ACTIVE", "EXTENDED"]);
const UPCOMING_STATES = new Set([
    "PENDING_PAYMENT",
    "PAYMENT_CONFIRMED",
    "PROVISIONING_SCHEDULED",
    "PROVISIONING",
    "PROVISIONING_COMPLETE",
    "SUPPORT_QA",
    "READY_FOR_DELIVERY",
]);

function formatCurrency(value: string): string {
    const parsed = Number.parseFloat(value);
    if (Number.isNaN(parsed)) {
        return "$0.00";
    }
    return `$${parsed.toFixed(2)}`;
}

function formatDateTime(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return "-";
    }
    return date.toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
}

function formatRelativeHours(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return "Unknown";
    }

    const diffMs = date.getTime() - Date.now();
    const diffHours = Math.max(1, Math.round(diffMs / (1000 * 60 * 60)));
    return `${diffHours}h remaining`;
}

function loadUserFromStorage(): AuthUser | null {
    if (typeof window === "undefined") {
        return null;
    }

    const raw = localStorage.getItem("user");
    if (!raw) {
        return null;
    }

    try {
        return JSON.parse(raw) as AuthUser;
    } catch {
        return null;
    }
}

function shortOrderId(id: string): string {
    return id.slice(0, 8).toUpperCase();
}

export default function DashboardPage() {
    const [hasToken, setHasToken] = useState(false);
    const [sessionUser, setSessionUser] = useState<AuthUser | null>(null);

    useEffect(() => {
        const token = localStorage.getItem("access_token");
        setHasToken(Boolean(token));
        setSessionUser(loadUserFromStorage());
    }, []);

    const ordersQuery = useQuery({
        queryKey: ["customer", "dashboard", "orders"],
        enabled: hasToken,
        queryFn: async () => {
            const response = await api.get<PaginatedResponse<OrderSummary>>("/api/v1/orders", {
                params: { per_page: 24 },
            });
            return response.data;
        },
    });

    const expiryQuery = useQuery({
        queryKey: ["customer", "dashboard", "expiry"],
        enabled: hasToken,
        queryFn: async () => {
            const response = await api.get<ExpiryNotificationsResponse>("/api/v1/notifications/expiry", {
                params: { within_hours: 24 },
            });
            return response.data;
        },
    });

    const profileQuery = useQuery({
        queryKey: ["customer", "profile"],
        enabled: hasToken,
        queryFn: async () => {
            const response = await api.get<AuthUser>("/api/v1/profile");
            return response.data;
        },
    });

    const schedulerQuery = useQuery({
        queryKey: ["integrations", "status"],
        queryFn: async () => {
            const response = await api.get<SchedulerConfigResponse>("/api/v1/integrations/status");
            return response.data;
        },
    });

    const orders = ordersQuery.data?.results ?? [];
    const expiring = expiryQuery.data?.results ?? [];

    const name = useMemo(() => {
        const user = profileQuery.data ?? sessionUser;
        if (!user) {
            return "Cloud User";
        }

        const fullName = `${user.first_name} ${user.last_name}`.trim();
        return fullName || user.email;
    }, [profileQuery.data, sessionUser]);

    const expiringByOrderId = useMemo(() => {
        const mapped = new Map<string, ExpiryNotificationItem>();
        expiring.forEach((entry) => {
            mapped.set(entry.order_id, entry);
        });
        return mapped;
    }, [expiring]);

    const activeOrders = orders.filter((order) => ACTIVE_STATES.has(order.state));
    const upcomingOrders = orders.filter((order) => UPCOMING_STATES.has(order.state));
    const needsAttentionCount = orders.filter((order) => order.state === "FAILED" || order.state === "QA_FAILED").length;
    const recentOrders = orders.slice(0, 4);

    const totalCreditBalance = orders.reduce((sum, order) => {
        const amount = Number.parseFloat(order.total_amount_usd);
        return Number.isNaN(amount) ? sum : sum + amount;
    }, 0);

    const isInitialLoading = hasToken && (ordersQuery.isLoading || expiryQuery.isLoading || profileQuery.isLoading);
    const hasError = ordersQuery.isError || expiryQuery.isError || profileQuery.isError;

    return (
        <DashboardLayout role="CUSTOMER">
            <div className="mx-auto grid w-full max-w-[1280px] gap-6 xl:grid-cols-[2fr_1fr]">
                <div className="space-y-6">
                    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                        <article className="rounded-3xl border border-[#20345f] bg-gradient-to-b from-[#111f3e] to-[#0a152f] p-6 shadow-[0_24px_80px_-42px_rgba(21,76,194,0.8)]">
                            <p className="text-sm font-medium text-slate-400">Active Orders</p>
                            <div className="mt-3 flex items-end justify-between">
                                <h2 className="text-5xl font-semibold tracking-tight text-slate-100">{activeOrders.length}</h2>
                                <FlaskConical className="text-emerald-400" size={20} />
                            </div>
                            <p className="mt-2 text-sm text-emerald-400">{orders.length === 0 ? "No active order sessions" : "Orders in ACTIVE or EXTENDED states"}</p>
                        </article>

                        <article className="rounded-3xl border border-[#20345f] bg-gradient-to-b from-[#111f3e] to-[#0a152f] p-6 shadow-[0_24px_80px_-42px_rgba(21,76,194,0.8)]">
                            <p className="text-sm font-medium text-slate-400">Upcoming Reservations</p>
                            <div className="mt-3 flex items-end justify-between">
                                <h2 className="text-5xl font-semibold tracking-tight text-slate-100">{upcomingOrders.length}</h2>
                                <CalendarClock className="text-blue-400" size={20} />
                            </div>
                            <p className="mt-2 text-sm text-slate-300">{needsAttentionCount > 0 ? `${needsAttentionCount} needs attention` : "All workflows healthy"}</p>
                        </article>

                        <article className="rounded-3xl border border-[#20345f] bg-gradient-to-b from-[#111f3e] to-[#0a152f] p-6 shadow-[0_24px_80px_-42px_rgba(21,76,194,0.8)]">
                            <p className="text-sm font-medium text-slate-400">Credit Balance</p>
                            <div className="mt-3 flex items-end justify-between">
                                <h2 className="text-5xl font-semibold tracking-tight text-slate-100">{Math.round(totalCreditBalance)} CR</h2>
                                <CreditCard className="text-amber-400" size={20} />
                            </div>
                            <p className="mt-2 text-sm text-slate-300">Expiring alerts: {expiring.length}</p>
                        </article>
                    </section>

                    {!hasToken && (
                        <section className="rounded-3xl border border-[#2b3a63] bg-[#0c1832] p-6">
                            <p className="text-sm text-slate-300">Sign in to view live customer orders and session timelines.</p>
                            <Link href="/auth/login" className="mt-3 inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white">
                                Open Login
                                <ArrowRight size={15} />
                            </Link>
                        </section>
                    )}

                    {hasError && (
                        <section className="rounded-3xl border border-rose-500/40 bg-rose-950/30 p-5 text-sm text-rose-200">
                            Dashboard data could not be loaded. Please retry in a few seconds.
                        </section>
                    )}

                    <section className="rounded-3xl border border-[#1f3158] bg-[#0a142b]/90 p-5 sm:p-6">
                        <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
                            <div>
                                <h2 className="text-3xl font-semibold tracking-tight text-slate-100">Recent Orders</h2>
                                <p className="mt-1 text-sm text-slate-400">Welcome back, {name}. This feed reflects your current order lifecycle states.</p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <Link href="/marketplace" className="inline-flex items-center gap-2 rounded-xl bg-[#225fe8] px-4 py-2 text-sm font-semibold text-white shadow-[0_10px_30px_-12px_rgba(42,114,255,0.9)] transition hover:bg-[#1d54d0]">
                                    <Plus size={16} />
                                    Book New Lab
                                </Link>
                                <Link href="/orders/history" className="inline-flex items-center gap-2 rounded-xl border border-[#2b4272] bg-[#101c39] px-4 py-2 text-sm font-semibold text-slate-200 transition hover:border-[#3960a5]">
                                    <ArrowRight size={15} />
                                    Order History
                                </Link>
                                <button
                                    type="button"
                                    onClick={() => {
                                        void ordersQuery.refetch();
                                        void expiryQuery.refetch();
                                        void profileQuery.refetch();
                                    }}
                                    className="inline-flex items-center gap-2 rounded-xl border border-[#2b4272] bg-[#101c39] px-4 py-2 text-sm font-semibold text-slate-200 transition hover:border-[#3960a5]"
                                >
                                    <RefreshCw size={15} className={cn((ordersQuery.isFetching || expiryQuery.isFetching) && "animate-spin")} />
                                    Refresh
                                </button>
                            </div>
                        </div>

                        <div className="mb-5 flex flex-wrap gap-2">
                            <span className="rounded-full border border-[#355ea7] bg-[#0e2a5d] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#69a2ff]">
                                Lead Time: {schedulerQuery.data?.scheduler.provisioning_lead_time_minutes ?? "--"}m
                            </span>
                            <span className="rounded-full border border-[#355ea7] bg-[#0e2a5d] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#69a2ff]">
                                Booking Window: {schedulerQuery.data?.scheduler.booking_horizon_days ?? "--"}d
                            </span>
                            <span className="rounded-full border border-emerald-600/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-emerald-300">
                                AWX: {schedulerQuery.data?.awx.launch_mode ?? "--"}
                            </span>
                        </div>

                        <div className="space-y-4">
                            {isInitialLoading && (
                                <div className="rounded-2xl border border-[#24375e] bg-[#0d1833] p-6 text-sm text-slate-300">
                                    <LoaderCircle className="mr-2 inline animate-spin" size={16} />
                                    Loading customer orders...
                                </div>
                            )}

                            {!isInitialLoading && orders.length === 0 && (
                                <div className="rounded-2xl border border-[#24375e] bg-[#0d1833] p-6 text-sm text-slate-300">
                                    No orders found yet. Use Marketplace to schedule your first lab.
                                </div>
                            )}

                            {!isInitialLoading &&
                                recentOrders.map((order) => {
                                    const expiryItem = expiringByOrderId.get(order.id);
                                    const active = ACTIVE_STATES.has(order.state);

                                    return (
                                        <article key={order.id} className="overflow-hidden rounded-3xl border border-[#233964] bg-[#0c1935]">
                                            <div className="grid gap-0 md:grid-cols-[1.2fr_1.8fr]">
                                                <div className={cn(
                                                    "p-5",
                                                    active
                                                        ? "bg-[radial-gradient(120%_100%_at_100%_0%,rgba(39,145,117,0.34)_0%,rgba(13,40,56,0.75)_60%,rgba(10,25,54,0.95)_100%)]"
                                                        : "bg-[radial-gradient(120%_100%_at_100%_0%,rgba(82,122,205,0.34)_0%,rgba(13,35,69,0.75)_60%,rgba(10,25,54,0.95)_100%)]"
                                                )}>
                                                    <span className={cn(
                                                        "inline-flex rounded-full px-3 py-1 text-xs font-bold uppercase tracking-[0.13em]",
                                                        active ? "bg-[#215fe3] text-white" : "bg-amber-500 text-amber-950"
                                                    )}>
                                                        {order.state.replace("_", " ")}
                                                    </span>
                                                    <p className="mt-5 text-sm text-slate-300">Order #{shortOrderId(order.id)}</p>
                                                    <p className="mt-2 flex items-center gap-2 text-sm text-slate-300">
                                                        <Clock3 size={14} className="text-slate-400" />
                                                        {expiryItem ? formatRelativeHours(expiryItem.expiry_time) : "No expiry alert in next 24h"}
                                                    </p>
                                                </div>

                                                <div className="flex flex-col justify-between gap-4 p-5 md:p-6">
                                                    <div className="flex flex-wrap items-start justify-between gap-4">
                                                        <div>
                                                            <h3 className="text-2xl font-semibold text-slate-100">Customer Order</h3>
                                                            <p className="mt-1 text-sm text-slate-400">Created {formatDateTime(order.created_at)} · Updated {formatDateTime(order.updated_at)}</p>
                                                        </div>
                                                        <div className="text-right">
                                                            <p className="text-xs uppercase tracking-[0.13em] text-slate-500">Amount</p>
                                                            <p className="text-2xl font-semibold text-slate-100">{formatCurrency(order.total_amount_usd)}</p>
                                                        </div>
                                                    </div>

                                                    <div className="flex flex-wrap items-center gap-3">
                                                        <button
                                                            type="button"
                                                            disabled={!active}
                                                            className={cn(
                                                                "inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition",
                                                                active
                                                                    ? "bg-[#225fe8] text-white hover:bg-[#1d54d0]"
                                                                    : "cursor-not-allowed bg-[#122247] text-slate-500"
                                                            )}
                                                        >
                                                            <CircleCheck size={16} />
                                                            Connect
                                                        </button>
                                                        <span className="inline-flex items-center gap-2 rounded-xl border border-[#2e446f] px-4 py-2 text-sm text-slate-300">
                                                            <Timer size={15} className="text-slate-400" />
                                                            Session health synced
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>
                                        </article>
                                    );
                                })}
                        </div>
                    </section>
                </div>

                <aside className="space-y-5">
                    <section className="rounded-3xl border border-[#1f3158] bg-[#0a142b]/90 p-5">
                        <h3 className="text-lg font-semibold text-slate-100">Quick Actions</h3>
                        <div className="mt-4 space-y-3">
                            <Link href="/marketplace" className="flex items-center justify-between rounded-2xl border border-[#2a3f69] bg-[#101c39] px-4 py-3 text-slate-100 transition hover:border-[#3a63ac]">
                                <span className="font-semibold">Book New Lab</span>
                                <ArrowRight size={16} className="text-slate-400" />
                            </Link>
                            <button type="button" className="flex w-full items-center justify-between rounded-2xl border border-[#2a3f69] bg-[#101c39] px-4 py-3 text-left text-slate-100 transition hover:border-[#3a63ac]">
                                <span className="font-semibold">Extend Current</span>
                                <ArrowRight size={16} className="text-slate-400" />
                            </button>
                            <Link href="/orders/history" className="flex items-center justify-between rounded-2xl border border-[#2a3f69] bg-[#101c39] px-4 py-3 text-slate-100 transition hover:border-[#3a63ac]">
                                <span className="font-semibold">View Order History</span>
                                <ArrowRight size={16} className="text-slate-400" />
                            </Link>
                        </div>
                    </section>

                    <section className="rounded-3xl border border-[#1f3158] bg-[#0a142b]/90 p-5">
                        <div className="flex items-center gap-3">
                            <div className="flex h-11 w-11 items-center justify-center rounded-full border border-[#2854a0] bg-[#10244e] text-[#66a1ff]">
                                <ShieldCheck size={18} />
                            </div>
                            <div>
                                <h3 className="text-lg font-semibold text-slate-100">Dedicated Concierge</h3>
                                <p className="text-sm text-slate-400">Response time: &lt; 5 mins</p>
                            </div>
                        </div>
                        <button type="button" className="mt-4 w-full rounded-xl border border-[#1f67ff] px-4 py-2.5 text-sm font-semibold text-[#4c89ff] transition hover:bg-[#12306d] hover:text-white">
                            Open Priority Ticket
                        </button>
                    </section>

                    <section className="rounded-3xl border border-[#1f3158] bg-[#0a142b]/90 p-5">
                        <h3 className="text-lg font-semibold text-slate-100">Recent Activity</h3>
                        <div className="mt-4 space-y-3">
                            {recentOrders.map((order) => (
                                <div key={`activity-${order.id}`} className="flex items-start gap-3 rounded-xl border border-[#243a63] bg-[#101b37] p-3">
                                    <div className="mt-1 h-2.5 w-2.5 rounded-full bg-[#2468ff]" />
                                    <div>
                                        <p className="text-sm font-medium text-slate-100">Order {shortOrderId(order.id)} moved to {order.state.replace("_", " ")}</p>
                                        <p className="text-xs text-slate-400">{formatDateTime(order.updated_at)}</p>
                                    </div>
                                </div>
                            ))}

                            {orders.length === 0 && (
                                <div className="rounded-xl border border-dashed border-[#2e446f] p-3 text-sm text-slate-400">
                                    Activity will appear after your first order.
                                </div>
                            )}
                        </div>
                    </section>

                    <section className="rounded-3xl border border-[#1f3158] bg-[#0a142b]/90 p-5 text-sm text-slate-300">
                        <p className="font-semibold text-slate-100">Expiring in 24h</p>
                        <div className="mt-3 space-y-2">
                            {expiring.slice(0, 3).map((entry) => (
                                <div key={entry.order_id} className="flex items-center justify-between rounded-xl border border-[#263b66] bg-[#101b37] px-3 py-2">
                                    <span className="font-medium text-slate-200">#{shortOrderId(entry.order_id)}</span>
                                    <span className="text-xs text-slate-400">{formatDateTime(entry.expiry_time)}</span>
                                </div>
                            ))}

                            {expiring.length === 0 && (
                                <div className="flex items-center gap-2 rounded-xl border border-emerald-600/30 bg-emerald-500/10 px-3 py-2 text-emerald-300">
                                    <CircleCheck size={15} />
                                    No urgent expirations.
                                </div>
                            )}

                            {expiring.length > 0 && (
                                <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-200">
                                    <CircleAlert size={15} />
                                    {expiring.length} orders need extension planning.
                                </div>
                            )}
                        </div>
                    </section>
                </aside>
            </div>
        </DashboardLayout>
    );
}
