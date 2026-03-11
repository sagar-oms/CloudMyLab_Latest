"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
    ArrowRight,
    Bookmark,
    CalendarClock,
    Check,
    ChevronLeft,
    ChevronRight,
    Clock3,
    LoaderCircle,
    Star,
    Zap,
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
    PaginatedResponse,
    parsePackagePrice,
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

export default function MarketplacePage() {
    const plannerRef = useRef<HTMLDivElement | null>(null);

    const [productTypeFilter, setProductTypeFilter] = useState("");
    const [sortBy, setSortBy] = useState("popularity");
    const [durationBand, setDurationBand] = useState("all");
    const [page, setPage] = useState(1);
    const [perPage] = useState(24);
    const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);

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

    const schedulerQuery = useQuery({
        queryKey: ["integrations", "status"],
        queryFn: async () => {
            const response = await api.get<SchedulerConfigResponse>("/api/v1/integrations/status");
            return response.data;
        },
    });

    const productsQuery = useQuery({
        queryKey: ["marketplace", "products", page, perPage, productTypeFilter],
        queryFn: async () => {
            const response = await api.get<PaginatedResponse<Product>>("/api/v1/products", {
                params: {
                    page,
                    per_page: perPage,
                    ...(productTypeFilter ? { product_type: productTypeFilter } : {}),
                },
            });
            return response.data;
        },
    });

    useEffect(() => {
        setClientTimeZone(resolveClientTimeZone());
    }, []);

    useEffect(() => {
        const products = productsQuery.data?.results ?? [];
        if (products.length === 0) {
            setSelectedProduct(null);
            return;
        }

        if (!selectedProduct) {
            setSelectedProduct(products[0]);
            return;
        }

        const stillVisible = products.some((product) => product.id === selectedProduct.id);
        if (!stillVisible) {
            setSelectedProduct(products[0]);
        }
    }, [productsQuery.data?.results, selectedProduct]);

    const slotMutation = useMutation({
        mutationFn: async (payload: { product: Product; start: string; duration: number; timezone: string }) => {
            const response = await api.get<ScheduleSlotsResponse>(`/api/v1/products/${payload.product.id}/schedule-slots`, {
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
        mutationFn: async (payload: { product: Product; slot: string; duration: number }) => {
            const response = await api.post<CreateOrderResponse>("/api/v1/orders", {
                items: [
                    {
                        product_id: payload.product.id,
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

    const products = useMemo(() => productsQuery.data?.results ?? [], [productsQuery.data?.results]);

    const filteredProducts = useMemo(() => {
        let next = products.filter((product) => {
            if (durationBand === "short" && product.default_duration_days > 3) {
                return false;
            }
            if (durationBand === "medium" && (product.default_duration_days <= 3 || product.default_duration_days > 7)) {
                return false;
            }
            if (durationBand === "long" && product.default_duration_days <= 7) {
                return false;
            }
            return true;
        });

        next = [...next].sort((a, b) => {
            const totalA = Number.parseFloat(a.per_day_cost_usd) * a.default_duration_days;
            const totalB = Number.parseFloat(b.per_day_cost_usd) * b.default_duration_days;
            if (sortBy === "price_low") {
                return totalA - totalB;
            }
            if (sortBy === "price_high") {
                return totalB - totalA;
            }
            if (sortBy === "duration") {
                return b.default_duration_days - a.default_duration_days;
            }
            return a.name.localeCompare(b.name);
        });

        return next;
    }, [products, durationBand, sortBy]);

    const productTypes = useMemo(() => {
        const values = new Set(products.map((product) => product.product_type));
        return Array.from(values).sort((a, b) => a.localeCompare(b));
    }, [products]);

    const selectedProductEffective = useMemo(() => {
        if (selectedProduct) {
            return selectedProduct;
        }
        return filteredProducts[0] ?? null;
    }, [selectedProduct, filteredProducts]);

    const featuredLabs = useMemo(() => {
        return filteredProducts.slice(0, 2);
    }, [filteredProducts]);

    const estimatedTotal = useMemo(() => {
        if (!selectedProductEffective) {
            return "$0.00";
        }
        const perDay = Number.parseFloat(selectedProductEffective.per_day_cost_usd);
        const durationDays = selectedProductEffective.default_duration_days;
        if (Number.isNaN(perDay)) {
            return "$0.00";
        }
        return `$${(perDay * durationDays).toFixed(2)}`;
    }, [selectedProductEffective]);

    const visibleSlots = useMemo(() => {
        const slots = slotsData?.slots ?? [];
        return slots.filter((slot) => slotMatchesFilter(slot, slotFilter, slotsData?.timezone ?? clientTimeZone));
    }, [slotsData?.slots, slotsData?.timezone, slotFilter, clientTimeZone]);

    const slotDisplayTimeZone = slotsData?.timezone ?? clientTimeZone;

    function selectProduct(product: Product): void {
        setSelectedProduct(product);
        setCreateOrderError(null);
        setSlotsData(null);
        setSelectedSlot("");
        setSlotError(null);
    }

    function openPlannerAndCheckSlots(product: Product): void {
        selectProduct(product);
        if (product.marketplace_status === "OFFLINE") {
            setSlotError("This lab is currently offline. Scheduling and checkout are disabled.");
            return;
        }

        slotMutation.mutate({
            product,
            start: startDate,
            duration: product.default_duration_days,
            timezone: clientTimeZone,
        });

        plannerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    function checkSlots(): void {
        if (!selectedProductEffective) {
            return;
        }
        if (selectedProductEffective.marketplace_status === "OFFLINE") {
            setSlotError("This lab is currently offline. Scheduling and checkout are disabled.");
            return;
        }

        slotMutation.mutate({
            product: selectedProductEffective,
            start: startDate,
            duration: selectedProductEffective.default_duration_days,
            timezone: clientTimeZone,
        });
    }

    function createOrderFromSelection(): void {
        if (!selectedProductEffective || !selectedSlot) {
            return;
        }
        if (selectedProductEffective.marketplace_status === "OFFLINE") {
            setCreateOrderError("This lab is currently offline and cannot be ordered.");
            return;
        }

        createOrderMutation.mutate({
            product: selectedProductEffective,
            slot: selectedSlot,
            duration: selectedProductEffective.default_duration_days,
        });
    }

    const canGoPrev = page > 1;
    const totalCount = productsQuery.data?.count ?? 0;
    const hasNextPage = page * perPage < totalCount;

    return (
        <DashboardLayout role="CUSTOMER">
            <div className="mx-auto w-full max-w-[1280px] space-y-6">
                <section className="rounded-3xl border border-[#1d2f57] bg-[#09142d] p-5 sm:p-6">
                    <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                        <div className="flex flex-wrap items-center gap-2">
                            <select
                                value={productTypeFilter}
                                onChange={(event) => {
                                    setPage(1);
                                    setProductTypeFilter(event.target.value);
                                }}
                                className="h-11 rounded-xl border border-[#2b3f6c] bg-[#111f3d] px-4 text-sm text-slate-200 focus:outline-none focus:ring-2 focus:ring-primary/50"
                            >
                                <option value="">Category</option>
                                {productTypes.map((productType) => (
                                    <option key={productType} value={productType}>{labelForProductType(productType)}</option>
                                ))}
                            </select>

                            <select
                                value={sortBy}
                                onChange={(event) => setSortBy(event.target.value)}
                                className="h-11 rounded-xl border border-[#2b3f6c] bg-[#111f3d] px-4 text-sm text-slate-200 focus:outline-none focus:ring-2 focus:ring-primary/50"
                            >
                                <option value="popularity">Popularity</option>
                                <option value="price_low">Price: Low to High</option>
                                <option value="price_high">Price: High to Low</option>
                                <option value="duration">Duration</option>
                            </select>

                            <select
                                value={durationBand}
                                onChange={(event) => setDurationBand(event.target.value)}
                                className="h-11 rounded-xl border border-[#2b3f6c] bg-[#111f3d] px-4 text-sm text-slate-200 focus:outline-none focus:ring-2 focus:ring-primary/50"
                            >
                                <option value="all">Duration</option>
                                <option value="short">Short (&lt;= 3 days)</option>
                                <option value="medium">Medium (4-7 days)</option>
                                <option value="long">Long (&gt; 7 days)</option>
                            </select>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-sm text-slate-400">
                            <span>Showing {filteredProducts.length} Labs</span>
                            <span className="rounded-full border border-[#2f4f89] bg-[#102246] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.13em] text-[#74a8ff]">
                                Lead Time: {schedulerQuery.data?.scheduler.provisioning_lead_time_minutes ?? "--"}m
                            </span>
                            <Link
                                href="/custom-lab"
                                className="inline-flex items-center gap-1 rounded-full border border-[#335da8] bg-[#112955] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.13em] text-[#8db8ff] transition hover:border-[#4a78cc] hover:text-white"
                            >
                                Request Custom Lab
                                <ArrowRight size={12} />
                            </Link>
                        </div>
                    </div>
                </section>

                <section className="rounded-3xl border border-[#1f3158] bg-[#09142d] p-5 sm:p-6">
                    <div className="mb-5 flex items-start justify-between gap-4">
                        <div>
                            <h2 className="text-4xl font-semibold tracking-tight text-slate-100">Featured Labs</h2>
                            <p className="mt-1 text-lg text-slate-400">Hand-picked premium environments for elite certifications.</p>
                        </div>
                        <div className="hidden items-center gap-2 md:flex">
                            <button type="button" className="rounded-full border border-[#2b446f] bg-[#101c39] p-2 text-slate-300"><ChevronLeft size={16} /></button>
                            <button type="button" className="rounded-full border border-[#2b446f] bg-[#101c39] p-2 text-slate-300"><ChevronRight size={16} /></button>
                        </div>
                    </div>

                    <div className="grid gap-4 md:grid-cols-2">
                        {featuredLabs.length === 0 && (
                            <div className="col-span-full rounded-2xl border border-dashed border-[#2d446f] px-4 py-6 text-sm text-slate-400">
                                Featured labs will appear once products are available.
                            </div>
                        )}

                        {featuredLabs.map((product, index) => {
                            const image = pickImage(product, index);
                            const isOffline = product.marketplace_status === "OFFLINE";
                            return (
                                <article key={`featured-${product.id}`} className="overflow-hidden rounded-3xl border border-[#294272] bg-[#0d1a35]">
                                    <div
                                        className="relative h-64 bg-cover bg-center"
                                        style={{
                                            backgroundImage: `linear-gradient(180deg, rgba(6,15,32,0.2) 0%, rgba(8,15,32,0.88) 82%), url('${image}')`,
                                        }}
                                    >
                                        <span className="absolute left-4 top-4 rounded-full bg-[#3b65ff] px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-white">
                                            {index === 0 ? "Trending" : "Top Rated"}
                                        </span>
                                        {isOffline && (
                                            <span className="absolute right-4 top-4 rounded-full border border-amber-400/50 bg-amber-950/70 px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-amber-200">
                                                Offline
                                            </span>
                                        )}
                                        <div className="absolute inset-x-4 bottom-4">
                                            <h3 className="text-4xl font-semibold text-slate-100">{product.name}</h3>
                                            <p className="mt-2 text-lg text-slate-300">{product.description || product.lab_name}</p>
                                            <div className="mt-4 flex items-center justify-between">
                                                <Link
                                                    href={`/marketplace/${product.id}`}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="rounded-xl bg-[#245efe] px-4 py-2.5 text-sm font-semibold text-white"
                                                >
                                                    View Featured Lab
                                                </Link>
                                                <span className="inline-flex items-center gap-1 text-amber-300">
                                                    <Star size={14} fill="currentColor" /> {index === 0 ? "4.8" : "4.9"}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                </article>
                            );
                        })}
                    </div>
                </section>

                <section className="rounded-3xl border border-[#1f3158] bg-[#09142d] p-5 sm:p-6">
                    <div className="mb-5 flex items-center justify-between gap-4">
                        <h2 className="text-4xl font-semibold tracking-tight text-slate-100">Available Lab Modules</h2>
                        <div className="text-sm text-slate-400">Live from `/api/v1/products`</div>
                    </div>

                    {productsQuery.isLoading && (
                        <article className="col-span-full rounded-3xl border border-[#22345d] bg-[#0a1732] p-6 text-sm text-slate-300">
                            <LoaderCircle className="mr-2 inline animate-spin" size={16} />
                            Loading marketplace catalog...
                        </article>
                    )}

                    {productsQuery.isError && (
                        <section className="rounded-2xl border border-rose-500/40 bg-rose-950/30 p-4 text-sm text-rose-200">
                            Could not load product catalog. Please refresh the page.
                        </section>
                    )}

                    {!productsQuery.isLoading && filteredProducts.length === 0 && (
                        <article className="rounded-3xl border border-dashed border-[#2d446f] bg-[#0a1732] p-6 text-sm text-slate-300">
                            No active products found for the selected filters.
                        </article>
                    )}

                    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                        {!productsQuery.isLoading &&
                            filteredProducts.map((product, index) => {
                                const selected = selectedProductEffective?.id === product.id;
                                const image = pickImage(product, index);
                                const isOffline = product.marketplace_status === "OFFLINE";

                                return (
                                    <article
                                        key={product.id}
                                        className={cn(
                                            "overflow-hidden rounded-3xl border bg-[#09152d] transition duration-200",
                                            selected
                                                ? "border-[#2d71ff] shadow-[0_20px_60px_-35px_rgba(45,113,255,1)]"
                                                : "border-[#1f325b] hover:border-[#30548f]"
                                        )}
                                    >
                                        <div
                                            className="relative h-40 bg-cover bg-center"
                                            style={{
                                                backgroundImage: `linear-gradient(180deg, rgba(8,16,34,0.25) 0%, rgba(8,16,34,0.7) 100%), url('${image}')`,
                                            }}
                                        >
                                            <span className="absolute left-3 top-3 rounded-full bg-[#0e223f]/85 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-200">
                                                {product.display_category || labelForProductType(product.product_type)}
                                            </span>
                                            {isOffline && (
                                                <span className="absolute left-3 top-12 rounded-full border border-amber-400/50 bg-amber-950/70 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-amber-200">
                                                    Offline
                                                </span>
                                            )}
                                            <button type="button" className="absolute right-3 top-3 rounded-lg bg-[#0f223f]/80 p-1.5 text-slate-200">
                                                <Bookmark size={14} />
                                            </button>
                                            <span className="absolute bottom-3 right-3 rounded-full bg-white/20 p-1.5 text-white backdrop-blur">
                                                <Zap size={14} />
                                            </span>
                                        </div>

                                        <div className="space-y-4 p-4">
                                            <div>
                                                <h3 className="text-2xl font-semibold leading-tight text-slate-100">{product.name}</h3>
                                                <p className="mt-2 text-sm text-slate-400" style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                                                    {product.description || `Hands-on ${labelForProductType(product.product_type)} training lab.`}
                                                </p>
                                            </div>

                                            <div className="flex items-center justify-between text-sm text-slate-300">
                                                <span className="inline-flex items-center gap-1"><Clock3 size={14} /> {product.default_duration_days * 24}h access</span>
                                                <span className="text-lg font-semibold text-[#2f84ff]">
                                                    {parsePackagePrice(product.per_day_cost_usd, product.default_duration_days)}
                                                </span>
                                            </div>

                                            <div className="grid grid-cols-2 gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => openPlannerAndCheckSlots(product)}
                                                    disabled={isOffline}
                                                    className="rounded-xl bg-[#225fe8] px-3 py-2.5 text-sm font-semibold text-white transition hover:bg-[#1d54d0] disabled:cursor-not-allowed disabled:bg-slate-600 disabled:opacity-80"
                                                >
                                                    {isOffline ? "Unavailable" : "Schedule Lab"}
                                                </button>
                                                <Link
                                                    href={`/marketplace/${product.id}`}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="rounded-xl border border-[#2d436f] bg-[#101c39] px-3 py-2.5 text-center text-sm font-semibold text-slate-100 transition hover:border-[#3f65ac]"
                                                >
                                                    View Details
                                                </Link>
                                            </div>
                                        </div>
                                    </article>
                                );
                            })}
                    </div>

                    <section className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#22345d] bg-[#0a1732] px-4 py-3">
                        <div className="text-sm text-slate-400">
                            Page {page} · Total catalog size {totalCount}
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                disabled={!canGoPrev}
                                onClick={() => setPage((current) => Math.max(1, current - 1))}
                                className="rounded-lg border border-[#2b426e] bg-[#101c39] px-3 py-1.5 text-sm text-slate-200 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                                Previous
                            </button>
                            <button
                                type="button"
                                disabled={!hasNextPage}
                                onClick={() => setPage((current) => current + 1)}
                                className="rounded-lg border border-[#2b426e] bg-[#101c39] px-3 py-1.5 text-sm text-slate-200 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                                Next
                            </button>
                        </div>
                    </section>
                </section>

                <section ref={plannerRef} className="rounded-3xl border border-[#1f3158] bg-[#09142d] p-5 sm:p-6">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                        <div>
                            <h2 className="text-3xl font-semibold tracking-tight text-slate-100">Lab Scheduler</h2>
                            <p className="mt-1 text-sm text-slate-400">
                                {selectedProductEffective
                                    ? `Selected: ${selectedProductEffective.name}`
                                    : "Select a product from the marketplace to plan slots."}
                            </p>
                        </div>
                        <div className="rounded-xl border border-[#2a3f69] bg-[#101c39] px-3 py-2 text-xs text-slate-300">
                            Booking window: {schedulerQuery.data?.scheduler.booking_horizon_days ?? "--"} days
                        </div>
                    </div>

                    {selectedProductEffective && (
                        <div className="mt-5 grid gap-4 lg:grid-cols-[1.5fr_1fr]">
                            <div className="space-y-4 rounded-2xl border border-[#24375e] bg-[#0d1935] p-4">
                                {selectedProductEffective.marketplace_status === "OFFLINE" && (
                                    <div className="rounded-xl border border-amber-400/40 bg-amber-950/30 px-3 py-2 text-sm text-amber-200">
                                        This lab is listed in marketplace but currently offline. Slot checks and checkout are disabled.
                                    </div>
                                )}
                                <div className="grid gap-3 md:grid-cols-3">
                                    <label className="space-y-1 text-xs font-semibold uppercase tracking-[0.12em] text-slate-400">
                                        Start Date
                                        <input
                                            type="date"
                                            value={startDate}
                                            onChange={(event) => setStartDate(event.target.value)}
                                            className="h-11 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-primary/50"
                                        />
                                    </label>

                                    <div className="space-y-1 text-xs font-semibold uppercase tracking-[0.12em] text-slate-400">
                                        Fixed Duration
                                        <div className="flex h-11 w-full items-center rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm font-semibold text-slate-100">
                                            {selectedProductEffective.default_duration_days} day(s)
                                        </div>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={checkSlots}
                                        disabled={selectedProductEffective.marketplace_status === "OFFLINE"}
                                        className="mt-5 inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-[#3a63ac] bg-[#102752] px-4 text-sm font-semibold text-slate-100 transition hover:border-[#5c88da]"
                                    >
                                        {slotMutation.isPending ? <LoaderCircle size={15} className="animate-spin" /> : <CalendarClock size={15} />}
                                        Check Slots
                                    </button>
                                </div>

                                {slotError && (
                                    <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-sm text-rose-200">
                                        {slotError}
                                    </div>
                                )}

                                {slotMutation.isPending && (
                                    <div className="rounded-xl border border-[#2d426d] bg-[#102041] px-3 py-2 text-sm text-slate-200">
                                        <LoaderCircle size={15} className="mr-2 inline animate-spin" />
                                        Fetching available schedule slots...
                                    </div>
                                )}

                                <div className="space-y-3">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <h3 className="text-xl font-semibold text-slate-100">Available Time Slots</h3>
                                        <span className="rounded-full border border-[#2d4f88] bg-[#102246] px-2.5 py-1 text-xs font-semibold text-[#7eb2ff]">
                                            {slotDisplayTimeZone}
                                        </span>
                                        {slotsData?.slots[0] && (
                                            <span className="rounded-full border border-[#2d4f88] bg-[#102246] px-2.5 py-1 text-xs font-semibold text-[#7eb2ff]">
                                                {formatSlotDay(slotsData.slots[0], slotDisplayTimeZone)}
                                            </span>
                                        )}
                                        <span className="text-xs text-slate-400">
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
                                                    "rounded-full border px-3 py-1 text-xs font-semibold transition",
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
                                        <div className="max-h-[380px] overflow-y-auto pr-1">
                                            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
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
                                                            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-400">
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
                                            No slots loaded yet. Select a product and check slot availability.
                                        </div>
                                    )}

                                    {(slotsData?.slots?.length ?? 0) > 0 && visibleSlots.length === 0 && (
                                        <div className="rounded-xl border border-dashed border-[#2d446f] px-3 py-4 text-sm text-slate-400">
                                            No slots match the selected time filter.
                                        </div>
                                    )}
                                </div>
                            </div>

                            <aside className="space-y-4 rounded-2xl border border-[#24375e] bg-[#0d1935] p-4">
                                <h3 className="text-lg font-semibold text-slate-100">Selection Summary</h3>
                                <div className="space-y-3 text-sm text-slate-300">
                                    <div className="rounded-xl border border-[#2b416d] bg-[#102041] p-3">
                                        <p className="text-xs uppercase tracking-[0.12em] text-slate-500">Product</p>
                                        <p className="mt-1 font-semibold text-slate-100">{selectedProductEffective.name}</p>
                                    </div>
                                    <div className="rounded-xl border border-[#2b416d] bg-[#102041] p-3">
                                        <p className="text-xs uppercase tracking-[0.12em] text-slate-500">Selected Slot</p>
                                        <p className="mt-1 font-semibold text-slate-100">{selectedSlot ? formatSlotDate(selectedSlot, slotDisplayTimeZone) : "Not selected"}</p>
                                    </div>
                                    <div className="rounded-xl border border-[#2b416d] bg-[#102041] p-3">
                                        <p className="text-xs uppercase tracking-[0.12em] text-slate-500">Duration</p>
                                        <p className="mt-1 font-semibold text-slate-100">{selectedProductEffective.default_duration_days} day(s)</p>
                                    </div>
                                    <div className="rounded-xl border border-[#2b416d] bg-[#102041] p-3">
                                        <p className="text-xs uppercase tracking-[0.12em] text-slate-500">Estimated Total</p>
                                        <p className="mt-1 font-semibold text-slate-100">{estimatedTotal}</p>
                                    </div>
                                </div>

                                {createOrderError && (
                                    <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-sm text-rose-200">
                                        {createOrderError}
                                    </div>
                                )}

                                <button
                                    type="button"
                                    disabled={
                                        !selectedSlot
                                        || createOrderMutation.isPending
                                        || selectedProductEffective.marketplace_status === "OFFLINE"
                                    }
                                    onClick={createOrderFromSelection}
                                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#225fe8] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#1d54d0] disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    {createOrderMutation.isPending ? <LoaderCircle size={15} className="animate-spin" /> : <ArrowRight size={15} />}
                                    Continue to Create Order
                                </button>
                            </aside>
                        </div>
                    )}
                </section>

                <section className="rounded-3xl border border-[#1d3f86] bg-[#0d1a35] p-6">
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                        <div>
                            <h3 className="text-4xl font-semibold text-slate-100">Can&apos;t find what you&apos;re looking for?</h3>
                            <p className="mt-2 text-lg text-slate-400">
                                Our engineering team can build custom topologies for large teams or unique certification requirements.
                            </p>
                        </div>
                        <div className="flex items-center gap-3">
                            <Link
                                href="/custom-lab"
                                className="rounded-2xl bg-[#245efe] px-5 py-3 text-sm font-semibold text-white"
                            >
                                Request Custom Lab
                            </Link>
                            <a
                                href="mailto:sales@cloudmylab.com"
                                className="rounded-2xl bg-[#1a2a47] px-5 py-3 text-sm font-semibold text-slate-200"
                            >
                                Talk to Sales
                            </a>
                        </div>
                    </div>
                </section>
            </div>
        </DashboardLayout>
    );
}
