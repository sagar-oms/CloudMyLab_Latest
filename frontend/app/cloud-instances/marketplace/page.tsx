"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CircleAlert, LoaderCircle, Search, Sparkles, Zap } from "lucide-react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import {
    CloudBillingInterval,
    CloudInstancePlan,
    CloudProductFlavor,
    createCloudCheckoutSession,
    fetchCloudFamilies,
    fetchCloudFlavors,
    fetchCloudPlans,
    formatCloudPrice,
    intervalSuffix,
} from "@/lib/cloudInstances";
import { extractApiErrorMessage, SchedulerConfigResponse } from "@/lib/marketplace";
import api from "@/lib/api";
import { cn } from "@/lib/utils";

const BILLING_TABS: Array<{ value: CloudBillingInterval; label: string }> = [
    { value: "weekly", label: "Weekly" },
    { value: "monthly", label: "Monthly" },
    { value: "yearly", label: "Yearly" },
];

const SIZE_TONE: Record<string, string> = {
    small: "border-[#2c61b6] bg-[#0f2a59] text-[#8db6ff]",
    medium: "border-[#6a3fb2] bg-[#2a1747] text-[#c7a8ff]",
    large: "border-[#8a661f] bg-[#33230d] text-[#f9d182]",
};

const FAMILY_TABS = [
    { code: "eve_ng_community", label: "EVE-NG Community" },
    { code: "eve_ng_professional", label: "EVE-NG Professional" },
    { code: "gns3", label: "GNS3" },
    { code: "cisco_cml", label: "Cisco CML" },
] as const;

const DEFAULT_FLAVORS: CloudProductFlavor[] = [
    { id: "default-small", code: "small", display_name: "Small", description: "", sort_order: 10, vcpu: 8, memory_gb: 16, storage_gb: 80, is_active: true },
    { id: "default-medium", code: "medium", display_name: "Medium", description: "", sort_order: 20, vcpu: 16, memory_gb: 32, storage_gb: 160, is_active: true },
    { id: "default-large", code: "large", display_name: "Large", description: "", sort_order: 30, vcpu: 20, memory_gb: 64, storage_gb: 200, is_active: true },
];

const SIZE_SPECS: Record<string, { vcpu: number; memory_gb: number; storage_gb: number }> = {
    small: { vcpu: 8, memory_gb: 16, storage_gb: 80 },
    medium: { vcpu: 16, memory_gb: 32, storage_gb: 160 },
    large: { vcpu: 20, memory_gb: 64, storage_gb: 200 },
};

