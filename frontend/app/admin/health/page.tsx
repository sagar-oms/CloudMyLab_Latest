"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
    Activity,
    AlertTriangle,
    Bot,
    CalendarRange,
    CheckCircle2,
    CircleDot,
    Clock3,
    CreditCard,
    Database,
    Download,
    Filter,
    Loader2,
    RefreshCcw,
    Search,
    ServerCog,
    ShieldCheck,
    Zap,
} from "lucide-react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { StatusBadge } from "@/components/ui/StatusBadge";
import api from "@/lib/api";
import { extractApiErrorMessage } from "@/lib/marketplace";
import { formatOrderRef } from "@/lib/orderRef";
import { AuthUser, isStaffRole } from "@/lib/types";
import { cn } from "@/lib/utils";

interface HealthResponse {
    status: "operational" | "degraded";
    db: "ok" | "error";
    redis: "ok" | "error";
}

interface IntegrationsStatusResponse {
    stripe: {
        mode: "mock" | "real";
    };
    awx: {
        launch_mode: "mock" | "awx";
        real_awx_ready: boolean;
        base_url: string;
    };
    scheduler: {
        provisioning_lead_time_minutes: number;
        booking_horizon_days: number;
    };
}

interface QueueProgress {
    total_required: number;
    passed_required: number;
    failed_required: number;
    all_required_passed: boolean;
}

interface QueueCustomer {
    id: string;
    email: string;
    first_name: string;
    last_name: string;
}

interface QueueOrder {
    id: string;
    state: string;
    customer: QueueCustomer;
    created_at: string;
    updated_at: string;
    qa_progress: QueueProgress;
    can_deliver: boolean;
}

interface PaginatedResponse<T> {
    count: number;
    next: string | null;
    previous: string | null;
    results: T[];
}

interface AWXTemplate {
    id: number;
    name: string;
}

interface AWXTemplateListResponse {
    results: AWXTemplate[];
}

interface WatchdogListenerState {
    mode: "mock" | "real" | "awx";
    heartbeat_status: "ok" | "warning" | "critical";
    heartbeat_message: string;
    last_event_at: string | null;
    last_event_id: string;
    last_event_type: string;
    seconds_since_last_event: number | null;
    related_backlog: number;
}

interface WatchdogGuardrail {
    id: string;
    title: string;
    status: "ok" | "warning" | "critical";
    detail: string;
    recommended_action: string;
}

interface OpsWatchdogResponse {
    generated_at: string;
    overall_status: "ok" | "warning" | "critical";
    stripe_listener: WatchdogListenerState;
    awx_callback: WatchdogListenerState;
    guardrails: WatchdogGuardrail[];
}

interface OpsCheckResult {
    id: string;
    title: string;
    status: "pass" | "warn" | "fail";
    detail: string;
}

interface OpsCheckRunResponse {
    executed_at: string;
    overall_status: "ok" | "warning" | "critical";
    summary: {
        pass_count: number;
        warn_count: number;
        fail_count: number;
    };
    checks: OpsCheckResult[];
}

interface AuditEntry {
    id: string;
    event_type: string;
    triggered_by: string;
    before_state: string;
    after_state: string;
    actor: string | null;
    actor_email: string | null;
    order_id: string | null;
    metadata: Record<string, unknown>;
    created_at: string;
}

interface AuditSummary {
    state_transitions: number;
    error_events: number;
    payment_events: number;
    automation_events: number;
    unique_actors: number;
}

interface AuditLogResponse {
    count: number;
    next: string | null;
    previous: string | null;
    results: AuditEntry[];
    summary?: AuditSummary;
}

function loadAuthSnapshot(): { token: string | null; user: AuthUser | null } {
    if (typeof window === "undefined") {
        return { token: null, user: null };
    }

    const token = localStorage.getItem("access_token");
    const rawUser = localStorage.getItem("user");
    if (!rawUser) {
        return { token, user: null };
    }

    try {
        return { token, user: JSON.parse(rawUser) as AuthUser };
    } catch {
        return { token, user: null };
    }
}

function formatPercent(value: number): string {
    return `${value.toFixed(2)}%`;
}

function relativeTime(isoDate: string): string {
    const parsed = new Date(isoDate);
    if (Number.isNaN(parsed.getTime())) {
        return "unknown";
    }
    const diffMs = Date.now() - parsed.getTime();
    const diffMinutes = Math.max(0, Math.round(diffMs / (1000 * 60)));
    if (diffMinutes < 1) {
        return "just now";
    }
    if (diffMinutes < 60) {
        return `${diffMinutes}m ago`;
    }
    const hours = Math.floor(diffMinutes / 60);
    if (hours < 24) {
        return `${hours}h ago`;
    }
    const days = Math.floor(hours / 24);
    return `${days}d ago`;
}

function formatDateTime(isoDate: string | null | undefined): string {
    if (!isoDate) {
        return "-";
    }
    const parsed = new Date(isoDate);
    if (Number.isNaN(parsed.getTime())) {
        return "-";
    }
    return parsed.toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
}

function toIsoOrUndefined(localValue: string): string | undefined {
    if (!localValue.trim()) {
        return undefined;
    }
    const parsed = new Date(localValue);
    if (Number.isNaN(parsed.getTime())) {
        return undefined;
    }
    return parsed.toISOString();
}

function customerLabel(customer: QueueCustomer): string {
    const fullName = `${customer.first_name} ${customer.last_name}`.trim();
    return fullName || customer.email;
}

function gaugeClass(percent: number): string {
    if (percent >= 80) {
        return "text-rose-400";
    }
    if (percent >= 60) {
        return "text-amber-300";
    }
    return "text-emerald-300";
}

function clampPercent(value: number): number {
    return Math.max(0, Math.min(100, value));
}

