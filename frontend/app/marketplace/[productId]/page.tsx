"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AxiosError } from "axios";
import {
    ArrowRight,
    CalendarClock,
    Check,
    ChevronRight,
    CircleCheck,
    Clock3,
    Info,
    LoaderCircle,
    ShieldCheck,
    Sparkles,
} from "lucide-react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import api from "@/lib/api";
import {
    CreateOrderResponse,
    extractApiErrorMessage,
    formatSlotDay,
    formatSlotDate,
    formatSlotTime,
    labelForProductType,
    pickImage,
    Product,
    resolveClientTimeZone,
    ScheduleSlotsResponse,
    SchedulerConfigResponse,
    SlotFilter,
    slotDayPart,
    slotMatchesFilter,
    toDateInputValue,
} from "@/lib/marketplace";
import { cn } from "@/lib/utils";

const TECHNICAL_SPECS_BY_TYPE: Record<string, string[]> = {
    data_center: [
        "EVPN/VXLAN data-center fabric baseline",
        "Dedicated control-plane and management nodes",
        "Pre-validated core services (NTP, DNS, DHCP)",
        "Persistent remote console and jump-host access",
    ],
    network_lab: [
        "Multi-vendor routing topology with BGP/OSPF/EIGRP",
        "Dedicated routing and switching control plane",
        "Traffic generation and telemetry visibility",
        "Console + out-of-band recovery access",
    ],
    cloud_lab: [
        "Private cloud network segments and policy controls",
        "Secure jump-host access with scoped credentials",
        "Hybrid routing and cloud service integration",
        "Pre-wired monitoring and operational dashboards",
    ],
};

const LEARNING_OUTCOMES_BY_TYPE: Record<string, string[]> = {
    data_center: [
        "Design resilient spine-leaf topologies",
        "Deploy and troubleshoot enterprise policy constructs",
        "Validate service reachability under failure scenarios",
        "Automate change workflows for repeatable operations",
    ],
    network_lab: [
        "Build advanced routing adjacency strategies",
        "Operate secure interconnect and segmentation models",
        "Troubleshoot control-plane instability quickly",
        "Automate repetitive network verification tasks",
    ],
    cloud_lab: [
        "Deploy secure hybrid connectivity architectures",
        "Implement policy and identity-aware segmentation",
        "Diagnose cloud networking path and DNS issues",
        "Automate baseline provisioning and drift checks",
    ],
};

function normalizeDescription(product: Product): string {
    const raw = (product.about || product.description || "").trim();
    if (raw && !raw.toLowerCase().startsWith("seeded demo product")) {
        return raw;
    }
    return `${product.name} is a guided hands-on environment designed for real-world ${labelForProductType(product.product_type).toLowerCase()} operations and troubleshooting.`;
}

function aboutParagraphs(product: Product): string[] {
    const normalized = normalizeDescription(product);
    return normalized
        .split(/\n\s*\n/g)
        .map((paragraph) => paragraph.trim())
        .filter((paragraph) => paragraph.length > 0);
}

function packagePrice(perDayCost: string, durationDays: number): string {
    const perDay = Number.parseFloat(perDayCost);
    if (Number.isNaN(perDay) || durationDays <= 0) {
        return "$0.00";
    }
    return `$${(perDay * durationDays).toFixed(2)}`;
}

function estimateLevel(maxDurationDays: number): string {
    if (maxDurationDays >= 14) {
        return "Expert";
    }
    if (maxDurationDays >= 7) {
        return "Advanced";
    }
    return "Intermediate";
}