function flavorLabel(size: string, mapped: string | undefined): string {
    if (mapped && mapped.trim()) {
        return mapped;
    }
    return size.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function flavorTone(size: string): string {
    return SIZE_TONE[size] ?? "border-[#2a446f] bg-[#112345] text-[#a3c4f8]";
}

function familyLabel(code: string): string {
    return FAMILY_TABS.find((entry) => entry.code === code)?.label ?? code;
}

function metricUnit(count: number, singular: string, plural: string): string {
    return `${count} ${count === 1 ? singular : plural}`;
}

function statusBanner(checkoutStatus: string | null): { tone: "success" | "warn"; text: string } | null {
    if (checkoutStatus === "success") {
        return {
            tone: "success",
            text: "Checkout completed on Stripe. Provisioning starts after payment confirmation.",
        };
    }

    if (checkoutStatus === "cancelled") {
        return {
            tone: "warn",
            text: "Checkout cancelled. Your plan selection is preserved.",
        };
    }

    return null;
}

export default function CloudInstancesMarketplacePage() {
    const [hasToken, setHasToken] = useState(false);
    const [checkoutParam, setCheckoutParam] = useState<string | null>(null);
    const [selectedFamily, setSelectedFamily] = useState<string>("eve_ng_professional");
    const [selectedInterval, setSelectedInterval] = useState<CloudBillingInterval>("monthly");
    const [searchValue, setSearchValue] = useState("");

    useEffect(() => {
        setHasToken(Boolean(localStorage.getItem("access_token")));
        const params = new URLSearchParams(window.location.search);
        setCheckoutParam(params.get("checkout"));
    }, []);

    const schedulerQuery = useQuery({
        queryKey: ["integrations", "status"],
        queryFn: async () => {
            const response = await api.get<SchedulerConfigResponse>("/api/v1/integrations/status");
            return response.data;
        },
    });

    const plansQuery = useQuery({
        queryKey: ["cloud", "plans"],
        queryFn: () => fetchCloudPlans({ active: true }),
        enabled: hasToken,
    });
    const familiesQuery = useQuery({
        queryKey: ["cloud", "families", "active"],
        queryFn: fetchCloudFamilies,
        enabled: hasToken,
    });
    const flavorsQuery = useQuery({
        queryKey: ["cloud", "flavors", "active"],
        queryFn: fetchCloudFlavors,
        enabled: hasToken,
    });

    const familyTabs = useMemo<Array<{ code: string; label: string }>>(() => {
        const activeFamilies = familiesQuery.data ?? [];
        if (activeFamilies.length === 0) {
            return FAMILY_TABS.map((entry) => ({ code: entry.code, label: entry.label }));
        }

        const byCode = new Map(activeFamilies.map((family) => [family.code, family]));
        const ordered = FAMILY_TABS
            .filter((entry) => byCode.has(entry.code))
            .map((entry) => {
                const fromApi = byCode.get(entry.code);
                return {
                    code: entry.code,
                    label: fromApi?.display_name || entry.label,
                };
            });

        const additional = activeFamilies
            .filter((family) => !FAMILY_TABS.some((entry) => entry.code === family.code))
            .map((family) => ({ code: family.code, label: family.display_name || family.code }));

        return [...ordered, ...additional];
    }, [familiesQuery.data]);

    useEffect(() => {
        if (familyTabs.length === 0) {
            return;
        }

        if (!familyTabs.some((family) => family.code === selectedFamily)) {
            setSelectedFamily(familyTabs[0].code);
        }
    }, [familyTabs, selectedFamily]);

    const visibleRows = useMemo(() => {
        const normalizedQuery = searchValue.trim().toLowerCase();
        const filteredPlans = (plansQuery.data ?? []).filter((plan) => (
            plan.family_code === selectedFamily && plan.billing_interval === selectedInterval
        ));

        const flavors = (flavorsQuery.data && flavorsQuery.data.length > 0
            ? flavorsQuery.data
            : DEFAULT_FLAVORS
        ).slice().sort((left, right) => (
            left.sort_order - right.sort_order || left.display_name.localeCompare(right.display_name)
        ));

        return flavors
            .map((flavor) => {
                const matchedPlan = filteredPlans.find((plan) => plan.size === flavor.code);
                const specs = SIZE_SPECS[flavor.code];
                return {
                    size: flavor.code,
                    size_display_name: flavor.display_name,
                    plan: matchedPlan ?? null,
                    vcpu: matchedPlan?.vcpu ?? flavor.vcpu ?? specs?.vcpu ?? null,
                    memory_gb: matchedPlan?.memory_gb ?? flavor.memory_gb ?? specs?.memory_gb ?? null,
                    storage_gb: matchedPlan?.storage_gb ?? flavor.storage_gb ?? specs?.storage_gb ?? null,
                };
            })
            .filter((plan) => {
                if (!normalizedQuery) {
                    return true;
                }

                const haystack = [
                    familyTabs.find((family) => family.code === selectedFamily)?.label ?? familyLabel(selectedFamily),
                    plan.plan?.display_name ?? "",
                    plan.size_display_name,
                    plan.plan?.description ?? "",
                ].join(" ").toLowerCase();

                return haystack.includes(normalizedQuery);
            });
    }, [familyTabs, flavorsQuery.data, plansQuery.data, searchValue, selectedFamily, selectedInterval]);
    const selectedFamilyLabel = useMemo(() => (
        familyTabs.find((family) => family.code === selectedFamily)?.label ?? familyLabel(selectedFamily)
    ), [familyTabs, selectedFamily]);

    const checkoutMutation = useMutation({
        mutationFn: async (planId: string) => {
            const origin = window.location.origin;
            return createCloudCheckoutSession({
                plan_id: planId,
                success_url: `${origin}/cloud-instances/marketplace?checkout=success`,
                cancel_url: `${origin}/cloud-instances/marketplace?checkout=cancelled`,
            });
        },
        onSuccess: (payload) => {
            window.location.assign(payload.checkout_url);
        },
    });

    const checkoutStatus = statusBanner(checkoutParam);
    const schedulerLead = schedulerQuery.data?.scheduler.provisioning_lead_time_minutes;
    const schedulerWindow = schedulerQuery.data?.scheduler.booking_horizon_days;
    const pendingPlanId = checkoutMutation.isPending ? checkoutMutation.variables : null;

    return (
        <DashboardLayout role="CUSTOMER">
            <div className="mx-auto w-full max-w-[1300px] space-y-6">
                <section className="rounded-3xl border border-[#1c2a49] bg-[#07112a]/95 p-6 shadow-[0_24px_60px_-36px_rgba(36,84,192,0.95)] lg:p-8">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="max-w-3xl space-y-2">
                            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#4f6ea7]">Marketplace</p>
                            <h1 className="text-4xl font-bold tracking-tight text-slate-100">Cloud Instances</h1>
                            <p className="text-xl leading-relaxed text-slate-400">
                                Deploy enterprise-grade virtualization environments instantly on high-performance infrastructure.
                            </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            {schedulerLead !== undefined && (
                                <span className="inline-flex items-center rounded-full border border-[#1b3d73] bg-[#0a1d3f] px-4 py-1.5 text-xs font-semibold text-[#9cc3ff]">
                                    Lead Time {metricUnit(schedulerLead, "minute", "minutes")}
                                </span>
                            )}
                            {schedulerWindow !== undefined && (
                                <span className="inline-flex items-center rounded-full border border-[#2f4475] bg-[#101f3f] px-4 py-1.5 text-xs font-semibold text-slate-300">
                                    Booking Window {metricUnit(schedulerWindow, "day", "days")}
                                </span>
                            )}
                            <Link
                                href="/dashboard"
                                className="inline-flex items-center rounded-full border border-[#2f4f86] bg-[#11244a] px-4 py-1.5 text-xs font-semibold text-slate-100 transition hover:border-[#4c79c8]"
                            >
                                Back to Dashboard
                            </Link>
                        </div>
                    </div>
                </section>

                {checkoutStatus && (
                    <div
                        className={cn(
                            "flex items-center gap-3 rounded-2xl border px-4 py-3 text-sm",
                            checkoutStatus.tone === "success"
                                ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
                                : "border-amber-500/35 bg-amber-500/10 text-amber-100"
                        )}
                    >
                        <CircleAlert size={18} className="shrink-0" />
                        <span>{checkoutStatus.text}</span>
                    </div>
                )}

                {!hasToken ? (
                    <div className="rounded-2xl border border-[#1e2f55] bg-[#0b1733] p-6 text-slate-200">
                        <p className="text-lg font-semibold">Sign in to view and purchase cloud plans.</p>
                        <p className="mt-1 text-sm text-slate-400">Cloud Instances endpoints require customer authentication.</p>
                        <Link
                            href="/auth/login"
                            className="mt-4 inline-flex rounded-xl border border-[#2f63be] bg-[#173875] px-4 py-2 text-sm font-semibold text-white transition hover:border-[#4d85e2]"
                        >
                            Go to Login
                        </Link>
                    </div>
                ) : (
                    <>
                        <section className="rounded-3xl border border-[#1a2847] bg-[#08142f]/95 p-5 lg:p-6">
                            <div className="inline-flex max-w-full flex-wrap rounded-2xl border border-[#1e3158] bg-[#0f1c37] p-1">
                                {familyTabs.map((family) => (
                                    <button
                                        key={family.code}
                                        type="button"
                                        onClick={() => setSelectedFamily(family.code)}
                                        className={cn(
                                            "rounded-xl px-4 py-2 text-sm font-semibold transition whitespace-nowrap",
                                            selectedFamily === family.code
                                                ? "bg-[#1a3568] text-white shadow-[0_8px_20px_-12px_rgba(71,130,255,0.95)]"
                                                : "text-slate-400 hover:text-slate-100"
                                        )}
                                    >
                                        {family.label}
                                    </button>
                                ))}
                            </div>

                            <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
                                <div className="inline-flex rounded-2xl border border-[#1e3158] bg-[#0f1c37] p-1">
                                    {BILLING_TABS.map((tab) => {
                                        return (
                                            <button
                                                key={tab.value}
                                                type="button"
                                                onClick={() => setSelectedInterval(tab.value)}
                                                className={cn(
                                                    "rounded-xl px-5 py-2 text-xs font-bold uppercase tracking-[0.08em] transition",
                                                    selectedInterval === tab.value
                                                        ? "bg-[#1a3568] text-white shadow-[0_8px_20px_-12px_rgba(71,130,255,0.95)]"
                                                        : "text-slate-400 hover:text-slate-100"
                                                )}
                                            >
                                                {tab.label}
                                            </button>
                                        );
                                    })}
                                </div>

                                <label className="relative w-full max-w-sm">
                                    <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                                    <input
                                        type="search"
                                        value={searchValue}
                                        onChange={(event) => setSearchValue(event.target.value)}
                                        placeholder="Search resources..."
                                        className="h-11 w-full rounded-2xl border border-[#1f3258] bg-[#101d39] pl-9 pr-4 text-sm text-slate-100 placeholder:text-slate-500 focus:border-[#3360b5] focus:outline-none"
                                    />
                                </label>
                            </div>
                        </section>

                        <section className="overflow-hidden rounded-3xl border border-[#192949] bg-[#07122b]/95">
                            <div className="overflow-x-auto">
                                <table className="w-full min-w-[960px]">
                                    <thead className="border-b border-[#1e2f53] bg-[#0f1d3a] text-xs uppercase tracking-[0.12em] text-slate-400">
                                        <tr>
                                            <th className="px-6 py-4 text-left">Product Family</th>
                                            <th className="px-6 py-4 text-left">Flavor</th>
                                            <th className="px-6 py-4 text-left">vCPU</th>
                                            <th className="px-6 py-4 text-left">RAM</th>
                                            <th className="px-6 py-4 text-left">Storage</th>
                                            <th className="px-6 py-4 text-left">Price (USD)</th>
                                            <th className="px-6 py-4 text-right">Action</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {plansQuery.isLoading && Array.from({ length: 4 }).map((_, index) => (
                                            <tr key={`skeleton-${index}`} className="border-b border-[#152748]">
                                                <td colSpan={7} className="px-6 py-5">
                                                    <div className="h-8 animate-pulse rounded-xl bg-[#0f2245]" />
                                                </td>
                                            </tr>
                                        ))}

                                        {plansQuery.isError && (
                                            <tr>
                                                <td colSpan={7} className="px-6 py-10 text-center text-rose-300">
                                                    {extractApiErrorMessage(plansQuery.error)}
                                                </td>
                                            </tr>
                                        )}

                                        {!plansQuery.isLoading && !plansQuery.isError && visibleRows.length === 0 && (
                                            <tr>
                                                <td colSpan={7} className="px-6 py-12 text-center text-slate-400">
                                                    No plans match this filter. Try a different family or billing interval.
                                                </td>
                                            </tr>
                                        )}

                                        {visibleRows.map((row) => (
                                            <tr
                                                key={`${selectedFamily}-${selectedInterval}-${row.size}`}
                                                className={cn(
                                                    "border-b border-[#152748] text-slate-100 last:border-b-0",
                                                    !row.plan && "opacity-65"
                                                )}
                                            >
                                                <td className="px-6 py-4">
                                                    <div className="flex items-center gap-3">
                                                        <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#22457d] bg-[#102246] text-[#7ea8ff]">
                                                            <Sparkles size={16} />
                                                        </div>
                                                        <div>
                                                            <p className="text-2xl font-semibold leading-tight text-slate-100">
                                                                {selectedFamilyLabel}
                                                            </p>
                                                        </div>
                                                    </div>
                                                </td>
                                                <td className="px-6 py-4">
                                                    <span className={cn(
                                                        "inline-flex rounded-xl border px-3 py-1 text-sm font-semibold uppercase tracking-[0.03em]",
                                                        flavorTone(row.size)
                                                    )}
                                                    >
                                                        {flavorLabel(row.size, row.plan?.size_display_name ?? row.size_display_name)}
                                                    </span>
                                                </td>
                                                <td className="px-6 py-4 text-lg font-medium text-slate-200">{row.vcpu ?? "--"}{row.vcpu ? " vCPUs" : ""}</td>
                                                <td className="px-6 py-4 text-lg font-medium text-slate-200">{row.memory_gb ?? "--"}{row.memory_gb ? " GB" : ""}</td>
                                                <td className="px-6 py-4 text-lg font-medium text-slate-200">{row.storage_gb ?? "--"}{row.storage_gb ? " GB SSD" : ""}</td>
                                                <td className="px-6 py-4">
                                                    <div className="text-3xl font-semibold text-slate-100">
                                                        {row.plan ? formatCloudPrice(row.plan.price_usd, row.plan.currency) : "--"}
                                                        <span className="ml-1 text-sm font-medium text-slate-400">
                                                            {intervalSuffix(selectedInterval)}
                                                        </span>
                                                    </div>
                                                </td>
                                                <td className="px-6 py-4 text-right">
                                                    <button
                                                        type="button"
                                                        disabled={checkoutMutation.isPending || !row.plan}
                                                        onClick={() => {
                                                            if (row.plan) {
                                                                checkoutMutation.mutate(row.plan.id);
                                                            }
                                                        }}
                                                        className={cn(
                                                            "inline-flex min-w-32 items-center justify-center rounded-full border px-5 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60",
                                                            row.plan
                                                                ? "border-[#2448a1] bg-gradient-to-r from-[#183fa4] to-[#1d57d9] text-white hover:from-[#1e4ebf] hover:to-[#2c66e2]"
                                                                : "border-[#2a385c] bg-[#1a233b] text-slate-400"
                                                        )}
                                                    >
                                                        {row.plan && pendingPlanId === row.plan.id ? (
                                                            <span className="inline-flex items-center gap-2">
                                                                <LoaderCircle size={15} className="animate-spin" />
                                                                Processing
                                                            </span>
                                                        ) : row.plan ? "Subscribe" : "Coming Soon"}
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </section>

                        {checkoutMutation.isError && (
                            <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
                                {extractApiErrorMessage(checkoutMutation.error)}
                            </div>
                        )}

                        <section className="grid gap-4 md:grid-cols-3">
                            <article className="rounded-2xl border border-[#1c3158] bg-[#0a1734] p-5">
                                <p className="text-sm text-slate-400">Instance Availability</p>
                                <p className="mt-1 text-4xl font-bold text-slate-100">99.9% Uptime</p>
                            </article>
                            <article className="rounded-2xl border border-[#1c3158] bg-[#0a1734] p-5">
                                <p className="text-sm text-slate-400">Deployment Speed</p>
                                <p className="mt-1 text-4xl font-bold text-slate-100">&lt; 3 Minutes</p>
                            </article>
                            <article className="rounded-2xl border border-[#1c3158] bg-[#0a1734] p-5">
                                <p className="text-sm text-slate-400">Active Nodes</p>
                                <p className="mt-1 flex items-center gap-2 text-4xl font-bold text-slate-100">
                                    <Zap size={22} className="text-[#9dbdff]" /> 4,821 Global
                                </p>
                            </article>
                        </section>
                    </>
                )}
            </div>
        </DashboardLayout>
    );
}