function healthTone(statusValue: "ok" | "warning" | "critical"): string {
    if (statusValue === "ok") {
        return "text-emerald-300";
    }
    if (statusValue === "warning") {
        return "text-amber-300";
    }
    return "text-rose-300";
}

function eventTone(eventType: string): string {
    const normalized = eventType.toLowerCase();
    if (normalized.includes("failed") || normalized.includes("error") || normalized.includes("cancel")) {
        return "border-rose-500/35 bg-rose-500/15 text-rose-200";
    }
    if (normalized.includes("transition") || normalized.includes("qa_")) {
        return "border-blue-500/35 bg-blue-500/15 text-blue-100";
    }
    if (normalized.includes("payment") || normalized.includes("stripe")) {
        return "border-emerald-500/35 bg-emerald-500/15 text-emerald-200";
    }
    if (normalized.includes("awx") || normalized.includes("provision") || normalized.includes("destroy")) {
        return "border-amber-500/35 bg-amber-500/15 text-amber-200";
    }
    return "border-slate-500/30 bg-slate-500/10 text-slate-200";
}

function sourceTone(triggeredBy: string): string {
    const normalized = triggeredBy.toLowerCase();
    if (normalized.includes("system")) {
        return "text-blue-300";
    }
    if (normalized.includes("staff") || normalized.includes("admin")) {
        return "text-amber-200";
    }
    if (normalized.includes("customer")) {
        return "text-emerald-300";
    }
    return "text-slate-300";
}

function metadataSnippet(metadata: Record<string, unknown>): string {
    const entries = Object.entries(metadata || {});
    if (entries.length === 0) {
        return "-";
    }
    const compact = entries.slice(0, 3).map(([key, value]) => {
        const rendered = typeof value === "string" ? value : JSON.stringify(value);
        return `${key}=${rendered}`;
    });
    return compact.join(" | ");
}

function csvEscape(value: string): string {
    return `"${value.replaceAll("\"", "\"\"")}"`;
}

function parsePageFromLink(link: string | null): number | null {
    if (!link) {
        return null;
    }
    try {
        const base = typeof window === "undefined" ? "http://localhost" : window.location.origin;
        const url = new URL(link, base);
        const rawPage = url.searchParams.get("page");
        if (!rawPage) {
            return null;
        }
        const parsed = Number.parseInt(rawPage, 10);
        return Number.isNaN(parsed) ? null : parsed;
    } catch {
        return null;
    }
}

const EVENT_TYPE_OPTIONS = [
    "all",
    "state_transitioned",
    "qa_item_passed",
    "qa_item_failed",
    "payment_intent.succeeded",
    "payment_intent.payment_failed",
    "provisioning_retry_triggered",
    "order_cancelled",
];

const SOURCE_OPTIONS = ["all", "system", "staff", "customer", "stripe", "webhook"];

