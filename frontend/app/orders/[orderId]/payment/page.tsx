"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
    AlertCircle,
    ArrowRight,
    Bell,
    CheckCircle2,
    ExternalLink,
    LoaderCircle,
    Lock,
    Shield,
} from "lucide-react";
import api from "@/lib/api";
import { extractApiErrorMessage, resolveClientTimeZone } from "@/lib/marketplace";
import { AuthUser } from "@/lib/types";
import { cn } from "@/lib/utils";

interface OrderItemDetail {
    id: string;
    product_id: string;
    start_time: string;
    end_time: string;
    duration_days: number;
    unit_price_usd: string;
    state: string;
}

interface OrderDetailResponse {
    id: string;
    state: string;
    total_amount_usd: string;
    created_at: string;
    updated_at: string;
    items: OrderItemDetail[];
    state_history: Array<{
        from_state: string;
        to_state: string;
        triggered_by: string;
        notes: string;
        created_at: string;
    }>;
}

interface ProductDetail {
    id: string;
    name: string;
    product_type: string;
    lab_name: string;
}

interface CheckoutSessionResponse {
    checkout_url: string;
    stripe_session_id: string;
}

type BannerTone = "info" | "success" | "warn";
type WebhookTone = "ok" | "warn" | "info";

interface IntegrationsStatusResponse {
    stripe: {
        mode: "mock" | "real" | string;
    };
}

function parseAmount(value: string | undefined): number {
    const parsed = Number.parseFloat(value ?? "");
    return Number.isNaN(parsed) ? 0 : parsed;
}

function formatUsd(amount: number): string {
    return `$${amount.toFixed(2)}`;
}

function formatDateLabel(value: string, timeZone: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return "--";
    }
    return date.toLocaleDateString([], {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone,
    });
}

function formatTimeLabel(value: string, timeZone: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return "--";
    }
    return date.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        timeZone,
    });
}

function normalizePaymentStatus(statusValue: string | null): "success" | "cancelled" | null {
    if (!statusValue) {
        return null;
    }

    if (statusValue.startsWith("success")) {
        return "success";
    }
    if (statusValue.startsWith("cancelled")) {
        return "cancelled";
    }
    return null;
}

function formatDateTime(value: string, timeZone: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return "--";
    }
    return date.toLocaleString([], {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone,
    });
}

function readCustomerName(): string {
    if (typeof window === "undefined") {
        return "Cloud User";
    }

    const raw = localStorage.getItem("user");
    if (!raw) {
        return "Cloud User";
    }

    try {
        const parsed = JSON.parse(raw) as Partial<AuthUser>;
        const fullName = [parsed.first_name, parsed.last_name].filter((value) => typeof value === "string" && value.length > 0).join(" ");
        return fullName || parsed.email || "Cloud User";
    } catch {
        return "Cloud User";
    }
}