export default function MarketplaceProductDetailsPage() {
    const params = useParams<{ productId: string }>();
    const productId = typeof params?.productId === "string" ? params.productId : "";

    const tomorrow = useMemo(() => {
        const base = new Date();
        base.setUTCDate(base.getUTCDate() + 1);
        return toDateInputValue(base);
    }, []);

    const [startDate, setStartDate] = useState(tomorrow);
    const [selectedSlot, setSelectedSlot] = useState("");
    const [slotFilter, setSlotFilter] = useState<SlotFilter>("all");
    const [clientTimeZone, setClientTimeZone] = useState<string>("UTC");
    const [slotsData, setSlotsData] = useState<ScheduleSlotsResponse | null>(null);
    const [slotError, setSlotError] = useState<string | null>(null);
    const [createOrderError, setCreateOrderError] = useState<string | null>(null);
    const initialSlotsLoadedFor = useRef<string | null>(null);

    const schedulerQuery = useQuery({
        queryKey: ["integrations", "status"],
        queryFn: async () => {
            const response = await api.get<SchedulerConfigResponse>("/api/v1/integrations/status");
            return response.data;
        },
    });

    const productQuery = useQuery({
        queryKey: ["marketplace", "product-detail", productId],
        enabled: productId.length > 0,
        queryFn: async () => {
            const response = await api.get<Product>(`/api/v1/products/${productId}`);
            return response.data;
        },
    });

    useEffect(() => {
        setClientTimeZone(resolveClientTimeZone());
    }, []);

    const product = productQuery.data;
    const isOffline = product?.marketplace_status === "OFFLINE";
    const productErrorStatus = (productQuery.error as AxiosError | null | undefined)?.response?.status;
    const isNotFound = productErrorStatus === 404;

    useEffect(() => {
        if (!product) {
            return;
        }
        setSelectedSlot("");
        setSlotsData(null);
        setSlotError(null);
        setCreateOrderError(null);
    }, [product]);

    const slotMutation = useMutation({
        mutationFn: async (payload: { start: string; duration: number; timezone: string }) => {
            const response = await api.get<ScheduleSlotsResponse>(`/api/v1/products/${productId}/schedule-slots`, {
                params: {
                    start_date: payload.start,
                    duration_days: payload.duration,
                    timezone: payload.timezone,
                },
            });
            return response.data;
        },
        onSuccess: (data) => {
            setSlotsData(data);
            setSelectedSlot(data.slots[0] ?? "");
            setSlotError(null);
        },
        onError: (error) => {
            setSlotError(extractApiErrorMessage(error));
            setSlotsData(null);
            setSelectedSlot("");
        },
    });

    const createOrderMutation = useMutation({
        mutationFn: async (payload: { slot: string; duration: number }) => {
            const response = await api.post<CreateOrderResponse>("/api/v1/orders", {
                items: [
                    {
                        product_id: productId,
                        start_time: payload.slot,
                        duration_days: payload.duration,
                    },
                ],
            });
            return response.data;
        },
        onSuccess: (data) => {
            setCreateOrderError(null);
            window.location.assign(`/orders/${data.id}/payment`);
        },
        onError: (error) => {
            setCreateOrderError(extractApiErrorMessage(error));
        },
    });

    useEffect(() => {
        if (!product) {
            return;
        }
        if (product.marketplace_status === "OFFLINE") {
            setSlotError("This lab is currently offline. Scheduling and checkout are disabled.");
            setSlotsData(null);
            setSelectedSlot("");
            return;
        }

        const slotLoadKey = `${product.id}:${clientTimeZone}`;
        if (initialSlotsLoadedFor.current === slotLoadKey) {
            return;
        }

        initialSlotsLoadedFor.current = slotLoadKey;
        slotMutation.mutate({ start: startDate, duration: product.default_duration_days, timezone: clientTimeZone });
    }, [product, clientTimeZone, startDate, slotMutation]);

    const technicalSpecs = useMemo(() => {
        if (Array.isArray(product?.technical_specs) && product.technical_specs.length > 0) {
            return product.technical_specs;
        }
        const metadataSpecs = product?.resource_metadata?.technical_specs;
        if (Array.isArray(metadataSpecs)) {
            return metadataSpecs.filter((value): value is string => typeof value === "string");
        }
        return TECHNICAL_SPECS_BY_TYPE[product?.product_type ?? ""] ?? TECHNICAL_SPECS_BY_TYPE.network_lab;
    }, [product]);

    const learningOutcomes = useMemo(() => {
        if (Array.isArray(product?.learning_outcomes) && product.learning_outcomes.length > 0) {
            return product.learning_outcomes;
        }
        const metadataOutcomes = product?.resource_metadata?.learning_outcomes;
        if (Array.isArray(metadataOutcomes)) {
            return metadataOutcomes.filter((value): value is string => typeof value === "string");
        }
        return LEARNING_OUTCOMES_BY_TYPE[product?.product_type ?? ""] ?? LEARNING_OUTCOMES_BY_TYPE.network_lab;
    }, [product]);

    const subtotal = useMemo(() => {
        if (!product) {
            return "0.00";
        }
        const perDay = Number.parseFloat(product.per_day_cost_usd);
        if (Number.isNaN(perDay)) {
            return "0.00";
        }
        return (perDay * product.default_duration_days).toFixed(2);
    }, [product]);

    const visibleSlots = useMemo(() => {
        const slots = slotsData?.slots ?? [];
        return slots.filter((slot) => slotMatchesFilter(slot, slotFilter, slotsData?.timezone ?? clientTimeZone));
    }, [slotsData?.slots, slotsData?.timezone, slotFilter, clientTimeZone]);

    const slotDisplayTimeZone = slotsData?.timezone ?? clientTimeZone;
    const fixedDurationDays = product?.default_duration_days ?? 1;
    const aboutBlocks = useMemo(() => (product ? aboutParagraphs(product) : []), [product]);

    function checkSlots(): void {
        if (!product) {
            return;
        }
        if (product.marketplace_status === "OFFLINE") {
            setSlotError("This lab is currently offline. Scheduling and checkout are disabled.");
            return;
        }
        slotMutation.mutate({ start: startDate, duration: fixedDurationDays, timezone: clientTimeZone });
    }

    function createOrder(): void {
        if (!product || !selectedSlot) {
            return;
        }
        if (product.marketplace_status === "OFFLINE") {
            setCreateOrderError("This lab is currently offline and cannot be ordered.");
            return;
        }
        createOrderMutation.mutate({ slot: selectedSlot, duration: fixedDurationDays });
    }

    const headerImage = product ? pickImage(product, 0) : "";

    return (
        <DashboardLayout role="CUSTOMER">
            <div className="mx-auto w-full max-w-[1360px]">
                {productQuery.isLoading && (
                    <section className="rounded-3xl border border-[#22345d] bg-[#0a1732] p-8 text-slate-300">
                        <LoaderCircle className="mr-2 inline animate-spin" size={16} />
                        Loading lab details...
                    </section>
                )}

                {productQuery.isError && !isNotFound && (
                    <section className="rounded-3xl border border-rose-500/40 bg-rose-950/30 p-8 text-rose-200">
                        Could not load lab details. Please refresh and try again.
                    </section>
                )}

                {!productQuery.isLoading && (isNotFound || (!productQuery.isError && !product)) && (
                    <section className="rounded-3xl border border-[#22345d] bg-[#0a1732] p-8">
                        <h2 className="text-3xl font-semibold text-slate-100">Lab not found</h2>
                        <p className="mt-2 text-slate-400">
                            The selected lab may no longer be active in the product catalog.
                        </p>
                        <Link
                            href="/marketplace"
                            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#225fe8] px-4 py-2.5 text-sm font-semibold text-white"
                        >
                            Back to Marketplace
                            <ChevronRight size={16} />
                        </Link>
                    </section>
                )}

                {product && (
                    <div className="grid gap-6 xl:grid-cols-[1.7fr_420px]">
                        <section className="space-y-6">
                            <nav className="flex items-center gap-2 text-sm text-slate-400">
                                <Link href="/marketplace" className="hover:text-slate-200">Marketplace</Link>
                                <ChevronRight size={14} />
                                <span>{product.display_category || labelForProductType(product.product_type)}</span>
                                <ChevronRight size={14} />
                                <span className="text-[#4e92ff]">{product.name}</span>
                            </nav>

                            <header className="space-y-4">
                                <h1 className="text-5xl font-extrabold leading-tight tracking-tight text-slate-100 md:text-6xl">
                                    {product.name}
                                </h1>
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="rounded-full border border-[#2559a6] bg-[#0e2a57] px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-[#5aa7ff]">
                                        {(product.display_label || `${(product.name.split(" ")[0] ?? "Official").toUpperCase()} Lab`).toUpperCase()}
                                    </span>
                                    {isOffline ? (
                                        <span className="rounded-full border border-amber-400/50 bg-amber-950/50 px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-amber-200">
                                            Offline
                                        </span>
                                    ) : (
                                        <span className="rounded-full border border-emerald-500/40 bg-emerald-950/30 px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-emerald-300">
                                            Instant Provisioning
                                        </span>
                                    )}
                                    <span className="rounded-full border border-[#3a4e74] bg-[#1a2947] px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-slate-200">
                                        Level: {(product.skill_level || estimateLevel(product.max_duration_days)).toUpperCase()}
                                    </span>
                                </div>
                                {isOffline && (
                                    <div className="rounded-2xl border border-amber-400/40 bg-amber-950/30 px-4 py-3 text-sm text-amber-100">
                                        This lab remains visible in marketplace, but it is currently offline and cannot be scheduled or purchased.
                                    </div>
                                )}
                            </header>

                            <article className="overflow-hidden rounded-3xl border border-[#203864] bg-[#0b1834]">
                                <div
                                    className="relative h-[360px] bg-cover bg-center sm:h-[460px]"
                                    style={{
                                        backgroundImage: `linear-gradient(180deg, rgba(4,10,24,0.2) 0%, rgba(4,10,24,0.88) 88%), url('${headerImage}')`,
                                    }}
                                >
                                    <p className="absolute bottom-5 left-5 max-w-[92%] text-xl font-medium text-slate-100 sm:text-2xl">
                                        Fully equipped virtual environment with enterprise-grade connectivity and guided workflows.
                                    </p>
                                </div>
                            </article>

                            <section className="space-y-3">
                                <h2 className="inline-flex items-center gap-2 text-4xl font-semibold text-slate-100">
                                    <Info size={24} className="text-[#4291ff]" />
                                    About this Lab
                                </h2>
                                {aboutBlocks.map((paragraph) => (
                                    <p key={paragraph} className="whitespace-pre-line text-2xl leading-relaxed text-slate-300">
                                        {paragraph}
                                    </p>
                                ))}
                            </section>

                            <section className="grid gap-4 md:grid-cols-2">
                                <article className="rounded-3xl border border-[#203864] bg-[#0b1834] p-5">
                                    <h3 className="mb-4 inline-flex items-center gap-2 text-2xl font-semibold text-slate-100">
                                        <ShieldCheck size={20} className="text-[#4a93ff]" />
                                        Technical Specs
                                    </h3>
                                    <ul className="space-y-2 text-lg text-slate-300">
                                        {technicalSpecs.map((spec) => (
                                            <li key={spec} className="inline-flex items-start gap-2">
                                                <CircleCheck size={18} className="mt-1 shrink-0 text-[#2f84ff]" />
                                                <span>{spec}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </article>

                                <article className="rounded-3xl border border-[#203864] bg-[#0b1834] p-5">
                                    <h3 className="mb-4 inline-flex items-center gap-2 text-2xl font-semibold text-slate-100">
                                        <Sparkles size={20} className="text-[#4a93ff]" />
                                        What you will learn
                                    </h3>
                                    <ul className="space-y-2 text-lg text-slate-300">
                                        {learningOutcomes.map((item) => (
                                            <li key={item} className="inline-flex items-start gap-2">
                                                <ArrowRight size={18} className="mt-1 shrink-0 text-[#2f84ff]" />
                                                <span>{item}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </article>
                            </section>
                        </section>

                        <aside className="space-y-4 xl:sticky xl:top-28 xl:self-start">
                            <section className="rounded-3xl border border-[#203864] bg-[#0b1834] p-5">
                                <p className="text-xs font-semibold uppercase tracking-[0.13em] text-slate-400">Lab Package Price</p>
                                <div className="mt-2 flex items-end justify-between gap-2">
                                    <div>
                                        <p className="text-5xl font-extrabold text-slate-100">
                                            {packagePrice(product.per_day_cost_usd, product.default_duration_days)}
                                        </p>
                                        <p className="mt-1 text-xs text-slate-400">
                                            {product.default_duration_days} day package ·{" "}
                                            {Number.isNaN(Number.parseFloat(product.per_day_cost_usd))
                                                ? "$0.00/day"
                                                : `$${Number.parseFloat(product.per_day_cost_usd).toFixed(2)}/day`}
                                        </p>
                                    </div>
                                    <span className="rounded-full bg-emerald-950/50 px-3 py-1 text-sm font-semibold text-emerald-300">
                                        {isOffline ? "Offline" : slotsData?.slots.length ? "Available Now" : "Check Slots"}
                                    </span>
                                </div>

                                <div className="my-5 h-px bg-[#1f335c]" />

                                <h3 className="text-3xl font-semibold text-slate-100">Schedule Lab Session</h3>
                                <p className="mt-1 text-sm text-slate-400">
                                    Lead time: {schedulerQuery.data?.scheduler.provisioning_lead_time_minutes ?? "--"} minutes
                                    {" · "}
                                    Window: {schedulerQuery.data?.scheduler.booking_horizon_days ?? "--"} days
                                </p>

                                <div className="mt-4 space-y-4">
                                    <label className="space-y-1 text-xs font-semibold uppercase tracking-[0.12em] text-slate-400">
                                        Start Date
                                        <input
                                            type="date"
                                            value={startDate}
                                            onChange={(event) => setStartDate(event.target.value)}
                                            className="h-11 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-primary/50"
                                        />
                                    </label>

                                    <div className="space-y-1">
                                        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-400">Fixed Duration</p>
                                        <div className="flex h-11 items-center rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm font-semibold text-slate-100">
                                            {fixedDurationDays} day(s) · configured by product
                                        </div>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={checkSlots}
                                        disabled={isOffline}
                                        className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#3a63ac] bg-[#102752] px-4 text-sm font-semibold text-slate-100 transition hover:border-[#5c88da] disabled:cursor-not-allowed disabled:opacity-60"
                                    >
                                        {slotMutation.isPending ? <LoaderCircle size={15} className="animate-spin" /> : <CalendarClock size={15} />}
                                        Check Slot Availability
                                    </button>

                                    {slotError && (
                                        <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-sm text-rose-200">
                                            {slotError}
                                        </div>
                                    )}

                                    <div className="space-y-3">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <h4 className="text-base font-semibold text-slate-100">Available Time Slots</h4>
                                            <span className="rounded-full border border-[#2d4f88] bg-[#102246] px-2.5 py-1 text-[11px] font-semibold text-[#7eb2ff]">
                                                {slotDisplayTimeZone}
                                            </span>
                                            {slotsData?.slots[0] && (
                                                <span className="rounded-full border border-[#2d4f88] bg-[#102246] px-2.5 py-1 text-[11px] font-semibold text-[#7eb2ff]">
                                                    {formatSlotDay(slotsData.slots[0], slotDisplayTimeZone)}
                                                </span>
                                            )}
                                            <span className="text-[11px] text-slate-400">
                                                {visibleSlots.length} of {slotsData?.slots.length ?? 0} slot(s)
                                            </span>
                                        </div>

                                        <div className="flex flex-wrap gap-2">
                                            {([
                                                { value: "all", label: "All" },
                                                { value: "morning", label: "Morning" },
                                                { value: "afternoon", label: "Afternoon" },
                                                { value: "evening", label: "Evening" },
                                            ] as const).map((filterOption) => (
                                                <button
                                                    key={filterOption.value}
                                                    type="button"
                                                    onClick={() => setSlotFilter(filterOption.value)}
                                                    className={cn(
                                                        "rounded-full border px-3 py-1 text-[11px] font-semibold transition",
                                                        slotFilter === filterOption.value
                                                            ? "border-[#2f76ff] bg-[#14326b] text-white"
                                                            : "border-[#2d446f] bg-[#102041] text-slate-300 hover:border-[#406cb7]"
                                                    )}
                                                >
                                                    {filterOption.label}
                                                </button>
                                            ))}
                                        </div>

                                        {slotsData?.slots.length ? (
                                            <div className="max-h-[320px] overflow-y-auto pr-1">
                                                <div className="grid gap-2 sm:grid-cols-2">
                                                    {visibleSlots.map((slot) => {
                                                        const selected = selectedSlot === slot;
                                                        return (
                                                            <button
                                                                key={slot}
                                                                type="button"
                                                                onClick={() => setSelectedSlot(slot)}
                                                                className={cn(
                                                                    "relative rounded-xl border p-3 text-left transition",
                                                                    selected
                                                                        ? "border-[#2f76ff] bg-[#14326b] text-white"
                                                                        : "border-[#2b416d] bg-[#102041] text-slate-200 hover:border-[#406cb7]"
                                                                )}
                                                            >
                                                                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400">
                                                                    {slotDayPart(slot, slotDisplayTimeZone)}
                                                                </p>
                                                                <p className="mt-1 text-xl font-bold leading-none">{formatSlotTime(slot, slotDisplayTimeZone)}</p>
                                                                <p className="mt-1 text-xs text-slate-300">{formatSlotDate(slot, slotDisplayTimeZone)}</p>
                                                                {selected && (
                                                                    <span className="absolute right-3 top-3 inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#2f76ff] text-white">
                                                                        <Check size={12} />
                                                                    </span>
                                                                )}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="rounded-xl border border-dashed border-[#2d446f] px-3 py-4 text-sm text-slate-400">
                                                No slots loaded yet. Check availability to proceed.
                                            </div>
                                        )}

                                        {(slotsData?.slots?.length ?? 0) > 0 && visibleSlots.length === 0 && (
                                            <div className="rounded-xl border border-dashed border-[#2d446f] px-3 py-4 text-sm text-slate-400">
                                                No slots match the selected time filter.
                                            </div>
                                        )}
                                    </div>

                                    <div className="rounded-2xl border border-[#214074] bg-[#0f1d3b] p-4 text-sm text-slate-300">
                                        <div className="flex items-center justify-between">
                                            <span>Subtotal ({fixedDurationDays * 24} hours)</span>
                                            <span className="font-semibold text-slate-100">${subtotal}</span>
                                        </div>
                                        <div className="mt-1 flex items-center justify-between">
                                            <span>Service Fee</span>
                                            <span className="font-semibold text-emerald-300">FREE</span>
                                        </div>
                                        <div className="my-3 h-px bg-[#274875]" />
                                        <div className="flex items-center justify-between">
                                            <span className="text-lg font-semibold text-slate-100">Estimated Total</span>
                                            <span className="text-3xl font-bold text-[#2f84ff]">${subtotal}</span>
                                        </div>
                                    </div>

                                    {createOrderError && (
                                        <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-sm text-rose-200">
                                            {createOrderError}
                                        </div>
                                    )}

                                    <button
                                        type="button"
                                        disabled={!selectedSlot || createOrderMutation.isPending || isOffline}
                                        onClick={createOrder}
                                        className="inline-flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-[#2682ea] px-4 text-base font-semibold text-white transition hover:bg-[#1f71d3] disabled:cursor-not-allowed disabled:opacity-50"
                                    >
                                        {createOrderMutation.isPending ? <LoaderCircle size={16} className="animate-spin" /> : <ArrowRight size={16} />}
                                        Schedule Lab Session
                                    </button>
                                </div>
                            </section>

                            <section className="space-y-3 rounded-3xl border border-[#203864] bg-[#0b1834] p-5 text-sm text-slate-300">
                                <div className="flex items-start gap-2">
                                    <Clock3 size={16} className="mt-0.5 text-slate-400" />
                                    <div>
                                        <p className="font-semibold text-slate-100">Cancellation Policy</p>
                                        <p className="text-slate-400">Free cancellation up to 24 hours before start.</p>
                                    </div>
                                </div>
                                <div className="flex items-start gap-2">
                                    <ShieldCheck size={16} className="mt-0.5 text-slate-400" />
                                    <div>
                                        <p className="font-semibold text-slate-100">Guaranteed Performance</p>
                                        <p className="text-slate-400">Dedicated compute and NVMe-backed storage tiers.</p>
                                    </div>
                                </div>
                            </section>
                        </aside>
                    </div>
                )}
            </div>
        </DashboardLayout>
    );
}