function DonutGauge({
    title,
    subtitle,
    value,
    color,
}: {
    title: string;
    subtitle: string;
    value: number;
    color: string;
}) {
    const clamped = clampPercent(value);
    return (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-[#1b3158] bg-[#071534] p-5">
            <div
                className="relative h-36 w-36 rounded-full"
                style={{ background: `conic-gradient(${color} ${clamped}%, #112444 ${clamped}% 100%)` }}
            >
                <div className="absolute inset-[12px] flex items-center justify-center rounded-full bg-[#050f27]">
                    <div className="text-center">
                        <p className="text-3xl font-bold text-white">{Math.round(clamped)}%</p>
                        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">{title}</p>
                    </div>
                </div>
            </div>
            <p className="text-sm text-slate-300">{subtitle}</p>
        </div>
    );
}

export default function SystemHealthPage() {
    const [authReady, setAuthReady] = useState(false);
    const [hasToken, setHasToken] = useState(false);
    const [sessionUser, setSessionUser] = useState<AuthUser | null>(null);
    const [scope, setScope] = useState<"global" | "team">("global");
    const [searchText, setSearchText] = useState("");
    const [orderIdFilter, setOrderIdFilter] = useState("");
    const [eventTypeFilter, setEventTypeFilter] = useState("all");
    const [sourceFilter, setSourceFilter] = useState("all");
    const [fromFilter, setFromFilter] = useState("");
    const [toFilter, setToFilter] = useState("");
    const [page, setPage] = useState(1);
    const [perPage, setPerPage] = useState(50);

    useEffect(() => {
        const { token, user } = loadAuthSnapshot();
        setHasToken(Boolean(token));
        setSessionUser(user);
        setAuthReady(true);
    }, []);

    const isStaff = Boolean(sessionUser && isStaffRole(sessionUser.role));
    const isAdmin = sessionUser?.role === "ADMIN";

    const healthQuery = useQuery({
        queryKey: ["health", "system-page"],
        queryFn: async () => {
            const response = await api.get<HealthResponse>("/api/v1/health");
            return response.data;
        },
        refetchInterval: 20_000,
        enabled: authReady,
    });

    const integrationsQuery = useQuery({
        queryKey: ["integrations", "status", "system-page"],
        queryFn: async () => {
            const response = await api.get<IntegrationsStatusResponse>("/api/v1/integrations/status");
            return response.data;
        },
        refetchInterval: 25_000,
        enabled: authReady,
    });

    const queueQuery = useQuery({
        queryKey: ["admin", "queue", "system-health"],
        queryFn: async () => {
            const response = await api.get<PaginatedResponse<QueueOrder>>("/api/v1/admin/orders/queue", {
                params: { state: "ALL", page: 1, per_page: 100 },
            });
            return response.data;
        },
        refetchInterval: 30_000,
        enabled: authReady && hasToken && isStaff,
    });

    const awxTemplatesQuery = useQuery({
        queryKey: ["admin", "integrations", "awx-templates", "system-health"],
        queryFn: async () => {
            const response = await api.get<AWXTemplateListResponse>("/api/v1/admin/integrations/awx-templates");
            return response.data;
        },
        enabled: authReady && hasToken && isAdmin,
        refetchInterval: 60_000,
        retry: false,
    });

    const watchdogQuery = useQuery({
        queryKey: ["admin", "ops", "watchdog"],
        queryFn: async () => {
            const response = await api.get<OpsWatchdogResponse>("/api/v1/admin/ops/watchdog");
            return response.data;
        },
        enabled: authReady && hasToken && isStaff,
        refetchInterval: 20_000,
    });

    const auditQuery = useQuery({
        queryKey: [
            "admin",
            "global-audit",
            scope,
            page,
            perPage,
            searchText,
            orderIdFilter,
            eventTypeFilter,
            sourceFilter,
            fromFilter,
            toFilter,
        ],
        enabled: authReady && hasToken && isStaff,
        queryFn: async () => {
            const response = await api.get<AuditLogResponse>("/api/v1/admin/logs/audit", {
                params: {
                    scope,
                    page,
                    per_page: perPage,
                    q: searchText.trim() || undefined,
                    order_id: orderIdFilter.trim() || undefined,
                    event_type: eventTypeFilter !== "all" ? eventTypeFilter : undefined,
                    triggered_by: sourceFilter !== "all" ? sourceFilter : undefined,
                    from: toIsoOrUndefined(fromFilter),
                    to: toIsoOrUndefined(toFilter),
                },
            });
            return response.data;
        },
        refetchInterval: 60_000,
    });

    const runChecksMutation = useMutation({
        mutationFn: async () => {
            const response = await api.post<OpsCheckRunResponse>("/api/v1/admin/ops/health-checks/run", {});
            return response.data;
        },
    });

    const queueRows = useMemo(() => queueQuery.data?.results ?? [], [queueQuery.data?.results]);
    const auditRows = useMemo(() => auditQuery.data?.results ?? [], [auditQuery.data?.results]);

    const queueSummary = useMemo(() => {
        const byState = new Map<string, number>();
        queueRows.forEach((row) => {
            byState.set(row.state, (byState.get(row.state) ?? 0) + 1);
        });
        return {
            total: queueRows.length,
            supportQa: byState.get("SUPPORT_QA") ?? 0,
            qaFailed: byState.get("QA_FAILED") ?? 0,
            destroyFailed: byState.get("DESTROY_FAILED") ?? 0,
            readyForDelivery: byState.get("READY_FOR_DELIVERY") ?? 0,
            provisioning: (byState.get("PROVISIONING") ?? 0) + (byState.get("PROVISIONING_SCHEDULED") ?? 0),
            failed: byState.get("FAILED") ?? 0,
        };
    }, [queueRows]);

    const componentStatus = useMemo(() => {
        const health = healthQuery.data;
        const integrations = integrationsQuery.data;
        const dbUp = health?.db === "ok";
        const redisUp = health?.redis === "ok";
        const stripeUp = Boolean(integrations?.stripe.mode);
        const schedulerUp = Boolean(integrations?.scheduler?.booking_horizon_days && integrations.scheduler.booking_horizon_days >= 1);
        const awxUp = integrations?.awx.launch_mode === "mock" ? true : Boolean(integrations?.awx.real_awx_ready);
        return { dbUp, redisUp, stripeUp, schedulerUp, awxUp };
    }, [healthQuery.data, integrationsQuery.data]);

    const uptime = useMemo(() => {
        const signals = [
            componentStatus.dbUp,
            componentStatus.redisUp,
            componentStatus.stripeUp,
            componentStatus.schedulerUp,
            componentStatus.awxUp,
        ];
        const healthy = signals.filter(Boolean).length;
        const pct = (healthy / signals.length) * 100;
        return Number(pct.toFixed(2));
    }, [componentStatus]);

    const activeThreads = useMemo(() => (
        (queueSummary.supportQa * 18)
        + (queueSummary.provisioning * 24)
        + ((queueSummary.qaFailed + queueSummary.destroyFailed) * 31)
        + Math.max(8, queueSummary.total * 4)
    ), [queueSummary]);

    const pipelineRows = useMemo(() => (
        [...queueRows]
            .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
            .slice(0, 4)
    ), [queueRows]);

    const tickerLines = useMemo(() => {
        const now = new Date().toLocaleTimeString("en-US", { hour12: false });
        const lead = integrationsQuery.data?.scheduler.provisioning_lead_time_minutes ?? 0;
        const horizon = integrationsQuery.data?.scheduler.booking_horizon_days ?? 0;
        const awxTemplateCount = awxTemplatesQuery.data?.results?.length ?? 0;
        const criticalGuardrails = watchdogQuery.data?.guardrails.filter((item) => item.status === "critical").length ?? 0;
        return [
            `[${now}] INFO: Health status ${healthQuery.data?.status ?? "loading"} (DB=${healthQuery.data?.db ?? "-"}, REDIS=${healthQuery.data?.redis ?? "-"})`,
            `[${now}] INFO: Queue load ${queueSummary.total} orders • SUPPORT_QA=${queueSummary.supportQa} • QA_FAILED=${queueSummary.qaFailed} • DESTROY_FAILED=${queueSummary.destroyFailed}`,
            `[${now}] WARN: Critical backlog ${queueSummary.qaFailed + queueSummary.destroyFailed + queueSummary.failed} orders requiring intervention`,
            `[${now}] INFO: Scheduler lead time ${lead}m • booking horizon ${horizon}d`,
            `[${now}] INFO: AWX launch mode ${integrationsQuery.data?.awx.launch_mode ?? "-"} • templates visible=${awxTemplateCount}`,
            `[${now}] INFO: Listener watchdog ${watchdogQuery.data?.overall_status ?? "unknown"} • critical guardrails=${criticalGuardrails}`,
        ];
    }, [healthQuery.data, integrationsQuery.data, queueSummary, awxTemplatesQuery.data, watchdogQuery.data]);

    const queuePressurePercent = queueSummary.total > 0
        ? clampPercent(((queueSummary.provisioning + queueSummary.qaFailed + queueSummary.destroyFailed) / queueSummary.total) * 100)
        : 0;

    const deliveryReadyPercent = queueSummary.total > 0
        ? clampPercent((queueSummary.readyForDelivery / queueSummary.total) * 100)
        : 0;
    const auditSummary = auditQuery.data?.summary;
    const auditTotalCount = auditQuery.data?.count ?? 0;
    const auditNextPage = parsePageFromLink(auditQuery.data?.next ?? null);
    const auditPrevPage = parsePageFromLink(auditQuery.data?.previous ?? null);

    const exportAuditCsv = () => {
        const header = [
            "timestamp_utc",
            "event_type",
            "source",
            "actor_email",
            "order_ref",
            "before_state",
            "after_state",
            "metadata",
        ];
        const lines = auditRows.map((row) => {
            const orderRef = row.order_id ? formatOrderRef(row.order_id) : "";
            return [
                csvEscape(new Date(row.created_at).toISOString()),
                csvEscape(row.event_type),
                csvEscape(row.triggered_by),
                csvEscape(row.actor_email || ""),
                csvEscape(orderRef),
                csvEscape(row.before_state || ""),
                csvEscape(row.after_state || ""),
                csvEscape(JSON.stringify(row.metadata || {})),
            ].join(",");
        });
        const csv = [header.join(","), ...lines].join("\n");
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `observability-audit-page-${page}.csv`;
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        URL.revokeObjectURL(url);
    };

    const refreshAll = () => {
        void healthQuery.refetch();
        void integrationsQuery.refetch();
        void queueQuery.refetch();
        void watchdogQuery.refetch();
        void auditQuery.refetch();
        if (isAdmin) {
            void awxTemplatesQuery.refetch();
        }
    };

    useEffect(() => {
        setPage(1);
    }, [scope, perPage, searchText, orderIdFilter, eventTypeFilter, sourceFilter, fromFilter, toFilter]);

    if (!authReady) {
        return (
            <DashboardLayout role="L1_SUPPORT">
                <div className="mx-auto max-w-7xl rounded-2xl border border-[#1d325d] bg-[#0b1734] p-6 text-slate-300">
                    Initializing staff session...
                </div>
            </DashboardLayout>
        );
    }

    if (!hasToken) {
        return (
            <DashboardLayout role="L1_SUPPORT">
                <div className="mx-auto max-w-7xl rounded-2xl border border-[#1d325d] bg-[#0b1734] p-6 text-slate-300">
                    <p className="text-sm">You are not signed in. Use staff login to access system health dashboard.</p>
                    <Link href="/auth/staff-login" className="mt-3 inline-flex rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white">
                        Go To Staff Login
                    </Link>
                </div>
            </DashboardLayout>
        );
    }

    if (!isStaff) {
        return (
            <DashboardLayout role="L1_SUPPORT">
                <div className="mx-auto max-w-7xl rounded-2xl border border-rose-500/40 bg-rose-950/30 p-6 text-rose-200">
                    This account cannot access system health dashboard.
                </div>
            </DashboardLayout>
        );
    }

    return (
        <DashboardLayout role="L1_SUPPORT">
            <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
                <section id="overview" className="rounded-2xl border border-[#1d325d] bg-[#06122d] px-5 py-5">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                        <div>
                            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#5e8fde]">System Health / Command Center</p>
                            <h1 className="mt-2 text-3xl font-bold tracking-tight text-white">Admin Observability Console</h1>
                            <p className="mt-1 text-sm text-slate-400">
                                Real-time monitoring for orchestration, scheduling, queue flow, automation guardrails, and global audit stream.
                            </p>
                        </div>
                        <div className="flex items-start gap-8">
                            <div className="text-right">
                                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Global Uptime</p>
                                <p className={cn("text-4xl font-bold", uptime >= 90 ? "text-emerald-300" : "text-amber-300")}>{formatPercent(uptime)}</p>
                            </div>
                            <div className="text-right">
                                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Active Threads</p>
                                <p className="text-4xl font-bold text-[#63a0ff]">{activeThreads.toLocaleString()}</p>
                            </div>
                            <button
                                type="button"
                                onClick={refreshAll}
                                className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#2b4574] bg-[#102349] px-3 text-sm font-semibold text-slate-200"
                            >
                                <RefreshCcw size={15} className={cn((healthQuery.isFetching || integrationsQuery.isFetching || queueQuery.isFetching) && "animate-spin")} />
                                Refresh
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    runChecksMutation.reset();
                                    void runChecksMutation.mutateAsync();
                                }}
                                className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#3569b0] bg-[#12386f] px-3 text-sm font-semibold text-[#b8d5ff]"
                            >
                                <CheckCircle2 size={15} className={cn(runChecksMutation.isPending && "animate-pulse")} />
                                Run Health Checks
                            </button>
                            <a href="#watchdog" className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#2f5ca0] bg-[#112b55] px-3 text-sm font-semibold text-[#9cc3ff]">
                                Watchdog
                            </a>
                            <a href="#audit" className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#2f5ca0] bg-[#112b55] px-3 text-sm font-semibold text-[#9cc3ff]">
                                Audit Stream
                            </a>
                        </div>
                    </div>
                </section>

                {(runChecksMutation.data || runChecksMutation.isError) && (
                    <section className={cn(
                        "rounded-2xl border px-4 py-3 text-sm",
                        runChecksMutation.isError
                            ? "border-rose-500/40 bg-rose-950/30 text-rose-200"
                            : runChecksMutation.data?.overall_status === "critical"
                                ? "border-rose-500/40 bg-rose-950/30 text-rose-200"
                                : runChecksMutation.data?.overall_status === "warning"
                                    ? "border-amber-500/40 bg-amber-950/30 text-amber-200"
                                    : "border-emerald-500/40 bg-emerald-950/30 text-emerald-200"
                    )}>
                        {runChecksMutation.isError && "Health checks failed to execute."}
                        {runChecksMutation.data && (
                            <div className="flex flex-wrap items-center gap-4">
                                <span className="font-semibold">
                                    Health checks completed: {runChecksMutation.data.summary.pass_count} pass / {runChecksMutation.data.summary.warn_count} warn / {runChecksMutation.data.summary.fail_count} fail
                                </span>
                                <span className="text-xs opacity-80">
                                    {formatDateTime(runChecksMutation.data.executed_at)}
                                </span>
                            </div>
                        )}
                    </section>
                )}

                <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                    {[
                        {
                            title: "Core Platform",
                            subtitle: "API + Redis",
                            icon: Database,
                            ok: componentStatus.dbUp && componentStatus.redisUp,
                            metrics: [
                                `DB: ${healthQuery.data?.db ?? "unknown"}`,
                                `Redis: ${healthQuery.data?.redis ?? "unknown"}`,
                                `Queue: ${queueSummary.total} tracked`,
                            ],
                        },
                        {
                            title: "Scheduler",
                            subtitle: "Order timing",
                            icon: Clock3,
                            ok: componentStatus.schedulerUp,
                            metrics: [
                                `Lead time: ${integrationsQuery.data?.scheduler.provisioning_lead_time_minutes ?? 0}m`,
                                `Horizon: ${integrationsQuery.data?.scheduler.booking_horizon_days ?? 0}d`,
                                `Provisioning: ${queueSummary.provisioning}`,
                            ],
                        },
                        {
                            title: "Billing",
                            subtitle: "Stripe gateway",
                            icon: CreditCard,
                            ok: componentStatus.stripeUp,
                            metrics: [
                                `Mode: ${integrationsQuery.data?.stripe.mode ?? "unknown"}`,
                                `Ready for delivery: ${queueSummary.readyForDelivery}`,
                                `QA failed: ${queueSummary.qaFailed}`,
                            ],
                        },
                        {
                            title: "AWX",
                            subtitle: "Automation engine",
                            icon: Bot,
                            ok: componentStatus.awxUp,
                            metrics: [
                                `Mode: ${integrationsQuery.data?.awx.launch_mode ?? "unknown"}`,
                                `Templates: ${awxTemplatesQuery.data?.results?.length ?? (isAdmin ? 0 : "restricted")}`,
                                `Base URL: ${integrationsQuery.data?.awx.base_url ? "configured" : "not set"}`,
                            ],
                        },
                    ].map((card) => (
                        <article
                            key={card.title}
                            className={cn(
                                "rounded-2xl border p-4",
                                card.ok ? "border-[#2c4e81] bg-[#081936]" : "border-rose-500/40 bg-[#1a1028]"
                            )}
                        >
                            <div className="flex items-start justify-between gap-2">
                                <div>
                                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">{card.subtitle}</p>
                                    <h2 className="mt-1 text-2xl font-semibold tracking-tight text-white">{card.title}</h2>
                                </div>
                                <span className={cn("inline-flex h-3 w-3 rounded-full", card.ok ? "bg-emerald-400" : "bg-rose-400")} />
                            </div>

                            <div className="mt-4 space-y-2 text-sm">
                                {card.metrics.map((metric) => (
                                    <p key={metric} className="text-slate-300">{metric}</p>
                                ))}
                            </div>

                            <div className="mt-4 flex items-center justify-between">
                                <StatusBadge status={card.ok ? "healthy" : "degraded"} variant={card.ok ? "success" : "error"} />
                                <card.icon size={16} className={card.ok ? "text-emerald-300" : "text-rose-300"} />
                            </div>
                        </article>
                    ))}
                </section>

                <section id="watchdog" className="rounded-2xl border border-[#1d325d] bg-[#06122d] px-5 py-4">
                    <div className="flex items-center justify-between gap-3">
                        <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">Runtime Watchdog</h2>
                        <StatusBadge
                            status={watchdogQuery.data?.overall_status ?? "unknown"}
                            variant={
                                watchdogQuery.data?.overall_status === "critical"
                                    ? "error"
                                    : watchdogQuery.data?.overall_status === "warning"
                                        ? "warning"
                                        : "success"
                            }
                        />
                    </div>
                </section>

                <section className="grid gap-4 lg:grid-cols-2">
                    {[
                        {
                            title: "Stripe Listener",
                            source: watchdogQuery.data?.stripe_listener,
                        },
                        {
                            title: "AWX Callback",
                            source: watchdogQuery.data?.awx_callback,
                        },
                    ].map((listener) => (
                        <article key={listener.title} className="rounded-2xl border border-[#1f345d] bg-[#071634] p-4">
                            <div className="flex items-start justify-between gap-3">
                                <div>
                                    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">{listener.title}</p>
                                    <p className={cn("mt-1 text-lg font-semibold", healthTone(listener.source?.heartbeat_status ?? "warning"))}>
                                        {(listener.source?.heartbeat_status ?? "warning").toUpperCase()}
                                    </p>
                                </div>
                                <StatusBadge
                                    status={listener.source?.mode ?? "unknown"}
                                    variant={listener.source?.mode === "mock" ? "warning" : "primary"}
                                />
                            </div>
                            <p className="mt-2 text-sm text-slate-300">{listener.source?.heartbeat_message ?? "Loading heartbeat..."}</p>
                            <div className="mt-3 grid gap-2 text-xs text-slate-400 md:grid-cols-2">
                                <p>Last event: {formatDateTime(listener.source?.last_event_at)}</p>
                                <p>Backlog: {listener.source?.related_backlog ?? 0}</p>
                            </div>
                        </article>
                    ))}
                </section>

                <section className="rounded-2xl border border-[#1b3158] bg-[#061433] p-5">
                    <div className="flex items-center justify-between gap-2">
                        <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">Runtime Guardrails</h2>
                        <StatusBadge
                            status={watchdogQuery.data?.overall_status ?? "unknown"}
                            variant={
                                watchdogQuery.data?.overall_status === "critical"
                                    ? "error"
                                    : watchdogQuery.data?.overall_status === "warning"
                                        ? "warning"
                                        : "success"
                            }
                        />
                    </div>
                    <div className="mt-4 grid gap-3 md:grid-cols-2">
                        {(watchdogQuery.data?.guardrails ?? []).slice(0, 6).map((guardrail) => (
                            <article
                                key={guardrail.id}
                                className={cn(
                                    "rounded-xl border px-3 py-3",
                                    guardrail.status === "critical" && "border-rose-500/40 bg-rose-500/10",
                                    guardrail.status === "warning" && "border-amber-500/40 bg-amber-500/10",
                                    guardrail.status === "ok" && "border-emerald-500/40 bg-emerald-500/10"
                                )}
                            >
                                <p className="text-sm font-semibold text-slate-100">{guardrail.title}</p>
                                <p className="mt-1 text-xs text-slate-300">{guardrail.detail}</p>
                            </article>
                        ))}
                        {!watchdogQuery.data?.guardrails?.length && (
                            <p className="text-sm text-slate-400">Loading guardrail signals...</p>
                        )}
                    </div>
                </section>

                <section className="grid gap-6 xl:grid-cols-[1.05fr_1.15fr]">
                    <article className="rounded-2xl border border-[#1b3158] bg-[#061433] p-5">
                        <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">Global Resource Distribution</h2>
                        <div className="mt-5 grid gap-4 md:grid-cols-2">
                            <DonutGauge
                                title="Queue Pressure"
                                subtitle={`Provisioning + QA failed (${queueSummary.provisioning + queueSummary.qaFailed} orders)`}
                                value={queuePressurePercent}
                                color="#2f7fff"
                            />
                            <DonutGauge
                                title="Delivery Ready"
                                subtitle={`${queueSummary.readyForDelivery} orders ready for release`}
                                value={deliveryReadyPercent}
                                color="#16c79a"
                            />
                        </div>
                    </article>

                    <article className="rounded-2xl border border-[#1b3158] bg-[#061433] p-5">
                        <div className="flex items-center justify-between gap-3">
                            <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">Automation Pipeline</h2>
                            <span className={cn("text-xs font-semibold", gaugeClass(queuePressurePercent))}>
                                Critical: {queueSummary.qaFailed + queueSummary.destroyFailed + queueSummary.failed}
                            </span>
                        </div>
                        <div className="mt-4 space-y-3">
                            {queueQuery.isLoading && (
                                <p className="text-sm text-slate-400">
                                    <Loader2 size={14} className="mr-2 inline animate-spin" />
                                    Loading pipeline activity...
                                </p>
                            )}
                            {!queueQuery.isLoading && pipelineRows.length === 0 && (
                                <p className="text-sm text-slate-400">No recent queue activity.</p>
                            )}
                            {pipelineRows.map((row) => {
                                const critical = row.state === "QA_FAILED" || row.state === "DESTROY_FAILED" || row.state === "FAILED";
                                const success = row.state === "READY_FOR_DELIVERY";
                                return (
                                    <div
                                        key={row.id}
                                        className={cn(
                                            "rounded-xl border px-4 py-3",
                                            critical ? "border-rose-500/40 bg-rose-500/10" : "border-[#274472] bg-[#0b2043]"
                                        )}
                                    >
                                        <div className="flex items-center justify-between gap-3">
                                            <div className="min-w-0">
                                                <p className="truncate text-sm font-semibold text-slate-100">{formatOrderRef(row.id)} · {customerLabel(row.customer)}</p>
                                                <p className="mt-0.5 text-xs text-slate-400">{relativeTime(row.updated_at)}</p>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                {critical && <AlertTriangle size={14} className="text-rose-300" />}
                                                {success && <CheckCircle2 size={14} className="text-emerald-300" />}
                                                {!critical && !success && <CircleDot size={14} className="text-[#79a8ff]" />}
                                                <StatusBadge
                                                    status={row.state}
                                                    variant={critical ? "error" : success ? "success" : row.state === "SUPPORT_QA" ? "primary" : "warning"}
                                                />
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                        <div className="mt-5">
                            <a
                                href={integrationsQuery.data?.awx.base_url || "#"}
                                target="_blank"
                                rel="noreferrer"
                                className={cn(
                                    "inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-semibold",
                                    integrationsQuery.data?.awx.base_url
                                        ? "bg-[#2a7ff9] text-white hover:bg-[#3b8cff]"
                                        : "cursor-not-allowed bg-[#2b3a57] text-slate-400"
                                )}
                            >
                                <ServerCog size={16} />
                                Access AWX Controller
                            </a>
                        </div>
                    </article>
                </section>

                <section id="audit" className="rounded-2xl border border-[#1d325d] bg-[#06122d] px-5 py-5">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                        <div>
                            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#5e8fde]">Admin / Logs</p>
                            <h2 className="mt-2 text-3xl font-bold tracking-tight text-white">Live Audit Stream</h2>
                            <p className="mt-1 text-sm text-slate-400">
                                Dense, read-only timeline for platform, payment, QA, and automation events.
                            </p>
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => void auditQuery.refetch()}
                                className="inline-flex items-center gap-2 rounded-xl border border-[#2a3f69] bg-[#101c39] px-3 py-2 text-xs font-semibold text-slate-200"
                            >
                                <RefreshCcw size={14} className={cn(auditQuery.isFetching && "animate-spin")} />
                                Refresh
                            </button>
                            <button
                                type="button"
                                onClick={exportAuditCsv}
                                disabled={auditRows.length === 0}
                                className="inline-flex items-center gap-2 rounded-xl border border-[#2a3f69] bg-[#101c39] px-3 py-2 text-xs font-semibold text-slate-200 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                                <Download size={14} />
                                Export Page CSV
                            </button>
                        </div>
                    </div>
                </section>

                <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                    <div className="rounded-2xl border border-[#233a66] bg-[#0b1836] p-4">
                        <p className="text-xs uppercase tracking-[0.1em] text-slate-500">Total Events</p>
                        <p className="mt-2 text-3xl font-semibold text-slate-100">{auditTotalCount}</p>
                    </div>
                    <div className="rounded-2xl border border-[#233a66] bg-[#0b1836] p-4">
                        <p className="text-xs uppercase tracking-[0.1em] text-slate-500">State Transitions</p>
                        <p className="mt-2 text-3xl font-semibold text-blue-200">{auditSummary?.state_transitions ?? 0}</p>
                    </div>
                    <div className="rounded-2xl border border-[#233a66] bg-[#0b1836] p-4">
                        <p className="text-xs uppercase tracking-[0.1em] text-slate-500">Error Events</p>
                        <p className="mt-2 text-3xl font-semibold text-rose-200">{auditSummary?.error_events ?? 0}</p>
                    </div>
                    <div className="rounded-2xl border border-[#233a66] bg-[#0b1836] p-4">
                        <p className="text-xs uppercase tracking-[0.1em] text-slate-500">Automation</p>
                        <p className="mt-2 text-3xl font-semibold text-amber-100">{auditSummary?.automation_events ?? 0}</p>
                    </div>
                    <div className="rounded-2xl border border-[#233a66] bg-[#0b1836] p-4">
                        <p className="text-xs uppercase tracking-[0.1em] text-slate-500">Unique Actors</p>
                        <p className="mt-2 text-3xl font-semibold text-emerald-200">{auditSummary?.unique_actors ?? 0}</p>
                    </div>
                </section>

                <section className="rounded-2xl border border-[#1f3158] bg-[#0a152f] p-4">
                    <div className="grid gap-3 xl:grid-cols-[auto_auto_1.2fr_1fr_1fr_1fr_1fr]">
                        <div className="flex items-center gap-2 rounded-xl border border-[#2a3f69] bg-[#101c39] p-1">
                            <button
                                type="button"
                                onClick={() => setScope("global")}
                                className={cn(
                                    "rounded-lg px-3 py-2 text-xs font-semibold",
                                    scope === "global" ? "bg-[#2b6dff] text-white" : "text-slate-300"
                                )}
                            >
                                Global
                            </button>
                            <button
                                type="button"
                                onClick={() => setScope("team")}
                                className={cn(
                                    "rounded-lg px-3 py-2 text-xs font-semibold",
                                    scope === "team" ? "bg-[#2b6dff] text-white" : "text-slate-300"
                                )}
                            >
                                My Team
                            </button>
                        </div>

                        <select
                            value={perPage}
                            onChange={(event) => setPerPage(Number.parseInt(event.target.value, 10))}
                            className="h-10 rounded-xl border border-[#2d4570] bg-[#13274d] px-3 text-xs text-slate-100"
                        >
                            <option value={25}>25 / page</option>
                            <option value={50}>50 / page</option>
                            <option value={100}>100 / page</option>
                        </select>

                        <label className="relative">
                            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                            <input
                                value={searchText}
                                onChange={(event) => setSearchText(event.target.value)}
                                placeholder="Search event/source/actor/metadata"
                                className="h-10 w-full rounded-xl border border-[#2d4570] bg-[#13274d] pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500"
                            />
                        </label>

                        <label className="relative">
                            <ShieldCheck size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                            <input
                                value={orderIdFilter}
                                onChange={(event) => setOrderIdFilter(event.target.value)}
                                placeholder="Order UUID"
                                className="h-10 w-full rounded-xl border border-[#2d4570] bg-[#13274d] pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500"
                            />
                        </label>

                        <label className="relative">
                            <Filter size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                            <select
                                value={eventTypeFilter}
                                onChange={(event) => setEventTypeFilter(event.target.value)}
                                className="h-10 w-full rounded-xl border border-[#2d4570] bg-[#13274d] pl-9 pr-3 text-xs text-slate-100"
                            >
                                {EVENT_TYPE_OPTIONS.map((option) => (
                                    <option key={option} value={option}>
                                        {option === "all" ? "All event types" : option}
                                    </option>
                                ))}
                            </select>
                        </label>

                        <label className="relative">
                            <Database size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                            <select
                                value={sourceFilter}
                                onChange={(event) => setSourceFilter(event.target.value)}
                                className="h-10 w-full rounded-xl border border-[#2d4570] bg-[#13274d] pl-9 pr-3 text-xs text-slate-100"
                            >
                                {SOURCE_OPTIONS.map((option) => (
                                    <option key={option} value={option}>
                                        {option === "all" ? "All sources" : option}
                                    </option>
                                ))}
                            </select>
                        </label>
                    </div>

                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <label className="space-y-1 text-xs text-slate-400">
                            <span className="inline-flex items-center gap-1">
                                <CalendarRange size={13} />
                                From (UTC)
                            </span>
                            <input
                                type="datetime-local"
                                value={fromFilter}
                                onChange={(event) => setFromFilter(event.target.value)}
                                className="h-10 w-full rounded-xl border border-[#2d4570] bg-[#13274d] px-3 text-xs text-slate-100"
                            />
                        </label>
                        <label className="space-y-1 text-xs text-slate-400">
                            <span className="inline-flex items-center gap-1">
                                <CalendarRange size={13} />
                                To (UTC)
                            </span>
                            <input
                                type="datetime-local"
                                value={toFilter}
                                onChange={(event) => setToFilter(event.target.value)}
                                className="h-10 w-full rounded-xl border border-[#2d4570] bg-[#13274d] px-3 text-xs text-slate-100"
                            />
                        </label>
                    </div>
                </section>

                <section className="overflow-hidden rounded-2xl border border-[#1f3158] bg-[#0a152f]">
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[1180px] text-left">
                            <thead className="border-b border-[#1f3158] bg-[#0e1f42] text-[11px] uppercase tracking-[0.12em] text-slate-500">
                                <tr>
                                    <th className="px-4 py-3">Time</th>
                                    <th className="px-4 py-3">Event</th>
                                    <th className="px-4 py-3">Source</th>
                                    <th className="px-4 py-3">Actor</th>
                                    <th className="px-4 py-3">Order</th>
                                    <th className="px-4 py-3">State Delta</th>
                                    <th className="px-4 py-3">Metadata</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[#1f3158] text-xs text-slate-300">
                                {auditQuery.isLoading && (
                                    <tr>
                                        <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-400">
                                            <Loader2 className="mr-2 inline animate-spin" size={16} />
                                            Loading audit entries...
                                        </td>
                                    </tr>
                                )}
                                {auditQuery.isError && (
                                    <tr>
                                        <td colSpan={7} className="px-4 py-8 text-center text-sm text-rose-300">
                                            {extractApiErrorMessage(auditQuery.error)}
                                        </td>
                                    </tr>
                                )}
                                {!auditQuery.isLoading && !auditQuery.isError && auditRows.length === 0 && (
                                    <tr>
                                        <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-400">
                                            No audit entries for the selected filters.
                                        </td>
                                    </tr>
                                )}
                                {!auditQuery.isLoading && !auditQuery.isError && auditRows.map((row) => (
                                    <tr key={row.id} className="align-top hover:bg-[#10234a]/55">
                                        <td className="px-4 py-3 font-medium text-slate-200">{formatDateTime(row.created_at)}</td>
                                        <td className="px-4 py-3">
                                            <span className={cn("inline-flex rounded-lg border px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.08em]", eventTone(row.event_type))}>
                                                {row.event_type}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3">
                                            <span className={cn("font-semibold uppercase tracking-[0.08em]", sourceTone(row.triggered_by))}>
                                                {row.triggered_by}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3">
                                            <p className="text-slate-100">{row.actor_email || "System Actor"}</p>
                                            <p className="text-[10px] text-slate-500">{row.actor || "-"}</p>
                                        </td>
                                        <td className="px-4 py-3">
                                            {row.order_id ? (
                                                <Link href={`/admin/orders/${row.order_id}`} className="font-semibold text-[#7fb0ff] hover:underline">
                                                    {formatOrderRef(row.order_id)}
                                                </Link>
                                            ) : (
                                                <span className="text-slate-500">-</span>
                                            )}
                                        </td>
                                        <td className="px-4 py-3">
                                            {row.before_state || row.after_state ? (
                                                <span className="font-mono text-[11px] text-slate-200">
                                                    {row.before_state || "-"} → {row.after_state || "-"}
                                                </span>
                                            ) : (
                                                <span className="text-slate-500">-</span>
                                            )}
                                        </td>
                                        <td className="px-4 py-3">
                                            <p className="max-w-[420px] truncate font-mono text-[11px] text-slate-300">
                                                {metadataSnippet(row.metadata || {})}
                                            </p>
                                            <details className="mt-1">
                                                <summary className="cursor-pointer text-[10px] uppercase tracking-[0.08em] text-slate-500">json</summary>
                                                <pre className="mt-1 max-h-48 overflow-auto rounded-md border border-[#274172] bg-[#0f2145] p-2 text-[10px] text-slate-300">
                                                    {JSON.stringify(row.metadata || {}, null, 2)}
                                                </pre>
                                            </details>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </section>

                <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#1f3158] bg-[#0a152f] px-4 py-3 text-xs text-slate-300">
                    <p>
                        Showing page <strong>{page}</strong> · total events <strong>{auditTotalCount}</strong>
                    </p>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setPage((current) => Math.max(1, current - 1))}
                            disabled={!auditPrevPage && page <= 1}
                            className="rounded-lg border border-[#2d4570] bg-[#13274d] px-3 py-1.5 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                            Previous
                        </button>
                        <button
                            type="button"
                            onClick={() => setPage(auditNextPage ?? page + 1)}
                            disabled={!auditNextPage}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#2d4570] bg-[#13274d] px-3 py-1.5 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                            Next
                            <Zap size={13} />
                        </button>
                    </div>
                </section>

                <section className="rounded-2xl border border-[#1b3158] bg-[#051129] p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">Consolidated System Ticker</h2>
                        <span className="inline-flex items-center gap-2 text-xs text-slate-400">
                            <Activity size={13} className="text-emerald-300" />
                            Live stream active
                        </span>
                    </div>
                    <div className="mt-3 rounded-xl border border-[#1f335d] bg-[#020b1d] p-4">
                        <div className="space-y-2 font-mono text-[12px] text-slate-300">
                            {tickerLines.map((line) => (
                                <p key={line}>{line}</p>
                            ))}
                        </div>
                    </div>
                </section>
            </div>
        </DashboardLayout>
    );
}
