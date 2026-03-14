"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
    AlertCircle,
    ArrowUpRight,
    CheckCircle2,
    Circle,
    Clipboard,
    Download,
    ExternalLink,
    FileText,
    LoaderCircle,
    RefreshCcw,
    TimerReset,
} from "lucide-react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import api from "@/lib/api";
import { extractApiErrorMessage, resolveClientTimeZone } from "@/lib/marketplace";
import { formatOrderRef } from "@/lib/orderRef";
import { cn } from "@/lib/utils";

interface OrderHistoryEntry {
    from_state: string;
    to_state: string;
    triggered_by: string;
    notes: string;
    created_at: string;
}

interface OrderItemDetail {
    id: string;
    product_id: string;
    product_name: string;
    product_type: string;
    lab_name: string;
    start_time: string;
    end_time: string;
    duration_days: number;
    provision_trigger_time: string;
    unit_price_usd: string;
    state: string;
    lab_access_url: string;
    lab_credentials: Record<string, unknown> | null;
    access_details?: {
        lab?: Record<string, unknown> | null;
        eveng?: Record<string, unknown> | null;
        openstack?: Record<string, unknown> | null;
        inuvika?: Record<string, unknown> | null;
        runner?: Record<string, unknown> | null;
    } | null;
}

interface OrderDetailResponse {
    id: string;
    state: string;
    total_amount_usd: string;
    stripe_payment_intent_id: string | null;
    created_at: string;
    updated_at: string;
    lab_start_time: string | null;
    lab_end_time: string | null;
    provisioning_scheduled_at: string | null;
    provisioning_started_at: string | null;
    last_extended_at: string | null;
    total_extended_days: number;
    items: OrderItemDetail[];
    extensions: OrderExtensionDetail[];
    state_history: OrderHistoryEntry[];
    invoice: {
        invoice_number: string;
        pdf_url: string;
        issued_at: string;
    } | null;
    lab_credentials: {
        eveng_username: string;
        eveng_password: string;
        eveng_lab_url: string;
        inuvika_username: string;
        inuvika_password: string;
        vdi_session_url: string;
        jumphost_ip: string;
    } | null;
}

interface OrderExtensionDetail {
    id: string;
    extension_days: number;
    cost_usd: string;
    paid_at: string | null;
    created_at: string;
}

interface ProductDetail {
    id: string;
    name: string;
    description: string;
    product_type: string;
    lab_name: string;
    default_duration_days: number;
    resource_metadata: Record<string, unknown>;
}

interface ExtensionCheckoutResponse {
    checkout_url: string;
    extension_id: string;
    cost_usd: string;
}

interface AccessGuideRegenerateResponse {
    generated_at: string;
    filename: string;
    mime_type: string;
    content?: string;
    content_base64?: string;
}

type Tab = "overview" | "resources" | "access" | "logs";
type GuideOutputFormat = "markdown" | "docx" | "pdf";

const PROVISIONING_PAGE_STATES = new Set([
    "PAYMENT_CONFIRMED",
    "PROVISIONING_SCHEDULED",
    "PROVISIONING",
    "PROVISIONING_COMPLETE",
    "SUPPORT_QA",
    "READY_FOR_DELIVERY",
]);

const PROVISIONING_PROGRESS: Record<string, number> = {
    PAYMENT_CONFIRMED: 24,
    PROVISIONING_SCHEDULED: 42,
    PROVISIONING: 65,
    PROVISIONING_COMPLETE: 78,
    SUPPORT_QA: 88,
    READY_FOR_DELIVERY: 96,
};

const PROVISIONING_STATE_STEP_INDEX: Record<string, number> = {
    PAYMENT_CONFIRMED: 0,
    PROVISIONING_SCHEDULED: 1,
    PROVISIONING: 2,
    PROVISIONING_COMPLETE: 2,
    SUPPORT_QA: 3,
    READY_FOR_DELIVERY: 3,
};

const PROVISIONING_STEPS = [
    {
        label: "Payment Confirmed",
        helper: "Transaction verified successfully.",
    },
    {
        label: "Allocating Resources",
        helper: "vCPUs and RAM reserved for your private lab.",
    },
    {
        label: "Executing AWX Playbooks",
        helper: "Deploying topology templates and bootstrap workflows.",
    },
    {
        label: "Finalizing Network Config",
        helper: "Running support QA and preparing connection details.",
    },
];

function parseAmount(value: string | undefined): number {
    const parsed = Number.parseFloat(value ?? "");
    return Number.isNaN(parsed) ? 0 : parsed;
}

