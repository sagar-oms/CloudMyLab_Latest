"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
    ArrowRight,
    CalendarClock,
    CircleAlert,
    CircleCheck,
    Clock3,
    FlaskConical,
    LoaderCircle,
    Plus,
    RefreshCw,
    ShieldCheck,
    Timer,
} from "lucide-react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import api from "@/lib/api";
import { extractApiErrorMessage } from "@/lib/marketplace";
import { formatOrderRef } from "@/lib/orderRef";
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
    primary_product_name?: string | null;
    lab_end_time?: string | null;
    duration_days?: number | null;
    total_extended_days?: number;
    max_extension_days?: number | null;
    remaining_extension_days?: number | null;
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
const ATTENTION_STATES = new Set(["FAILED", "QA_FAILED", "CANCELLED"]);
const UPCOMING_STATES = new Set([
    "PENDING_PAYMENT",
    "PAYMENT_CONFIRMED",
    "PROVISIONING_SCHEDULED",
    "PROVISIONING",
    "PROVISIONING_COMPLETE",
    "SUPPORT_QA",
    "READY_FOR_DELIVERY",
]);

function formatCurrency(value: string | number): string {
    const parsed = typeof value === "number" ? value : Number.parseFloat(value);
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

function estimatedDailyRate(order: OrderSummary): number {
    const totalAmount = Number.parseFloat(order.total_amount_usd);
    if (Number.isNaN(totalAmount) || totalAmount <= 0) {
        return 0;
    }
    const baseDays = Math.max(1, order.duration_days ?? 1);
    return totalAmount / baseDays;
}

function extensionErrorMessage(error: unknown): string {
    if (typeof error === "object" && error !== null) {
        const payload = (error as {
            response?: {
                data?: {
                    code?: string;
                    detail?: string;
                    requested_extension_days?: number;
                    remaining_extension_days?: number;
                    max_extension_days?: number;
                };
            };
        }).response?.data;
        if (payload?.code === "extension_days_exceeded") {
            const remaining = payload.remaining_extension_days ?? 0;
            const requested = payload.requested_extension_days ?? 0;
            const unit = remaining === 1 ? "day" : "days";
            return `Requested ${requested} day(s). You can extend up to ${remaining} ${unit} for this order.`;
        }
        if (typeof payload?.detail === "string" && payload.detail.includes("Requested=") && payload.detail.includes("remaining=")) {
            const requestedMatch = payload.detail.match(/Requested=(\d+)/i);
            const remainingMatch = payload.detail.match(/remaining=(\d+)/i);
            const capMatch = payload.detail.match(/cap=(\d+)/i);
            const requested = requestedMatch ? Number.parseInt(requestedMatch[1], 10) : null;
            const remaining = remainingMatch ? Number.parseInt(remainingMatch[1], 10) : null;
            const cap = capMatch ? Number.parseInt(capMatch[1], 10) : null;

            if (remaining !== null) {
                const requestedText = requested === null ? "" : `Requested ${requested} day(s). `;
                const capText = cap === null ? "" : ` (max cap: ${cap} day(s))`;
                return `${requestedText}You can extend up to ${remaining} day(s) for this order${capText}.`;
            }
        }
        if (typeof payload?.detail === "string" && payload.detail.trim()) {
            return payload.detail;
        }
    }
    return extractApiErrorMessage(error);
}

export default function DashboardPage() {
    const [hasToken, setHasToken] = useState(false);
    const [sessionUser, setSessionUser] = useState<AuthUser | null>(null);
    const [feedFilter, setFeedFilter] = useState<"all" | "active" | "upcoming" | "attention">("all");
    const [isExtendModalOpen, setIsExtendModalOpen] = useState(false);
    const [selectedExtendOrderId, setSelectedExtendOrderId] = useState<string | null>(null);
    const [extensionDays, setExtensionDays] = useState(1);
    const [extensionState, setExtensionState] = useState<string | null>(null);

    useEffect(() => {
        const token = localStorage.getItem("access_token");
        setHasToken(Boolean(token));
        setSessionUser(loadUserFromStorage());

        const params = new URLSearchParams(window.location.search);
        setExtensionState(params.get("extension"));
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

    const orders = useMemo(() => ordersQuery.data?.results ?? [], [ordersQuery.data?.results]);
    const expiring = useMemo(() => expiryQuery.data?.results ?? [], [expiryQuery.data?.results]);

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
    const attentionOrders = orders.filter((order) => ATTENTION_STATES.has(order.state));
    const needsAttentionCount = attentionOrders.length;
    const feedOrders = useMemo(() => {
        if (feedFilter === "active") {
            return activeOrders;
        }
        if (feedFilter === "upcoming") {
            return upcomingOrders;
        }
        if (feedFilter === "attention") {
            return attentionOrders;
        }
        return orders;
    }, [feedFilter, activeOrders, upcomingOrders, attentionOrders, orders]);
    const recentOrders = feedOrders.slice(0, 4);
    const selectedExtendOrder = activeOrders.find((order) => order.id === selectedExtendOrderId) ?? activeOrders[0] ?? null;
    const selectedMaxExtensionDays = Math.max(
        0,
        selectedExtendOrder?.max_extension_days ?? selectedExtendOrder?.duration_days ?? 0
    );
    const selectedRemainingExtensionDays = Math.max(
        0,
        selectedExtendOrder?.remaining_extension_days
            ?? ((selectedExtendOrder?.max_extension_days ?? selectedExtendOrder?.duration_days ?? 1)
                - (selectedExtendOrder?.total_extended_days ?? 0))
    );
    const sliderMinDays = selectedRemainingExtensionDays > 0 ? 1 : 0;
    const sliderMaxDays = Math.max(sliderMinDays, selectedRemainingExtensionDays);
    useEffect(() => {
        if (activeOrders.length === 0) {
            setSelectedExtendOrderId(null);
            return;
        }
        if (!selectedExtendOrderId || !activeOrders.some((entry) => entry.id === selectedExtendOrderId)) {
            setSelectedExtendOrderId(activeOrders[0].id);
        }
    }, [activeOrders, selectedExtendOrderId]);

    useEffect(() => {
        if (selectedRemainingExtensionDays <= 0) {
            setExtensionDays(0);
            return;
        }
        setExtensionDays((current) => {
            if (current <= 0) {
                return 1;
            }
            return Math.min(current, selectedRemainingExtensionDays);
        });
    }, [selectedRemainingExtensionDays]);

    const extendMutation = useMutation({
        mutationFn: async () => {
            if (!selectedExtendOrder) {
                throw new Error("No active order selected for extension");
            }
            const origin = window.location.origin;
            const response = await api.post<{ checkout_url: string }>(`/api/v1/orders/${selectedExtendOrder.id}/extend`, {
                extension_days: extensionDays,
                success_url: `${origin}/dashboard?extension=success`,
                cancel_url: `${origin}/dashboard?extension=cancelled`,
            });
            return response.data;
        },
        onSuccess: (payload) => {
            window.location.assign(payload.checkout_url);
        },
    });

    const isInitialLoading = hasToken && (ordersQuery.isLoading || expiryQuery.isLoading || profileQuery.isLoading);
    const hasError = ordersQuery.isError || expiryQuery.isError || profileQuery.isError;

    return (
        <DashboardLayout role="CUSTOMER">
            <div className="mx-auto grid w-full max-w-[1280px] gap-6 xl:grid-cols-[2fr_1fr]">
                <div className="space-y-6">
                    <section id="recent-orders" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                        <button
                            type="button"
                            onClick={() => setFeedFilter("active")}
                            className={cn(
                                "rounded-3xl border bg-gradient-to-b from-[#111f3e] to-[#0a152f] p-6 text-left shadow-[0_24px_80px_-42px_rgba(21,76,194,0.8)] transition",
                                feedFilter === "active"
                                    ? "border-[#3e6fc6]"
                                    : "border-[#20345f] hover:border-[#305088]"
                            )}
                        >
                            <p className="text-sm font-medium text-slate-400">Active Orders</p>
                            <div className="mt-3 flex items-end justify-between">
                                <h2 className="text-5xl font-semibold tracking-tight text-slate-100">{activeOrders.length}</h2>
                                <FlaskConical className="text-emerald-400" size={20} />
                            </div>
                            <p className="mt-2 text-sm text-emerald-400">{orders.length === 0 ? "No active order sessions" : "Orders in ACTIVE or EXTENDED states"}</p>
                        </button>

                        <button
                            type="button"
                            onClick={() => setFeedFilter("upcoming")}
                            className={cn(
                                "rounded-3xl border bg-gradient-to-b from-[#111f3e] to-[#0a152f] p-6 text-left shadow-[0_24px_80px_-42px_rgba(21,76,194,0.8)] transition",
                                feedFilter === "upcoming"
                                    ? "border-[#3e6fc6]"
                                    : "border-[#20345f] hover:border-[#305088]"
                            )}
                        >
                            <p className="text-sm font-medium text-slate-400">Upcoming Reservations</p>
                            <div className="mt-3 flex items-end justify-between">
                                <h2 className="text-5xl font-semibold tracking-tight text-slate-100">{upcomingOrders.length}</h2>
                                <CalendarClock className="text-blue-400" size={20} />
                            </div>
                            <p className="mt-2 text-sm text-slate-300">{needsAttentionCount > 0 ? `${needsAttentionCount} needs attention` : "All workflows healthy"}</p>
                        </button>

                        <button
                            type="button"
                            onClick={() => setFeedFilter("attention")}
                            className={cn(
                                "rounded-3xl border bg-gradient-to-b from-[#111f3e] to-[#0a152f] p-6 text-left shadow-[0_24px_80px_-42px_rgba(21,76,194,0.8)] transition",
                                feedFilter === "attention"
                                    ? "border-[#6c4c78]"
                                    : "border-[#20345f] hover:border-[#4a3456]"
                            )}
                        >
                            <p className="text-sm font-medium text-slate-400">Needs Attention</p>
                            <div className="mt-3 flex items-end justify-between">
                                <h2 className="text-5xl font-semibold tracking-tight text-slate-100">{needsAttentionCount}</h2>
                                <CircleAlert className="text-amber-400" size={20} />
                            </div>
                            <p className="mt-2 text-sm text-slate-300">{expiring.length} expiring in next 24h</p>
                        </button>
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
                    {extensionState === "success" && (
                        <section className="rounded-3xl border border-emerald-500/40 bg-emerald-950/30 p-5 text-sm text-emerald-200">
                            Extension payment completed. Your order timeline will refresh after backend confirmation.
                        </section>
                    )}
                    {extensionState === "cancelled" && (
                        <section className="rounded-3xl border border-amber-500/40 bg-amber-950/30 p-5 text-sm text-amber-200">
                            Extension payment was cancelled.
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
                                {feedFilter !== "all" && (
                                    <button
                                        type="button"
                                        onClick={() => setFeedFilter("all")}
                                        className="inline-flex items-center gap-2 rounded-xl border border-[#2b4272] bg-[#101c39] px-4 py-2 text-sm font-semibold text-slate-200 transition hover:border-[#3960a5]"
                                    >
                                        Clear Filter
                                    </button>
                                )}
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
                            {!isInitialLoading && orders.length > 0 && recentOrders.length === 0 && (
                                <div className="rounded-2xl border border-[#24375e] bg-[#0d1833] p-6 text-sm text-slate-300">
                                    No orders match the selected dashboard filter.
                                </div>
                            )}

                            {!isInitialLoading &&
                                recentOrders.map((order) => {
                                    const expiryItem = expiringByOrderId.get(order.id);
                                    const active = ACTIVE_STATES.has(order.state);

                                    return (
                                        <Link
                                            key={order.id}
                                            href={`/orders/${order.id}`}
                                            className="block overflow-hidden rounded-3xl border border-[#233964] bg-[#0c1935] transition hover:border-[#3d62a5]"
                                        >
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
                                                    <p className="mt-5 text-sm text-slate-300">Order {formatOrderRef(order.id)}</p>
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
                                                        <span
                                                            className={cn(
                                                                "inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition",
                                                                active
                                                                    ? "bg-[#225fe8] text-white hover:bg-[#1d54d0]"
                                                                    : "cursor-not-allowed bg-[#122247] text-slate-500"
                                                            )}
                                                        >
                                                            <CircleCheck size={16} />
                                                            Open Order
                                                        </span>
                                                        <span className="inline-flex items-center gap-2 rounded-xl border border-[#2e446f] px-4 py-2 text-sm text-slate-300">
                                                            <Timer size={15} className="text-slate-400" />
                                                            Session health synced
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>
                                        </Link>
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
                            <button
                                type="button"
                                onClick={() => setIsExtendModalOpen(true)}
                                disabled={activeOrders.length === 0}
                                className="flex w-full items-center justify-between rounded-2xl border border-[#2a3f69] bg-[#101c39] px-4 py-3 text-left text-slate-100 transition hover:border-[#3a63ac] disabled:cursor-not-allowed disabled:opacity-50"
                            >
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
                        <Link href="/support" className="mt-4 inline-flex w-full items-center justify-center rounded-xl border border-[#1f67ff] px-4 py-2.5 text-sm font-semibold text-[#4c89ff] transition hover:bg-[#12306d] hover:text-white">
                            Open Priority Ticket
                        </Link>
                    </section>

                    <section className="rounded-3xl border border-[#1f3158] bg-[#0a142b]/90 p-5">
                        <h3 className="text-lg font-semibold text-slate-100">Recent Activity</h3>
                        <div className="mt-4 space-y-3">
                            {recentOrders.map((order) => (
                                <div key={`activity-${order.id}`} className="flex items-start gap-3 rounded-xl border border-[#243a63] bg-[#101b37] p-3">
                                    <div className="mt-1 h-2.5 w-2.5 rounded-full bg-[#2468ff]" />
                                    <div>
                                        <p className="text-sm font-medium text-slate-100">Order {formatOrderRef(order.id)} moved to {order.state.replace("_", " ")}</p>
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
                                    <span className="font-medium text-slate-200">{formatOrderRef(entry.order_id)}</span>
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
            {isExtendModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#030a1dcc] px-4">
                    <div className="w-full max-w-2xl rounded-3xl border border-[#2a406d] bg-[#0a152f] p-5 shadow-[0_30px_110px_-50px_rgba(22,83,207,0.95)]">
                        <div className="flex items-start justify-between gap-3">
                            <div>
                                <p className="text-3xl font-semibold text-slate-100">Extend Lab Duration</p>
                                <p className="mt-1 text-sm text-slate-400">Add extra time to an ACTIVE/EXTENDED session.</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsExtendModalOpen(false)}
                                className="rounded-xl border border-[#2a406d] bg-[#0f1d3a] px-3 py-1.5 text-xs font-semibold text-slate-200"
                            >
                                Close
                            </button>
                        </div>

                        <div className="mt-4 rounded-2xl border border-[#2a406d] bg-[#0f1d3a] p-4">
                            <label className="space-y-1 text-sm text-slate-300">
                                Active Session
                                <select
                                    value={selectedExtendOrder?.id ?? ""}
                                    onChange={(event) => setSelectedExtendOrderId(event.target.value)}
                                    className="h-11 w-full rounded-xl border border-[#2d4570] bg-[#13274d] px-3 text-sm text-slate-100"
                                >
                                    {activeOrders.map((order) => (
                                        <option key={order.id} value={order.id}>
                                            {order.primary_product_name || "Order"} · {formatOrderRef(order.id)}
                                        </option>
                                    ))}
                                </select>
                            </label>
                        </div>

                        <div className="mt-4 rounded-2xl border border-[#2a406d] bg-[#0f1d3a] p-4">
                            <p className="text-sm font-semibold text-slate-300">Additional Duration</p>
                            <input
                                type="range"
                                min={sliderMinDays}
                                max={sliderMaxDays}
                                step={1}
                                value={extensionDays}
                                onChange={(event) => setExtensionDays(Number.parseInt(event.target.value, 10))}
                                className="mt-3 w-full"
                                disabled={selectedRemainingExtensionDays <= 0}
                            />
                            <div className="mt-1 flex items-center justify-between text-xs text-slate-400">
                                <span>{`+${sliderMinDays} ${sliderMinDays === 1 ? "day" : "days"}`}</span>
                                <span>{`+${Math.max(sliderMinDays, Math.ceil(sliderMaxDays / 2))} days`}</span>
                                <span>{`+${selectedRemainingExtensionDays} days`}</span>
                            </div>
                            <div className="mt-4 grid gap-3 sm:grid-cols-3">
                                <div className="rounded-xl border border-[#2a406d] bg-[#102046] p-3">
                                    <p className="text-xs uppercase tracking-[0.08em] text-slate-500">Additional Cost</p>
                                    <p className="mt-1 text-2xl font-semibold text-slate-100">
                                        {formatCurrency((selectedExtendOrder ? estimatedDailyRate(selectedExtendOrder) : 0) * extensionDays)}
                                    </p>
                                </div>
                                <div className="rounded-xl border border-[#2a406d] bg-[#102046] p-3">
                                    <p className="text-xs uppercase tracking-[0.08em] text-slate-500">New Total</p>
                                    <p className="mt-1 text-2xl font-semibold text-slate-100">
                                        {formatCurrency(
                                            Number.parseFloat(selectedExtendOrder?.total_amount_usd ?? "0")
                                            + ((selectedExtendOrder ? estimatedDailyRate(selectedExtendOrder) : 0) * extensionDays)
                                        )}
                                    </p>
                                </div>
                                <div className="rounded-xl border border-[#2a406d] bg-[#102046] p-3">
                                    <p className="text-xs uppercase tracking-[0.08em] text-slate-500">Estimated New Expiry</p>
                                    <p className="mt-1 text-sm font-semibold text-slate-100">
                                        {selectedExtendOrder?.lab_end_time
                                            ? formatDateTime(
                                                new Date(new Date(selectedExtendOrder.lab_end_time).getTime() + extensionDays * 24 * 60 * 60 * 1000).toISOString()
                                            )
                                            : "Will be calculated after checkout"}
                                    </p>
                                </div>
                            </div>
                            <p className="mt-3 text-xs text-slate-400">
                                Extension checkout uses backend validation for allowed extension cap and final pricing.
                            </p>
                            <p className="mt-1 text-xs text-slate-400">
                                Maximum extension cap: {selectedMaxExtensionDays} day(s) · Remaining allowance: {selectedRemainingExtensionDays} day(s).
                            </p>
                            {extendMutation.error && (
                                <p className="mt-2 text-xs text-rose-300">{extensionErrorMessage(extendMutation.error)}</p>
                            )}
                            {selectedRemainingExtensionDays <= 0 && (
                                <p className="mt-2 text-xs text-amber-300">
                                    This order has reached its extension limit.
                                </p>
                            )}
                        </div>

                        <div className="mt-5 flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setIsExtendModalOpen(false)}
                                className="rounded-xl border border-[#2a406d] bg-[#0f1d3a] px-4 py-2.5 text-sm font-semibold text-slate-200"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={() => extendMutation.mutate()}
                                disabled={!selectedExtendOrder || extendMutation.isPending || extensionDays < 1 || selectedRemainingExtensionDays < 1}
                                className="inline-flex items-center gap-2 rounded-xl bg-[#2f84ff] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#216ad0] disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                {extendMutation.isPending ? <LoaderCircle size={15} className="animate-spin" /> : <ArrowRight size={15} />}
                                Confirm & Extend
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </DashboardLayout>
    );
}
