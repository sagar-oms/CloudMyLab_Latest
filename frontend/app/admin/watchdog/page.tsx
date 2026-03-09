"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, ChevronRight, Loader2, RefreshCcw, ServerCog, ShieldAlert } from "lucide-react";
import api from "@/lib/api";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { AuthUser, isStaffRole } from "@/lib/types";
import { cn } from "@/lib/utils";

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

function ageLabel(seconds: number | null): string {
    if (seconds === null || seconds === undefined) {
        return "unknown";
    }
    if (seconds < 60) {
        return `${seconds}s`;
    }
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) {
        return `${minutes}m`;
    }
    const hours = Math.floor(minutes / 60);
    return `${hours}h`;
}

function healthVariant(value: "ok" | "warning" | "critical"): "success" | "warning" | "error" {
    if (value === "critical") {
        return "error";
    }
    if (value === "warning") {
        return "warning";
    }
    return "success";
}

function checkVariant(value: "pass" | "warn" | "fail"): "success" | "warning" | "error" {
    if (value === "fail") {
        return "error";
    }
    if (value === "warn") {
        return "warning";
    }
    return "success";
}

export default function OpsWatchdogPage() {
    const [authReady, setAuthReady] = useState(false);
    const [hasToken, setHasToken] = useState(false);
    const [sessionUser, setSessionUser] = useState<AuthUser | null>(null);

    useEffect(() => {
        const { token, user } = loadAuthSnapshot();
        setHasToken(Boolean(token));
        setSessionUser(user);
        setAuthReady(true);
    }, []);

    const isStaff = Boolean(sessionUser && isStaffRole(sessionUser.role));

    const watchdogQuery = useQuery({
        queryKey: ["admin", "ops", "watchdog", "page"],
        queryFn: async () => {
            const response = await api.get<OpsWatchdogResponse>("/api/v1/admin/ops/watchdog");
            return response.data;
        },
        enabled: authReady && hasToken && isStaff,
        refetchInterval: 20_000,
    });

    const runChecksMutation = useMutation({
        mutationFn: async () => {
            const response = await api.post<OpsCheckRunResponse>("/api/v1/admin/ops/health-checks/run", {});
            return response.data;
        },
    });

    const listeners = useMemo(() => {
        if (!watchdogQuery.data) {
            return [];
        }
        return [
            {
                id: "stripe",
                title: "Stripe Listener",
                source: watchdogQuery.data.stripe_listener,
            },
            {
                id: "awx",
                title: "AWX Callback",
                source: watchdogQuery.data.awx_callback,
            },
        ];
    }, [watchdogQuery.data]);

    if (!authReady) {
        return (
            <DashboardLayout role="L1_SUPPORT">
                <div className="mx-auto max-w-7xl rounded-2xl border border-[#1d325d] bg-[#0b1734] p-6 text-slate-300">
                    Initializing listener watchdog...
                </div>
            </DashboardLayout>
        );
    }

    if (!hasToken) {
        return (
            <DashboardLayout role="L1_SUPPORT">
                <div className="mx-auto max-w-7xl rounded-2xl border border-[#1d325d] bg-[#0b1734] p-6 text-slate-300">
                    <p className="text-sm">You are not signed in. Use staff login to access listener watchdog.</p>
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
                    This account cannot access listener watchdog.
                </div>
            </DashboardLayout>
        );
    }

    return (
        <DashboardLayout role="L1_SUPPORT">
            <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
                <section className="rounded-2xl border border-[#1f355f] bg-[#081633] px-5 py-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <div className="flex items-center gap-2 text-sm text-slate-400">
                                <Link href="/admin/health" className="hover:text-white">System Health</Link>
                                <ChevronRight size={14} />
                                <span className="text-slate-100">Listener Watchdog</span>
                            </div>
                            <h1 className="mt-2 text-3xl font-bold tracking-tight text-white">Stripe/AWX Runtime Guardrails</h1>
                            <p className="mt-1 text-sm text-slate-400">Heartbeat monitoring, stale-listener detection, and one-click diagnostics.</p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <StatusBadge
                                status={watchdogQuery.data?.overall_status ?? "unknown"}
                                variant={watchdogQuery.data?.overall_status ? healthVariant(watchdogQuery.data.overall_status) : "default"}
                            />
                            <button
                                type="button"
                                onClick={() => {
                                    void watchdogQuery.refetch();
                                }}
                                className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#2b4574] bg-[#102349] px-3 text-sm font-semibold text-slate-200"
                            >
                                <RefreshCcw size={15} className={cn(watchdogQuery.isFetching && "animate-spin")} />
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
                        </div>
                    </div>
                    <p className="mt-3 text-xs text-slate-500">Snapshot: {formatDateTime(watchdogQuery.data?.generated_at)}</p>
                </section>

                <section className="grid gap-4 lg:grid-cols-2">
                    {watchdogQuery.isLoading && (
                        <div className="rounded-2xl border border-[#1f355f] bg-[#081633] p-5 text-sm text-slate-300">
                            <Loader2 size={14} className="mr-2 inline animate-spin" />
                            Loading listener heartbeat...
                        </div>
                    )}
                    {listeners.map((listener) => (
                        <article key={listener.id} className="rounded-2xl border border-[#1f355f] bg-[#081633] p-5">
                            <div className="flex items-center justify-between gap-2">
                                <h2 className="text-lg font-semibold text-white">{listener.title}</h2>
                                <div className="flex items-center gap-2">
                                    <StatusBadge status={listener.source.mode} variant={listener.source.mode === "mock" ? "warning" : "primary"} />
                                    <StatusBadge status={listener.source.heartbeat_status} variant={healthVariant(listener.source.heartbeat_status)} />
                                </div>
                            </div>
                            <p className="mt-2 text-sm text-slate-300">{listener.source.heartbeat_message}</p>
                            <div className="mt-4 grid gap-2 text-sm text-slate-400 md:grid-cols-2">
                                <p>Last event: <span className="text-slate-200">{formatDateTime(listener.source.last_event_at)}</span></p>
                                <p>Event age: <span className="text-slate-200">{ageLabel(listener.source.seconds_since_last_event)}</span></p>
                                <p>Event id: <span className="text-slate-200">{listener.source.last_event_id || "-"}</span></p>
                                <p>Backlog: <span className="text-slate-200">{listener.source.related_backlog}</span></p>
                            </div>
                        </article>
                    ))}
                </section>

                <section className="rounded-2xl border border-[#1f355f] bg-[#081633] p-5">
                    <div className="flex items-center justify-between gap-2">
                        <h2 className="inline-flex items-center gap-2 text-lg font-semibold text-white">
                            <ShieldAlert size={16} className="text-[#7daeff]" />
                            Guardrails
                        </h2>
                        <StatusBadge
                            status={watchdogQuery.data?.overall_status ?? "unknown"}
                            variant={watchdogQuery.data?.overall_status ? healthVariant(watchdogQuery.data.overall_status) : "default"}
                        />
                    </div>
                    <div className="mt-4 space-y-3">
                        {(watchdogQuery.data?.guardrails ?? []).map((guardrail) => (
                            <article
                                key={guardrail.id}
                                className={cn(
                                    "rounded-xl border px-4 py-3",
                                    guardrail.status === "critical" && "border-rose-500/40 bg-rose-500/10",
                                    guardrail.status === "warning" && "border-amber-500/40 bg-amber-500/10",
                                    guardrail.status === "ok" && "border-emerald-500/40 bg-emerald-500/10"
                                )}
                            >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="font-semibold text-slate-100">{guardrail.title}</p>
                                    <StatusBadge status={guardrail.status} variant={healthVariant(guardrail.status)} />
                                </div>
                                <p className="mt-1 text-sm text-slate-300">{guardrail.detail}</p>
                                <p className="mt-2 text-xs text-slate-400">Action: {guardrail.recommended_action}</p>
                            </article>
                        ))}
                    </div>
                </section>

                {(runChecksMutation.data || runChecksMutation.isError) && (
                    <section className={cn(
                        "rounded-2xl border p-5",
                        runChecksMutation.isError
                            ? "border-rose-500/40 bg-rose-950/30"
                            : runChecksMutation.data?.overall_status === "critical"
                                ? "border-rose-500/40 bg-rose-950/30"
                                : runChecksMutation.data?.overall_status === "warning"
                                    ? "border-amber-500/40 bg-amber-950/30"
                                    : "border-emerald-500/40 bg-emerald-950/30"
                    )}>
                        <h2 className="text-lg font-semibold text-white">One-Click Check Results</h2>
                        {runChecksMutation.isError && (
                            <p className="mt-2 text-sm text-rose-200">Health checks failed to execute. Retry after confirming service availability.</p>
                        )}
                        {runChecksMutation.data && (
                            <>
                                <p className="mt-2 text-sm text-slate-200">
                                    {runChecksMutation.data.summary.pass_count} pass / {runChecksMutation.data.summary.warn_count} warn / {runChecksMutation.data.summary.fail_count} fail
                                    <span className="ml-2 text-xs text-slate-400">at {formatDateTime(runChecksMutation.data.executed_at)}</span>
                                </p>
                                <div className="mt-4 space-y-2">
                                    {runChecksMutation.data.checks.map((check) => (
                                        <div key={check.id} className="rounded-lg border border-[#27416d] bg-[#0b2043] px-3 py-2">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <p className="text-sm font-semibold text-slate-100">{check.title}</p>
                                                <StatusBadge status={check.status} variant={checkVariant(check.status)} />
                                            </div>
                                            <p className="mt-1 text-xs text-slate-300">{check.detail}</p>
                                        </div>
                                    ))}
                                </div>
                            </>
                        )}
                    </section>
                )}

                <section className="rounded-2xl border border-[#1f355f] bg-[#081633] p-4 text-xs text-slate-400">
                    <p className="inline-flex items-center gap-2">
                        <ServerCog size={13} className="text-[#76a8ff]" />
                        Watchdog signals are derived from Stripe webhook logs, AWX callback logs, queue state, and runtime settings.
                    </p>
                    <p className="mt-1 inline-flex items-center gap-2">
                        <AlertTriangle size={13} className="text-amber-300" />
                        Critical heartbeat with active backlog should be treated as incident-level.
                    </p>
                </section>
            </div>
        </DashboardLayout>
    );
}