function formatUsd(value: number): string {
    return `$${value.toFixed(2)}`;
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

function formatDate(value: string, timeZone: string): string {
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

function normalizeState(state: string): string {
    return state.replace(/_/g, " ");
}

function stateTagClasses(state: string): string {
    if (state === "ACTIVE" || state === "EXTENDED") {
        return "border-emerald-500/30 bg-emerald-500/15 text-emerald-300";
    }
    if (state === "FAILED" || state === "QA_FAILED" || state === "CANCELLED") {
        return "border-rose-500/30 bg-rose-500/15 text-rose-300";
    }
    if (state === "DESTROYED") {
        return "border-slate-500/30 bg-slate-500/15 text-slate-300";
    }
    return "border-blue-500/30 bg-blue-500/15 text-blue-200";
}

function asString(value: unknown): string | null {
    if (typeof value !== "string") {
        return null;
    }
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
}

function readGuideLinks(metadata: Record<string, unknown> | undefined): Array<{ label: string; url: string; helper: string }> {
    if (!metadata) {
        return [];
    }

    const mappings: Array<{ key: string; label: string; helper: string }> = [
        { key: "access_guide_pdf_url", label: "Access Guide (PDF)", helper: "Customer-ready reference" },
        { key: "access_guide_docx_url", label: "Access Guide (DOCX)", helper: "Editable handoff version" },
        { key: "guide_pdf_url", label: "Guide Pack (PDF)", helper: "Generated from product metadata" },
        { key: "guide_docx_url", label: "Guide Pack (DOCX)", helper: "Generated from product metadata" },
        { key: "docs_url", label: "Documentation Portal", helper: "External product documentation" },
        { key: "runbook_url", label: "Runbook", helper: "Operational runbook" },
    ];

    return mappings
        .map((entry) => {
            const url = asString(metadata[entry.key]);
            if (!url) {
                return null;
            }
            return { label: entry.label, url, helper: entry.helper };
        })
        .filter((entry): entry is { label: string; url: string; helper: string } => entry !== null);
}

function canViewCustomerAccess(state: string | undefined): boolean {
    return state === "ACTIVE" || state === "EXTENDED";
}

function readAccessFields(
    primaryItem: OrderItemDetail | undefined,
    options?: { gatedByLifecycle?: boolean }
): Array<{
    key: string;
    title: string;
    accent: string;
    fields: Array<{ key: string; label: string; value: string; href?: string; copyable?: boolean }>;
}> {
    if (!primaryItem) {
        return [];
    }

    if (options?.gatedByLifecycle) {
        return [
            {
                key: "pending",
                title: "Access Details",
                accent: "border-[#2c4f86] bg-[#122748]",
                fields: [
                    {
                        key: "pending",
                        label: "Status",
                        value: "Access details and guide will be visible after support QA approval and delivery.",
                        copyable: false,
                    },
                ],
            },
        ];
    }

    const details = primaryItem.access_details ?? {};
    const orderCredentials = order.lab_credentials ?? {};
    const itemCredentials = primaryItem.lab_credentials ?? {};

    // Use centralized credentials if available, fallback to item credentials
    const centralCreds = orderCredentials.eveng_username ? orderCredentials : null;
    const credentials = centralCreds ?? itemCredentials;

    const evengLabUrl = asString(details?.eveng?.lab_url)
        || asString(details?.lab?.access_url)
        || asString(primaryItem.lab_access_url)
        || asString(orderCredentials.eveng_lab_url);
    const evengUsername = asString(details?.eveng?.username)
        || asString(credentials.eveng_username)
        || asString(credentials.username);
    const evengPassword = asString(details?.eveng?.password)
        || asString(credentials.eveng_password)
        || asString(credentials.password);
    const inuvikaSessionUrl = asString(details?.inuvika?.vdi_session_url) 
        || asString(credentials.vdi_session_url)
        || asString(orderCredentials.vdi_session_url);
    const inuvikaUsername = asString(details?.inuvika?.username)
        || asString(credentials.inuvika_username)
        || asString(orderCredentials.inuvika_username);
    const inuvikaPassword = asString(details?.inuvika?.password) 
        || asString(credentials.inuvika_password)
        || asString(credentials.inuvika_password)
        || evengPassword;

    const sections = [
        {
            key: "eveng",
            title: "EVENG INFO",
            accent: "border-cyan-500/40 bg-cyan-950/20",
            fields: [
                {
                    key: "eveng_lab_url",
                    label: "Lab URL",
                    value: evengLabUrl || "Not available yet",
                    href: evengLabUrl || undefined,
                    copyable: Boolean(evengLabUrl),
                },
                {
                    key: "eveng_username",
                    label: "Username",
                    value: evengUsername || "Not available yet",
                    copyable: Boolean(evengUsername),
                },
                {
                    key: "eveng_password",
                    label: "Password",
                    value: evengPassword || "Not available yet",
                    copyable: Boolean(evengPassword),
                },
            ],
        },
        {
            key: "inuvika",
            title: "Inuvika",
            accent: "border-indigo-500/40 bg-indigo-950/20",
            fields: [
                {
                    key: "inuvika_vdi_session_url",
                    label: "VDI Session URL",
                    value: inuvikaSessionUrl || "Not available yet",
                    href: inuvikaSessionUrl || undefined,
                    copyable: Boolean(inuvikaSessionUrl),
                },
                {
                    key: "inuvika_username",
                    label: "Username",
                    value: inuvikaUsername || "Not available yet",
                    copyable: Boolean(inuvikaUsername),
                },
                {
                    key: "inuvika_password",
                    label: "Password",
                    value: inuvikaPassword || "Not available yet",
                    copyable: Boolean(inuvikaPassword),
                },
            ],
        },
    ];

    const hasAny = sections.some((section) =>
        section.fields.some((field) => field.value !== "Not available yet")
    );

    if (!hasAny) {
        return [
            {
                key: "pending",
                title: "Access Details",
                accent: "border-[#2c4f86] bg-[#122748]",
                fields: [
                    {
                        key: "pending",
                        label: "Status",
                        value: "Access credentials will appear once provisioning completes.",
                        copyable: false,
                    },
                ],
            },
        ];
    }

    return sections;
}

function downloadGuidePayload(orderId: string, payload: AccessGuideRegenerateResponse): void {
    let blob: Blob;
    if (payload.content_base64) {
        const raw = atob(payload.content_base64);
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i += 1) {
            bytes[i] = raw.charCodeAt(i);
        }
        blob = new Blob([bytes], { type: payload.mime_type || "application/octet-stream" });
    } else {
        blob = new Blob([payload.content ?? ""], { type: payload.mime_type || "text/markdown" });
    }

    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = payload.filename || `access-guide-${orderId.slice(0, 8)}.md`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.URL.revokeObjectURL(url);
}

export default function OrderDetailPage() {
    const params = useParams<{ orderId: string }>();
    const searchParams = useSearchParams();
    const orderId = typeof params?.orderId === "string" ? params.orderId : "";

    const [timeZone, setTimeZone] = useState("UTC");
    const [tab, setTab] = useState<Tab>("access");
    const [extensionDays, setExtensionDays] = useState(1);
    const [copiedField, setCopiedField] = useState<string | null>(null);
    const [guideGeneratedAt, setGuideGeneratedAt] = useState<string | null>(null);

    useEffect(() => {
        setTimeZone(resolveClientTimeZone());
    }, []);

    const extensionState = searchParams.get("extension");

    const orderQuery = useQuery({
        queryKey: ["customer-order-detail", orderId],
        enabled: orderId.length > 0,
        queryFn: async () => {
            const response = await api.get<OrderDetailResponse>(`/api/v1/orders/${orderId}`);
            return response.data;
        },
        refetchInterval: (query) => {
            const state = (query.state.data as OrderDetailResponse | undefined)?.state;
            return state && PROVISIONING_PAGE_STATES.has(state) ? 5_000 : false;
        },
        refetchIntervalInBackground: true,
    });

    const order = orderQuery.data;
    const showProvisioningView = Boolean(order && PROVISIONING_PAGE_STATES.has(order.state));
    const provisioningProgress = order ? (PROVISIONING_PROGRESS[order.state] ?? 12) : 0;
    const provisioningStepIndex = order ? (PROVISIONING_STATE_STEP_INDEX[order.state] ?? 0) : 0;
    const provisioningLastUpdate = order?.state_history?.at(-1);
    const productIds = useMemo(() => {
        if (!order) {
            return [];
        }
        return Array.from(new Set(order.items.map((item) => item.product_id)));
    }, [order]);

    const productsQuery = useQuery({
        queryKey: ["order-detail-products", productIds.join(",")],
        enabled: productIds.length > 0,
        queryFn: async () => {
            const responses = await Promise.all(
                productIds.map(async (id) => {
                    const response = await api.get<ProductDetail>(`/api/v1/products/${id}`);
                    return response.data;
                })
            );
            return responses;
        },
    });

    const productMap = useMemo(() => {
        const map = new Map<string, ProductDetail>();
        (productsQuery.data ?? []).forEach((product) => {
            map.set(product.id, product);
        });
        return map;
    }, [productsQuery.data]);

    const primaryItem = order?.items?.[0];
    const primaryProduct = primaryItem ? productMap.get(primaryItem.product_id) : undefined;
    const isAccessUnlocked = canViewCustomerAccess(order?.state);
    const latestExtension = useMemo(() => {
        if (!order?.extensions?.length) {
            return null;
        }
        return [...order.extensions]
            .filter((entry) => entry.paid_at)
            .sort((a, b) => new Date(a.paid_at ?? a.created_at).getTime() - new Date(b.paid_at ?? b.created_at).getTime())
            .at(-1);
    }, [order?.extensions]);
    const guideLinks = isAccessUnlocked ? readGuideLinks(primaryProduct?.resource_metadata) : [];
    const accessSections = readAccessFields(primaryItem, { gatedByLifecycle: !isAccessUnlocked });
    const launchConsoleUrl = asString(primaryItem?.access_details?.lab?.access_url)
        || asString(primaryItem?.access_details?.eveng?.lab_url)
        || asString(primaryItem?.lab_access_url);

    const extensionMutation = useMutation({
        mutationFn: async () => {
            if (!orderId) {
                throw new Error("Missing order id");
            }
            const origin = window.location.origin;
            const response = await api.post<ExtensionCheckoutResponse>(`/api/v1/orders/${orderId}/extend`, {
                extension_days: extensionDays,
                success_url: `${origin}/orders/${orderId}?extension=success`,
                cancel_url: `${origin}/orders/${orderId}?extension=cancelled`,
            });
            return response.data;
        },
        onSuccess: (payload) => {
            window.location.assign(payload.checkout_url);
        },
    });

    const canExtend = order?.state === "ACTIVE" || order?.state === "EXTENDED";
    const extensionError = extensionMutation.error ? extractApiErrorMessage(extensionMutation.error) : null;
    const invoiceMutation = useMutation({
        mutationFn: async () => {
            if (!orderId) {
                throw new Error("Missing order id");
            }
            const response = await api.get<Blob>(`/api/v1/orders/${orderId}/invoice`, { responseType: "blob" });
            return response;
        },
        onSuccess: (response) => {
            const contentDisposition = response.headers["content-disposition"] as string | undefined;
            const filenameMatch = contentDisposition?.match(/filename=\"?([^"]+)\"?/i);
            const filename = filenameMatch?.[1] ?? `invoice-${orderId.slice(0, 8)}.csv`;
            const url = window.URL.createObjectURL(response.data);
            const anchor = document.createElement("a");
            anchor.href = url;
            anchor.download = filename;
            document.body.append(anchor);
            anchor.click();
            anchor.remove();
            window.URL.revokeObjectURL(url);
        },
    });

    const regenerateGuideMutation = useMutation({
        mutationFn: async (outputFormat: GuideOutputFormat) => {
            if (!orderId) {
                throw new Error("Missing order id");
            }
            const response = await api.post<AccessGuideRegenerateResponse>(`/api/v1/orders/${orderId}/access-guide/regenerate`, {
                output_format: outputFormat,
            });
            return response.data;
        },
        onSuccess: (payload) => {
            downloadGuidePayload(orderId, payload);
            setGuideGeneratedAt(payload.generated_at);
        },
    });
    const invoiceError = invoiceMutation.error ? extractApiErrorMessage(invoiceMutation.error) : null;
    const regenerateGuideError = regenerateGuideMutation.error ? extractApiErrorMessage(regenerateGuideMutation.error) : null;

    const subtotal = useMemo(() => {
        if (!order) {
            return 0;
        }
        return order.items.reduce((sum, item) => sum + parseAmount(item.unit_price_usd), 0);
    }, [order]);
    const total = parseAmount(order?.total_amount_usd);

    const timeline = useMemo(() => {
        const history = order?.state_history ?? [];
        const findStepTime = (states: string[]) => {
            const hit = history.find((entry) => states.includes(entry.to_state));
            return hit?.created_at ?? null;
        };
        return [
            { label: "Order Placed", done: true, at: findStepTime(["PENDING_PAYMENT"]) ?? order?.created_at ?? null },
            { label: "Payment Confirmed", done: Boolean(findStepTime(["PAYMENT_CONFIRMED"])), at: findStepTime(["PAYMENT_CONFIRMED"]) },
            {
                label: "Lab Provisioning",
                done: Boolean(findStepTime(["PROVISIONING_SCHEDULED", "PROVISIONING", "PROVISIONING_COMPLETE"])),
                at: findStepTime(["PROVISIONING_SCHEDULED", "PROVISIONING", "PROVISIONING_COMPLETE"]),
            },
            {
                label: "Delivered / Active",
                done: Boolean(findStepTime(["READY_FOR_DELIVERY", "ACTIVE", "EXTENDED", "DESTROYED"])),
                at: findStepTime(["READY_FOR_DELIVERY", "ACTIVE", "EXTENDED", "DESTROYED"]),
            },
        ];
    }, [order]);

    async function copyToClipboard(key: string, value: string): Promise<void> {
        try {
            await navigator.clipboard.writeText(value);
            setCopiedField(key);
            window.setTimeout(() => setCopiedField((current) => (current === key ? null : current)), 1800);
        } catch {
            setCopiedField(null);
        }
    }

    return (
        <DashboardLayout role="CUSTOMER">
            <div className="mx-auto w-full max-w-[1280px] space-y-6">
                <div className="flex flex-wrap items-center gap-2 text-sm text-slate-400">
                    <Link href="/dashboard" className="transition hover:text-slate-200">
                        Dashboard
                    </Link>
                    <span>›</span>
                    <Link href="/orders/history" className="transition hover:text-slate-200">
                        Order History
                    </Link>
                    <span>›</span>
                    <span className="text-slate-200">{formatOrderRef(orderId)}</span>
                </div>

                {orderQuery.isLoading && (
                    <section className="rounded-3xl border border-[#233b67] bg-[#0b1834] p-6 text-slate-300">
                        <LoaderCircle className="mr-2 inline animate-spin" size={16} />
                        Loading order details...
                    </section>
                )}

                {orderQuery.isError && (
                    <section className="rounded-3xl border border-rose-500/40 bg-rose-950/30 p-6 text-sm text-rose-200">
                        Could not load order details. Please sign in as the order owner and retry.
                    </section>
                )}

                {order && showProvisioningView && (
                    <section className="rounded-[30px] border border-[#1f3158] bg-[radial-gradient(circle_at_top,rgba(47,132,255,0.16),transparent_45%),#081631] p-6 sm:p-8">
                        <div className="mx-auto flex max-w-[760px] flex-col items-center text-center">
                            <div className="relative flex h-56 w-56 items-center justify-center rounded-full border border-[#29477d] bg-[#081733]">
                                <div
                                    className="absolute inset-[14px] rounded-full"
                                    style={{
                                        background: `conic-gradient(#2f84ff ${Math.round((provisioningProgress / 100) * 360)}deg, rgba(34,66,120,0.55) 0deg)`,
                                    }}
                                />
                                <div className="relative z-10 flex h-[170px] w-[170px] flex-col items-center justify-center rounded-full border border-[#27457b] bg-[#06142c]">
                                    <p className="text-5xl font-semibold text-white">{provisioningProgress}%</p>
                                    <p className="mt-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#81b0ff]">Complete</p>
                                </div>
                            </div>

                            <h1 className="mt-6 text-5xl font-semibold tracking-tight text-white">Provisioning your lab environment...</h1>
                            <p className="mt-2 max-w-2xl text-lg text-slate-300">
                                Hang tight while we finalize resources and secure connectivity. This page updates as your order moves through each stage.
                            </p>

                            <div className="mt-6 w-full rounded-3xl border border-[#223b6a] bg-[#0d1e3f] p-5 text-left">
                                <div className="mb-4 flex items-center justify-between gap-2">
                                    <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">Real-Time Status Tracker</p>
                                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-300">Live updates</p>
                                </div>
                                <div className="space-y-4">
                                    {PROVISIONING_STEPS.map((step, index) => {
                                        const done = provisioningStepIndex > index;
                                        const active = provisioningStepIndex === index;
                                        return (
                                            <div key={step.label} className="flex items-start gap-3">
                                                <div className="relative mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#35598f] bg-[#13274d]">
                                                    {done ? (
                                                        <CheckCircle2 size={16} className="text-emerald-300" />
                                                    ) : active ? (
                                                        <LoaderCircle size={16} className="animate-spin text-[#6ca8ff]" />
                                                    ) : (
                                                        <Circle size={16} className="text-slate-500" />
                                                    )}
                                                </div>
                                                <div>
                                                    <p
                                                        className={cn(
                                                            "text-lg font-semibold",
                                                            done ? "text-emerald-200" : active ? "text-[#8fc0ff]" : "text-slate-400"
                                                        )}
                                                    >
                                                        {step.label}
                                                    </p>
                                                    <p className={cn("text-sm", done || active ? "text-slate-300" : "text-slate-500")}>{step.helper}</p>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            <div className="mt-6 w-full rounded-2xl border border-[#23406f] bg-[#0d1e3f] p-4 text-left text-sm text-slate-300">
                                <p className="font-semibold text-slate-100">What happens next?</p>
                                <p className="mt-2">
                                    Once provisioning completes, your order transitions to <span className="font-semibold text-emerald-300">ACTIVE</span> and access credentials appear in this order view.
                                </p>
                                {provisioningLastUpdate && (
                                    <p className="mt-2 text-xs text-slate-400">
                                        Latest event: {normalizeState(provisioningLastUpdate.to_state)} at{" "}
                                        {formatDateTime(provisioningLastUpdate.created_at, timeZone)}
                                    </p>
                                )}
                            </div>

                            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                                <Link
                                    href="/orders/history"
                                    className="inline-flex items-center gap-2 rounded-xl border border-[#35558b] bg-[#13274d] px-4 py-2 text-sm font-semibold text-slate-100 transition hover:border-[#4e79bc]"
                                >
                                    Back to Order History
                                </Link>
                                <Link
                                    href="/support"
                                    className="inline-flex items-center gap-2 rounded-xl border border-[#2f84ff] px-4 py-2 text-sm font-semibold text-[#8fb7ff] transition hover:bg-[#153368]"
                                >
                                    Contact Support
                                </Link>
                            </div>
                        </div>
                    </section>
                )}

                {order && !showProvisioningView && (
                    <>
                        <section className="rounded-3xl border border-[#1f3158] bg-[#08162f] p-6">
                            <div className="flex flex-wrap items-start justify-between gap-4">
                                <div>
                                    <div className="flex flex-wrap items-center gap-3">
                                        <h1 className="text-5xl font-semibold tracking-tight text-slate-100">{formatOrderRef(order.id)}</h1>
                                        <span
                                            className={cn(
                                                "rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-[0.1em]",
                                                stateTagClasses(order.state)
                                            )}
                                        >
                                            {normalizeState(order.state)}
                                        </span>
                                    </div>
                                    <p className="mt-2 text-slate-400">
                                        Placed on {formatDateTime(order.created_at, timeZone)}
                                        {order.stripe_payment_intent_id ? ` • Transaction ID: ${order.stripe_payment_intent_id}` : ""}
                                    </p>
                                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                                        <span className="rounded-full border border-[#2a406d] bg-[#102247] px-3 py-1 text-slate-200">
                                            Provisioning started:{" "}
                                            {order.provisioning_started_at
                                                ? formatDateTime(order.provisioning_started_at, timeZone)
                                                : order.provisioning_scheduled_at
                                                  ? `Scheduled ${formatDateTime(order.provisioning_scheduled_at, timeZone)}`
                                                  : "Pending"}
                                        </span>
                                        <span className="rounded-full border border-[#2a406d] bg-[#102247] px-3 py-1 text-slate-200">
                                            Lab window:{" "}
                                            {order.lab_start_time ? formatDateTime(order.lab_start_time, timeZone) : "--"} →{" "}
                                            {order.lab_end_time ? formatDateTime(order.lab_end_time, timeZone) : "--"}
                                        </span>
                                        {order.last_extended_at && (
                                            <span className="rounded-full border border-emerald-500/35 bg-emerald-950/40 px-3 py-1 text-emerald-300">
                                                Extended on {formatDateTime(order.last_extended_at, timeZone)}
                                                {order.total_extended_days > 0 ? ` (+${order.total_extended_days} day(s))` : ""}
                                            </span>
                                        )}
                                    </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-3">
                                    <button
                                        type="button"
                                        onClick={() => invoiceMutation.mutate()}
                                        disabled={invoiceMutation.isPending}
                                        className="inline-flex items-center gap-2 rounded-xl border border-[#2a406d] bg-[#101e3c] px-4 py-2.5 text-sm font-semibold text-slate-200 transition hover:border-[#3a63ac]"
                                    >
                                        {invoiceMutation.isPending ? <LoaderCircle size={16} className="animate-spin" /> : <Download size={16} />}
                                        Download Invoice
                                    </button>
                                    <Link
                                        href="/marketplace"
                                        className="inline-flex items-center gap-2 rounded-xl bg-[#2f84ff] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#216ad0]"
                                    >
                                        <RefreshCcw size={16} />
                                        Reorder
                                    </Link>
                                </div>
                            </div>
                            {invoiceError && (
                                <p className="mt-3 text-xs text-rose-300">
                                    <AlertCircle size={12} className="mr-1 inline" />
                                    {invoiceError}
                                </p>
                            )}

                            <div className="mt-6 inline-flex rounded-2xl border border-[#2a406d] bg-[#112140] p-1">
                                {[
                                    { key: "overview", label: "Overview" },
                                    { key: "resources", label: "Resources" },
                                    { key: "access", label: "Access" },
                                    { key: "logs", label: "Logs" },
                                ].map((entry) => (
                                    <button
                                        key={entry.key}
                                        type="button"
                                        onClick={() => setTab(entry.key as Tab)}
                                        className={cn(
                                            "rounded-xl px-5 py-2 text-sm font-semibold transition",
                                            tab === entry.key ? "bg-[#2f84ff] text-white" : "text-slate-300 hover:text-white"
                                        )}
                                    >
                                        {entry.label}
                                    </button>
                                ))}
                            </div>

                            {extensionState === "success" && (
                                <div className="mt-5 rounded-xl border border-emerald-500/35 bg-emerald-950/30 px-4 py-3 text-sm text-emerald-200">
                                    Extension checkout completed. Backend confirmation is processed asynchronously.
                                </div>
                            )}

                            {extensionState === "cancelled" && (
                                <div className="mt-5 rounded-xl border border-amber-500/35 bg-amber-950/30 px-4 py-3 text-sm text-amber-200">
                                    Extension payment was cancelled.
                                </div>
                            )}
                        </section>

                        <div className="grid gap-6 xl:grid-cols-[1.75fr_0.95fr]">
                            <section className="space-y-6">
                                {(tab === "access" || tab === "overview") && (
                                    <div className="grid gap-6 md:grid-cols-2">
                                        <article className="rounded-3xl border border-[#1f3158] bg-[#0a152f] p-5">
                                            <h2 className="text-3xl font-semibold text-slate-100">Access Details</h2>
                                            <p className="mt-1 text-sm text-slate-400">Connection endpoints and credentials.</p>
                                            <div className="mt-4 space-y-4">
                                                {accessSections.map((section) => (
                                                    <div key={section.key} className={cn("rounded-2xl border p-3", section.accent)}>
                                                        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-300">{section.title}</p>
                                                        <div className="mt-2.5 space-y-2">
                                                            {section.fields.map((field) => (
                                                                <div key={field.key} className="rounded-xl border border-[#2a406d] bg-[#0f1d3a] p-2.5">
                                                                    <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-400">{field.label}</p>
                                                                    <div className="mt-1 flex items-center gap-2">
                                                                        {field.href ? (
                                                                            <a
                                                                                href={field.href}
                                                                                target="_blank"
                                                                                rel="noreferrer"
                                                                                className="line-clamp-1 text-sm font-semibold text-[#78beff] hover:underline"
                                                                            >
                                                                                {field.value}
                                                                            </a>
                                                                        ) : (
                                                                            <p className="line-clamp-1 text-sm font-semibold text-slate-100">{field.value}</p>
                                                                        )}
                                                                        {field.copyable && (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => void copyToClipboard(field.key, field.value)}
                                                                                className="ml-auto inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#2d4570] bg-[#13274d] text-slate-200 transition hover:border-[#3a63ac]"
                                                                            >
                                                                                <Clipboard size={14} />
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                    {copiedField === field.key && <p className="mt-1 text-xs text-emerald-300">Copied</p>}
                                                                </div>
                                                            ))}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </article>

                                        <article className="rounded-3xl border border-[#1f3158] bg-[#0a152f] p-5">
                                            <h2 className="text-3xl font-semibold text-slate-100">Access Guide</h2>
                                            <p className="mt-1 text-sm text-slate-400">Documentation and onboarding references.</p>

                                            <div className="mt-4 space-y-3">
                                                {!isAccessUnlocked && (
                                                    <div className="rounded-2xl border border-dashed border-[#325384] bg-[#0f1d3a] p-4 text-sm text-slate-300">
                                                        Guide links and downloads unlock after support QA approval and delivery.
                                                    </div>
                                                )}

                                                {isAccessUnlocked && guideLinks.length === 0 && (
                                                    <div className="rounded-2xl border border-dashed border-[#325384] bg-[#0f1d3a] p-4 text-sm text-slate-300">
                                                        No guide links found in product metadata. You can still use access details to connect.
                                                    </div>
                                                )}

                                                {guideLinks.map((guide) => (
                                                    <a
                                                        key={`${guide.label}-${guide.url}`}
                                                        href={guide.url}
                                                        target="_blank"
                                                        rel="noreferrer"
                                                        className="flex items-center justify-between rounded-2xl border border-[#2a406d] bg-[#0f1d3a] p-3 transition hover:border-[#3a63ac]"
                                                    >
                                                        <div className="flex items-start gap-3">
                                                            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#34558a] bg-[#133068] text-[#6aa9ff]">
                                                                <FileText size={15} />
                                                            </span>
                                                            <div>
                                                                <p className="text-sm font-semibold text-slate-100">{guide.label}</p>
                                                                <p className="text-xs text-slate-400">{guide.helper}</p>
                                                            </div>
                                                        </div>
                                                        <Download size={15} className="text-slate-400" />
                                                    </a>
                                                ))}
                                            </div>

                                            <div className="mt-3 grid grid-cols-3 gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => regenerateGuideMutation.mutate("markdown")}
                                                    disabled={regenerateGuideMutation.isPending || !isAccessUnlocked}
                                                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#2a406d] bg-[#0f1d3a] px-2 py-2 text-xs font-semibold text-slate-300 transition hover:border-[#3a63ac] hover:text-slate-100"
                                                >
                                                    {regenerateGuideMutation.isPending ? <LoaderCircle size={13} className="animate-spin" /> : <RefreshCcw size={13} />}
                                                    MD
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => regenerateGuideMutation.mutate("docx")}
                                                    disabled={regenerateGuideMutation.isPending || !isAccessUnlocked}
                                                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#2a406d] bg-[#0f1d3a] px-2 py-2 text-xs font-semibold text-slate-300 transition hover:border-[#3a63ac] hover:text-slate-100"
                                                >
                                                    {regenerateGuideMutation.isPending ? <LoaderCircle size={13} className="animate-spin" /> : <Download size={13} />}
                                                    DOCX
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => regenerateGuideMutation.mutate("pdf")}
                                                    disabled={regenerateGuideMutation.isPending || !isAccessUnlocked}
                                                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#2a406d] bg-[#0f1d3a] px-2 py-2 text-xs font-semibold text-slate-300 transition hover:border-[#3a63ac] hover:text-slate-100"
                                                >
                                                    {regenerateGuideMutation.isPending ? <LoaderCircle size={13} className="animate-spin" /> : <Download size={13} />}
                                                    PDF
                                                </button>
                                            </div>
                                            {guideGeneratedAt && (
                                                <p className="mt-2 text-xs text-emerald-300">
                                                    Guide regenerated at {formatDateTime(guideGeneratedAt, timeZone)}.
                                                </p>
                                            )}
                                            {regenerateGuideError && (
                                                <p className="mt-2 text-xs text-rose-300">
                                                    <AlertCircle size={12} className="mr-1 inline" />
                                                    {regenerateGuideError}
                                                </p>
                                            )}
                                        </article>
                                    </div>
                                )}

                                {(tab === "overview" || tab === "resources" || tab === "access") && (
                                    <article className="rounded-3xl border border-[#1f3158] bg-[#0a152f]">
                                        <div className="flex items-center justify-between border-b border-[#1f3158] px-5 py-4">
                                            <h2 className="text-3xl font-semibold text-slate-100">Order Summary</h2>
                                            <span className="text-sm text-slate-400">{order.items.length} items</span>
                                        </div>

                                        <div className="overflow-x-auto">
                                            <table className="min-w-full">
                                                <thead className="text-left text-xs font-bold uppercase tracking-[0.12em] text-slate-400">
                                                    <tr className="border-b border-[#1f3158] bg-[#0f1d3a]">
                                                        <th className="px-5 py-3">Description</th>
                                                        <th className="px-5 py-3">Qty</th>
                                                        <th className="px-5 py-3">Unit Price</th>
                                                        <th className="px-5 py-3 text-right">Total</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-[#1f3158]">
                                                    {order.items.map((item) => (
                                                        <tr key={item.id}>
                                                            <td className="px-5 py-4">
                                                                <p className="text-xl font-semibold text-slate-100">{item.product_name || "Lab Session"}</p>
                                                                <p className="text-sm text-slate-400">
                                                                    {item.duration_days * 24} Hours access • {normalizeState(item.state)}
                                                                </p>
                                                            </td>
                                                            <td className="px-5 py-4 text-lg text-slate-200">1</td>
                                                            <td className="px-5 py-4 text-lg text-slate-200">{formatUsd(parseAmount(item.unit_price_usd))}</td>
                                                            <td className="px-5 py-4 text-right text-3xl font-semibold text-slate-100">
                                                                {formatUsd(parseAmount(item.unit_price_usd))}
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>

                                        <div className="space-y-2 border-t border-[#1f3158] px-5 py-4 text-lg text-slate-300">
                                            <div className="flex items-center justify-end gap-8">
                                                <span>Subtotal</span>
                                                <span className="font-semibold text-slate-100">{formatUsd(subtotal)}</span>
                                            </div>
                                            <div className="flex items-center justify-end gap-8">
                                                <span>Tax (0%)</span>
                                                <span className="font-semibold text-slate-100">$0.00</span>
                                            </div>
                                            <div className="flex items-center justify-end gap-8 border-t border-[#1f3158] pt-3">
                                                <span className="text-3xl font-semibold text-slate-100">Total</span>
                                                <span className="text-4xl font-extrabold text-[#2f84ff]">{formatUsd(total)}</span>
                                            </div>
                                        </div>

                                        {order.invoice && (
                                            <div className="mt-4 flex items-center justify-between rounded-2xl border border-[#2a7d4f] bg-[#0d2818] p-4">
                                                <div className="flex items-center gap-3">
                                                    <FileText className="text-emerald-400" size={20} />
                                                    <div>
                                                        <p className="text-sm font-semibold text-emerald-200">Invoice</p>
                                                        <p className="text-xs text-emerald-400/70">{order.invoice.invoice_number}</p>
                                                    </div>
                                                </div>
                                                <a
                                                    href={order.invoice.pdf_url}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500"
                                                >
                                                    <Download size={16} />
                                                    Download PDF
                                                </a>
                                            </div>
                                        )}
                                    </article>
                                )}

                                <article className="rounded-3xl border border-[#1f3158] bg-[#0a152f] p-5">
                                    <h2 className="text-3xl font-semibold text-slate-100">Status Timeline</h2>
                                    <div className="mt-5 grid gap-4 md:grid-cols-4">
                                        {timeline.map((step) => (
                                            <div key={step.label} className="rounded-2xl border border-[#2a406d] bg-[#0f1d3a] p-4 text-center">
                                                <div className="mx-auto inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#2f84ff] bg-[#132f60] text-[#6aa9ff]">
                                                    {step.done ? <CheckCircle2 size={18} /> : <Circle size={18} />}
                                                </div>
                                                <p className="mt-3 text-lg font-semibold text-slate-100">{step.label}</p>
                                                <p className="text-xs text-slate-400">{step.at ? formatDateTime(step.at, timeZone) : "Pending"}</p>
                                            </div>
                                        ))}
                                    </div>
                                </article>
                            </section>

                            <aside className="space-y-6 xl:sticky xl:top-7 xl:self-start">
                                <article className="rounded-3xl border border-[#1f3158] bg-[#0a152f] p-5">
                                    <h2 className="text-3xl font-semibold text-slate-100">Lab Session Details</h2>
                                    <div className="mt-4 space-y-3">
                                        <div className="rounded-2xl border border-[#2a406d] bg-[#0f1d3a] p-3">
                                            <p className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-400">Provisioning Start</p>
                                            <p className="mt-1 text-xl font-semibold text-slate-100">
                                                {order.provisioning_started_at
                                                    ? formatDateTime(order.provisioning_started_at, timeZone)
                                                    : order.provisioning_scheduled_at
                                                      ? `Scheduled ${formatDateTime(order.provisioning_scheduled_at, timeZone)}`
                                                      : "Pending"}
                                            </p>
                                        </div>
                                        <div className="rounded-2xl border border-[#2a406d] bg-[#0f1d3a] p-3">
                                            <p className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-400">Lab Start</p>
                                            <p className="mt-1 text-xl font-semibold text-slate-100">
                                                {order.lab_start_time ? formatDateTime(order.lab_start_time, timeZone) : "--"}
                                            </p>
                                        </div>
                                        <div className="rounded-2xl border border-[#2a406d] bg-[#0f1d3a] p-3">
                                            <p className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-400">Lab End</p>
                                            <p className="mt-1 text-xl font-semibold text-slate-100">
                                                {order.lab_end_time ? formatDateTime(order.lab_end_time, timeZone) : "--"}
                                            </p>
                                        </div>
                                        <div className="rounded-2xl border border-[#2a406d] bg-[#0f1d3a] p-3">
                                            <p className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-400">Duration</p>
                                            <p className="mt-1 text-xl font-semibold text-slate-100">
                                                {primaryItem ? `${primaryItem.duration_days} day(s)` : "--"}
                                            </p>
                                        </div>
                                        <div className="rounded-2xl border border-[#2a406d] bg-[#0f1d3a] p-3">
                                            <p className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-400">Infrastructure</p>
                                            <p className="mt-1 text-xl font-semibold text-slate-100">
                                                {primaryItem?.lab_name || primaryProduct?.lab_name || "CloudMyLab Data Center"}
                                            </p>
                                        </div>
                                        {order.last_extended_at && (
                                            <div className="rounded-2xl border border-emerald-500/35 bg-emerald-950/30 p-3">
                                                <p className="text-xs font-semibold uppercase tracking-[0.1em] text-emerald-300">Extension</p>
                                                <p className="mt-1 text-sm font-semibold text-emerald-200">
                                                    Extended on {formatDateTime(order.last_extended_at, timeZone)}
                                                </p>
                                                <p className="text-xs text-emerald-300/90">
                                                    Total added duration: {order.total_extended_days} day(s)
                                                    {latestExtension?.extension_days ? ` • Latest add-on: ${latestExtension.extension_days} day(s)` : ""}
                                                </p>
                                            </div>
                                        )}
                                    </div>

                                    {isAccessUnlocked && launchConsoleUrl ? (
                                        <a
                                            href={launchConsoleUrl}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="mt-5 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#2f84ff] text-lg font-semibold text-white transition hover:bg-[#216ad0]"
                                        >
                                            Launch Lab Console
                                            <ExternalLink size={16} />
                                        </a>
                                    ) : (
                                        <button
                                            type="button"
                                            disabled
                                            className="mt-5 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-[#2a406d] bg-[#0f1d3a] text-lg font-semibold text-slate-400"
                                        >
                                            Launch Lab Console
                                            <ArrowUpRight size={16} />
                                        </button>
                                    )}

                                    <div className="mt-4 rounded-2xl border border-[#2a406d] bg-[#0f1d3a] p-3">
                                        <p className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-400">Extend Order Duration</p>
                                        <div className="mt-2 flex items-center gap-2">
                                            <input
                                                type="number"
                                                min={1}
                                                value={extensionDays}
                                                onChange={(event) => {
                                                    const parsed = Number.parseInt(event.target.value || "1", 10);
                                                    setExtensionDays(Number.isNaN(parsed) ? 1 : Math.max(1, parsed));
                                                }}
                                                className="h-10 w-24 rounded-lg border border-[#2d4570] bg-[#13274d] px-3 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#2a6cff]/50"
                                            />
                                            <span className="text-sm text-slate-300">day(s)</span>
                                        </div>
                                        <p className="mt-2 text-xs text-slate-400">
                                            Extension is allowed only for ACTIVE/EXTENDED orders and is validated by backend allowance rules.
                                        </p>
                                        {extensionError && (
                                            <p className="mt-2 text-xs text-rose-300">{extensionError}</p>
                                        )}
                                        <button
                                            type="button"
                                            disabled={!canExtend || extensionMutation.isPending}
                                            onClick={() => extensionMutation.mutate()}
                                            className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#355891] bg-[#16305f] text-sm font-semibold text-slate-100 transition hover:border-[#4a73b5] disabled:cursor-not-allowed disabled:opacity-45"
                                        >
                                            {extensionMutation.isPending ? <LoaderCircle size={15} className="animate-spin" /> : <TimerReset size={15} />}
                                            Extend Lab Duration
                                        </button>
                                    </div>
                                </article>

                                <article className="rounded-3xl border border-[#1f3158] bg-[#0a152f] p-4 text-sm text-slate-300">
                                    <p className="font-semibold text-slate-100">Need help with setup or access issues?</p>
                                    <p className="mt-2">Share your order ID with support for faster triage.</p>
                                    <a href="mailto:support@cloudmylab.com" className="mt-2 inline-flex font-semibold text-[#6aa9ff] underline">
                                        Contact support
                                    </a>
                                </article>
                            </aside>
                        </div>

                        {tab === "logs" && (
                            <article className="rounded-3xl border border-[#1f3158] bg-[#0a152f] p-5">
                                <h2 className="text-3xl font-semibold text-slate-100">Order Logs</h2>
                                <div className="mt-4 space-y-2">
                                    {order.state_history.map((entry, index) => (
                                        <div key={`${entry.created_at}-${index}`} className="rounded-2xl border border-[#2a406d] bg-[#0f1d3a] px-4 py-3">
                                            <p className="text-sm font-semibold text-slate-100">
                                                {normalizeState(entry.from_state || "INITIAL")} → {normalizeState(entry.to_state)}
                                            </p>
                                            <p className="text-xs text-slate-400">
                                                {formatDateTime(entry.created_at, timeZone)} • {entry.triggered_by}
                                            </p>
                                            {entry.notes && <p className="mt-1 text-sm text-slate-300">{entry.notes}</p>}
                                        </div>
                                    ))}
                                </div>
                            </article>
                        )}

                        <footer className="border-t border-[#1f3158] pt-4 text-center text-xs text-slate-500">
                            © {new Date().getFullYear()} CloudMyLab. All rights reserved.
                        </footer>
                    </>
                )}
            </div>
        </DashboardLayout>
    );
}