export default function OrderPaymentPage() {
    const router = useRouter();
    const params = useParams<{ orderId: string }>();
    const searchParams = useSearchParams();

    const orderId = typeof params?.orderId === "string" ? params.orderId : "";
    const paymentStatus = normalizePaymentStatus(searchParams.get("status"));

    const [clientTimeZone, setClientTimeZone] = useState("UTC");
    const [customerName, setCustomerName] = useState("Cloud User");
    const [redirectCountdown, setRedirectCountdown] = useState<number | null>(null);

    useEffect(() => {
        setClientTimeZone(resolveClientTimeZone());
        setCustomerName(readCustomerName());
    }, []);

    const orderQuery = useQuery({
        queryKey: ["customer-order-payment", orderId],
        enabled: orderId.length > 0,
        queryFn: async () => {
            const response = await api.get<OrderDetailResponse>(`/api/v1/orders/${orderId}`);
            return response.data;
        },
        refetchInterval: (query) => {
            const state = (query.state.data as OrderDetailResponse | undefined)?.state;
            if (paymentStatus === "success" && state === "PENDING_PAYMENT") {
                return 3500;
            }
            return false;
        },
    });

    const integrationsQuery = useQuery({
        queryKey: ["integrations", "status"],
        queryFn: async () => {
            const response = await api.get<IntegrationsStatusResponse>("/api/v1/integrations/status");
            return response.data;
        },
    });

    const order = orderQuery.data;
    const primaryItem = order?.items?.[0];

    const productId = primaryItem?.product_id ?? "";
    const productQuery = useQuery({
        queryKey: ["payment-product", productId],
        enabled: productId.length > 0,
        queryFn: async () => {
            const response = await api.get<ProductDetail>(`/api/v1/products/${productId}`);
            return response.data;
        },
    });

    const checkoutMutation = useMutation({
        mutationFn: async () => {
            if (!orderId) {
                throw new Error("Missing order id");
            }

            const origin = window.location.origin;
            const response = await api.post<CheckoutSessionResponse>("/api/v1/checkout/session", {
                order_id: orderId,
                success_url: `${origin}/orders/${orderId}/payment?status=success`,
                cancel_url: `${origin}/orders/${orderId}/payment?status=cancelled`,
            });
            return response.data;
        },
        onSuccess: (payload) => {
            window.location.assign(payload.checkout_url);
        },
    });

    const canProceedToCheckout = order?.state === "PENDING_PAYMENT";
    const checkoutError = checkoutMutation.error ? extractApiErrorMessage(checkoutMutation.error) : null;

    useEffect(() => {
        if (paymentStatus === "success" && order?.state && order.state !== "PENDING_PAYMENT") {
            setRedirectCountdown(6);
            return;
        }
        setRedirectCountdown(null);
    }, [paymentStatus, order?.state]);

    useEffect(() => {
        if (redirectCountdown === null) {
            return;
        }
        if (redirectCountdown <= 0) {
            router.push(`/dashboard?payment=success&order_id=${orderId}`);
            return;
        }
        const timer = window.setTimeout(() => {
            setRedirectCountdown((current) => (current === null ? null : current - 1));
        }, 1000);
        return () => window.clearTimeout(timer);
    }, [redirectCountdown, router, orderId]);

    const labFeeAmount = parseAmount(primaryItem?.unit_price_usd);
    const totalAmount = parseAmount(order?.total_amount_usd);
    const addOnsAmount = Math.max(totalAmount - labFeeAmount, 0);

    const summaryLabName = productQuery.data?.name ?? (primaryItem ? `Lab ${primaryItem.product_id.slice(0, 8).toUpperCase()}` : "--");
    const summaryStartDate = primaryItem ? formatDateLabel(primaryItem.start_time, clientTimeZone) : "--";
    const summaryTimeSlot = primaryItem ? `${formatTimeLabel(primaryItem.start_time, clientTimeZone)} (${clientTimeZone})` : "--";
    const summaryDuration = primaryItem ? `${primaryItem.duration_days * 24} Hours` : "--";
    const summaryNodeType = productQuery.data?.product_type ? productQuery.data.product_type.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "High-Perf";

    const statusBanner = useMemo((): { tone: BannerTone; message: string } | null => {
        if (paymentStatus === "success" && order?.state === "PENDING_PAYMENT") {
            return {
                tone: "info",
                message: "Payment callback received. Waiting for backend confirmation; this page refreshes automatically.",
            };
        }
        if (paymentStatus === "success" && order && order.state !== "PENDING_PAYMENT") {
            return {
                tone: "success",
                message:
                    redirectCountdown !== null
                        ? `Payment confirmed. Current order state: ${order.state}. Redirecting to dashboard in ${redirectCountdown}s.`
                        : `Payment confirmed. Current order state: ${order.state}.`,
            };
        }
        if (paymentStatus === "cancelled") {
            return {
                tone: "warn",
                message: "Payment was cancelled. You can review details and retry when ready.",
            };
        }
        return null;
    }, [paymentStatus, order, redirectCountdown]);

    const latestStripeTransition = useMemo(() => {
        const history = order?.state_history ?? [];
        const stripeOnly = history.filter((entry) => entry.triggered_by === "stripe");
        return stripeOnly[stripeOnly.length - 1] ?? null;
    }, [order?.state_history]);

    const webhookHealth = useMemo((): { tone: WebhookTone; label: string; message: string } => {
        const stripeMode = integrationsQuery.data?.stripe.mode;
        if (stripeMode === "mock") {
            return {
                tone: "warn",
                label: "Mock mode enabled",
                message: "Real Stripe callbacks are disabled. Set STRIPE_MOCK_MODE=false and restart backend.",
            };
        }
        if (latestStripeTransition) {
            return {
                tone: "ok",
                label: "Callback received",
                message: `Stripe signal processed at ${formatDateTime(latestStripeTransition.created_at, clientTimeZone)}.`,
            };
        }
        if (paymentStatus === "success" && order?.state === "PENDING_PAYMENT") {
            return {
                tone: "info",
                label: "Waiting for callback",
                message: "Checkout returned, but webhook event has not been processed yet.",
            };
        }
        return {
            tone: "info",
            label: "Idle",
            message: "No Stripe callback processed for this order yet.",
        };
    }, [integrationsQuery.data?.stripe.mode, latestStripeTransition, paymentStatus, order?.state, clientTimeZone]);

    return (
        <div className="min-h-screen bg-[radial-gradient(95%_85%_at_50%_0%,#0d244f_0%,#040a1f_58%)] text-slate-100">
            <header className="border-b border-[#1b2f53] bg-[#060f26]/90 backdrop-blur">
                <div className="mx-auto flex h-20 w-full max-w-[1400px] items-center justify-between px-5 md:px-8">
                    <div className="flex items-center gap-3">
                        <span className="text-xl text-[#3d96ff]">✦</span>
                        <span className="text-3xl font-bold">CloudMyLab</span>
                    </div>
                    <nav className="hidden items-center gap-7 text-sm text-slate-300 md:flex">
                        <Link href="/marketplace" className="transition hover:text-white">Labs</Link>
                        <Link href="/dashboard" className="transition hover:text-white">My Bookings</Link>
                        <a href="#" className="transition hover:text-white">Resources</a>
                        <a href="#" className="transition hover:text-white">Support</a>
                    </nav>
                    <div className="flex items-center gap-3">
                        <button type="button" className="rounded-2xl border border-[#2d4672] bg-[#111f3d] p-2.5 text-slate-200">
                            <Bell size={16} />
                        </button>
                        <button type="button" className="rounded-2xl border border-[#2d4672] bg-[#111f3d] p-2.5 text-slate-200">
                            <Shield size={16} />
                        </button>
                    </div>
                </div>
            </header>

            <main className="mx-auto w-full max-w-[1400px] px-5 pb-14 pt-10 md:px-8">
                <div className="mb-7 flex flex-wrap items-center gap-2 text-sm text-slate-400">
                    <Link href="/dashboard" className="transition hover:text-slate-200">Home</Link>
                    <span>›</span>
                    <Link href="/marketplace" className="transition hover:text-slate-200">Lab Booking</Link>
                    <span>›</span>
                    <span className="text-[#4fa0ff]">Payment</span>
                </div>

                <h1 className="text-4xl font-bold tracking-tight md:text-5xl">Order Confirmation &amp; Payment</h1>
                <p className="mt-4 max-w-4xl text-lg text-slate-400 md:text-2xl">
                    Review your lab details and complete the payment to provision your instance instantly.
                </p>

                {statusBanner && (
                    <section
                        className={cn(
                            "mt-6 rounded-2xl border px-4 py-3 text-sm",
                            statusBanner.tone === "success" && "border-emerald-500/40 bg-emerald-950/30 text-emerald-200",
                            statusBanner.tone === "info" && "border-[#2d4f86] bg-[#112447] text-slate-200",
                            statusBanner.tone === "warn" && "border-amber-500/40 bg-amber-950/30 text-amber-200"
                        )}
                    >
                        {statusBanner.message}
                    </section>
                )}

                <section className="mt-4 rounded-2xl border border-[#2a436e] bg-[#0f2040] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <h2 className="text-sm font-semibold uppercase tracking-[0.12em] text-slate-300">Stripe Webhook Health</h2>
                        <span
                            className={cn(
                                "rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-[0.08em]",
                                webhookHealth.tone === "ok" && "bg-emerald-950/60 text-emerald-300",
                                webhookHealth.tone === "warn" && "bg-amber-950/60 text-amber-300",
                                webhookHealth.tone === "info" && "bg-[#112c5b] text-[#79b0ff]"
                            )}
                        >
                            {webhookHealth.label}
                        </span>
                    </div>
                    <div className="mt-3 grid gap-2 text-sm text-slate-300 md:grid-cols-2">
                        <p>
                            Stripe mode:{" "}
                            <span className="font-semibold text-slate-100">
                                {integrationsQuery.data?.stripe.mode ?? "loading..."}
                            </span>
                        </p>
                        <p>
                            Webhook endpoint:{" "}
                            <code className="rounded bg-[#0a1733] px-2 py-0.5 text-xs text-slate-200">/api/v1/webhooks/stripe</code>
                        </p>
                        <p className="md:col-span-2">{webhookHealth.message}</p>
                    </div>
                </section>

                {orderQuery.isLoading && (
                    <section className="mt-8 rounded-3xl border border-[#233b67] bg-[#0b1834] p-6 text-slate-300">
                        <LoaderCircle className="mr-2 inline animate-spin" size={16} />
                        Loading order details...
                    </section>
                )}

                {orderQuery.isError && (
                    <section className="mt-8 rounded-3xl border border-rose-500/40 bg-rose-950/30 p-6 text-rose-200">
                        Could not load order details. Please sign in as the order owner and retry.
                    </section>
                )}

                {order && (
                    <div className="mt-8 grid gap-6 xl:grid-cols-[1.7fr_0.85fr]">
                        <section className="space-y-6">
                            <article className="rounded-3xl border border-[#243c67] bg-[#0a1733] p-5 md:p-7">
                                <div className="mb-5 flex items-center gap-3">
                                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#102b5a] text-sm font-bold text-[#51a3ff]">1</span>
                                    <h2 className="text-3xl font-semibold md:text-4xl">Secure Stripe Checkout</h2>
                                </div>

                                <p className="text-lg text-slate-300">
                                    Card and billing details are collected only on Stripe&apos;s hosted checkout page for PCI compliance.
                                    This page is now focused on order confirmation and payment status.
                                </p>

                                <div className="mt-4 grid gap-3 text-sm text-slate-300 md:grid-cols-2">
                                    <div className="rounded-xl border border-[#2d466f] bg-[#102348] p-3">
                                        <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Customer</p>
                                        <p className="mt-1 font-semibold text-slate-100">{customerName}</p>
                                    </div>
                                    <div className="rounded-xl border border-[#2d466f] bg-[#102348] p-3">
                                        <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Order ID</p>
                                        <p className="mt-1 font-semibold text-slate-100">{order.id.slice(0, 8).toUpperCase()}</p>
                                    </div>
                                </div>
                            </article>

                            <article className="rounded-3xl border border-[#243c67] bg-[#0a1733] p-5 md:p-7">
                                <div className="mb-5 flex items-center gap-3">
                                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#102b5a] text-sm font-bold text-[#51a3ff]">2</span>
                                    <h2 className="text-3xl font-semibold md:text-4xl">After Payment</h2>
                                </div>

                                <div className="space-y-3 text-sm text-slate-300">
                                    <p>
                                        Stripe sends a callback to the backend. Once processed, order state moves from
                                        <span className="mx-1 font-semibold text-slate-100">PENDING_PAYMENT</span>
                                        to
                                        <span className="mx-1 font-semibold text-slate-100">PROVISIONING_SCHEDULED</span>.
                                    </p>
                                    <p>
                                        You can safely leave this page after successful payment. We will redirect you to dashboard automatically.
                                    </p>
                                </div>

                                {paymentStatus === "success" && order.state !== "PENDING_PAYMENT" && (
                                    <button
                                        type="button"
                                        onClick={() => router.push(`/dashboard?payment=success&order_id=${orderId}`)}
                                        className="mt-4 inline-flex h-11 items-center gap-2 rounded-xl border border-[#2f76ff] bg-[#17356e] px-4 text-sm font-semibold text-white transition hover:bg-[#1f4386]"
                                    >
                                        Go To Dashboard
                                        <ArrowRight size={15} />
                                    </button>
                                )}
                            </article>
                        </section>

                        <aside className="xl:sticky xl:top-7 xl:self-start">
                            <article className="rounded-3xl border border-[#243c67] bg-[linear-gradient(180deg,#12294f_0%,#0e2245_34%,#0a1733_100%)] p-6">
                                <h2 className="text-4xl font-semibold">Order Summary</h2>
                                <p className="mt-1 text-sm text-slate-400">{customerName}</p>

                                <div className="mt-5 rounded-2xl border border-[#2d466f] bg-[#102348] p-4">
                                    <p className="text-xs font-semibold uppercase tracking-[0.15em] text-[#56a8ff]">Selected Lab</p>
                                    <p className="mt-2 text-3xl font-semibold leading-tight text-slate-100">{summaryLabName}</p>

                                    <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                                        <div>
                                            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Start Date</p>
                                            <p className="mt-1 text-lg font-semibold text-slate-100">{summaryStartDate}</p>
                                        </div>
                                        <div>
                                            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Time Slot</p>
                                            <p className="mt-1 text-lg font-semibold text-slate-100">{summaryTimeSlot}</p>
                                        </div>
                                        <div>
                                            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Duration</p>
                                            <p className="mt-1 text-lg font-semibold text-slate-100">{summaryDuration}</p>
                                        </div>
                                        <div>
                                            <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Node Type</p>
                                            <p className="mt-1 text-lg font-semibold text-slate-100">{summaryNodeType}</p>
                                        </div>
                                    </div>
                                </div>

                                <div className="mt-5 space-y-2 border-t border-[#2a426a] pt-4 text-base text-slate-300">
                                    <div className="flex items-center justify-between">
                                        <span>Lab Instance Fee</span>
                                        <span className="font-semibold text-slate-100">{formatUsd(labFeeAmount)}</span>
                                    </div>
                                    <div className="flex items-center justify-between">
                                        <span>Configuration Add-ons</span>
                                        <span className="font-semibold text-slate-100">{formatUsd(addOnsAmount)}</span>
                                    </div>
                                    <div className="flex items-center justify-between">
                                        <span>Tax (0%)</span>
                                        <span className="font-semibold text-slate-100">$0.00</span>
                                    </div>
                                </div>

                                <div className="mt-5 border-t border-[#2a426a] pt-4">
                                    <div className="flex items-center justify-between">
                                        <span className="text-3xl font-semibold">Total Amount</span>
                                        <span className="text-5xl font-extrabold text-[#2f84ff]">{formatUsd(totalAmount)}</span>
                                    </div>
                                </div>

                                {checkoutError && (
                                    <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-sm text-rose-200">
                                        <AlertCircle className="mr-1 inline" size={14} />
                                        {checkoutError}
                                    </div>
                                )}

                                {!canProceedToCheckout && order.state !== "PENDING_PAYMENT" && (
                                    <div className="mt-4 rounded-xl border border-emerald-500/40 bg-emerald-950/30 px-3 py-2 text-sm text-emerald-200">
                                        <CheckCircle2 className="mr-1 inline" size={14} />
                                        Order state is `{order.state}`. Payment is already completed or no longer required.
                                    </div>
                                )}

                                <button
                                    type="button"
                                    disabled={!canProceedToCheckout || checkoutMutation.isPending}
                                    onClick={() => checkoutMutation.mutate()}
                                    className="mt-6 inline-flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-[#2f8ceb] text-xl font-semibold text-white transition hover:bg-[#257ad1] disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    {checkoutMutation.isPending ? <LoaderCircle size={18} className="animate-spin" /> : <ExternalLink size={18} />}
                                    Continue To Secure Checkout
                                </button>

                                <p className="mt-3 text-center text-sm text-slate-400">
                                    <Lock size={13} className="mr-1 inline" />
                                    Encrypted 256-bit Secure Transaction
                                </p>
                            </article>

                            <article className="mt-4 rounded-3xl border border-[#243c67] bg-[#0a1733] p-4 text-sm text-slate-300">
                                Need a longer duration or custom setup?{" "}
                                <a href="mailto:sales@cloudmylab.com" className="font-semibold text-[#58aaff] underline">
                                    Contact sales
                                </a>
                            </article>
                        </aside>
                    </div>
                )}
            </main>
        </div>
    );
}
