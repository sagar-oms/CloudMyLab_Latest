"use client";

import Link from "next/link";
import { ChangeEvent, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Sparkles, UploadCloud } from "lucide-react";
import api from "@/lib/api";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { MarketplaceTimelineEntry, Product, pickImage, labelForProductType } from "@/lib/marketplace";

interface ProductPatchPayload {
    marketplace_status: "LIVE" | "OFFLINE";
    is_featured: boolean;
    display_label: string;
    skill_level: string;
    display_category: string;
    per_day_cost_usd: string;
    default_duration_days: number;
    about: string;
    technical_specs: string[];
    learning_outcomes: string[];
    thumbnail_url: string;
    resource_metadata: Record<string, unknown>;
}

interface ProductImageResponse extends Product {}
const SKILL_LEVEL_OPTIONS = ["BEGINNER", "INTERMEDIATE", "ADVANCED", "EXPERT"] as const;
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

function listToText(items: string[]): string {
    return items.join("\n");
}

function textToList(value: string): string[] {
    return value
        .split("\n")
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
}

function getErrorMessage(error: unknown): string {
    if (typeof error === "object" && error !== null) {
        const maybeResponse = (error as { response?: { data?: { detail?: string; message?: string } } }).response;
        return maybeResponse?.data?.detail || maybeResponse?.data?.message || "Request failed.";
    }
    return "Request failed.";
}

function toMoneyString(value: number): string {
    if (!Number.isFinite(value) || value <= 0) {
        return "0.00";
    }
    return value.toFixed(2);
}

function parseMoney(value: string): number {
    const parsed = Number.parseFloat(value);
    if (!Number.isFinite(parsed)) {
        return 0;
    }
    return parsed;
}

function derivePerDayCost(totalPriceUsd: string, durationDays: number): string {
    if (durationDays <= 0) {
        return "0.00";
    }
    const total = parseMoney(totalPriceUsd);
    if (total <= 0) {
        return "0.00";
    }
    return (total / durationDays).toFixed(2);
}

function formatUsd(value: string | number): string {
    const amount = typeof value === "string" ? parseMoney(value) : value;
    if (!Number.isFinite(amount) || amount <= 0) {
        return "$0.00";
    }
    return `$${amount.toFixed(2)}`;
}

function timelineTitle(entry: MarketplaceTimelineEntry): string {
    if (entry.from_status === null && entry.to_status === "LIVE") {
        return "Lab Activated";
    }
    if (entry.from_status === null && entry.to_status === "OFFLINE") {
        return "Lab Created Offline";
    }
    if (entry.from_status === "LIVE" && entry.to_status === "OFFLINE") {
        return "Lab Brought Offline";
    }
    if (entry.from_status === "OFFLINE" && entry.to_status === "LIVE") {
        return "Lab Brought Live Again";
    }
    if (entry.changes.length > 0) {
        return "Lab Configuration Updated";
    }
    return `${entry.trigger} Event`;
}

function estimateSkillLevel(maxDurationDays: number): (typeof SKILL_LEVEL_OPTIONS)[number] {
    if (maxDurationDays >= 14) {
        return "EXPERT";
    }
    if (maxDurationDays >= 7) {
        return "ADVANCED";
    }
    return "INTERMEDIATE";
}

function normalizeDescriptionForEditor(product: Product): string {
    const raw = (product.about || product.description || "").trim();
    if (raw && !raw.toLowerCase().startsWith("seeded demo product")) {
        return raw;
    }
    return `${product.name} is a guided hands-on environment designed for real-world ${labelForProductType(product.product_type).toLowerCase()} operations and troubleshooting.`;
}

function parseStringArray(value: unknown): string[] {
    if (!Array.isArray(value)) {
        return [];
    }
    return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

function resolvedTechnicalSpecs(product: Product): string[] {
    const explicit = parseStringArray(product.technical_specs);
    if (explicit.length > 0) {
        return explicit;
    }
    const fromMetadata = parseStringArray(product.resource_metadata?.technical_specs);
    if (fromMetadata.length > 0) {
        return fromMetadata;
    }
    return TECHNICAL_SPECS_BY_TYPE[product.product_type] ?? TECHNICAL_SPECS_BY_TYPE.network_lab;
}

function resolvedLearningOutcomes(product: Product): string[] {
    const explicit = parseStringArray(product.learning_outcomes);
    if (explicit.length > 0) {
        return explicit;
    }
    const fromMetadata = parseStringArray(product.resource_metadata?.learning_outcomes);
    if (fromMetadata.length > 0) {
        return fromMetadata;
    }
    return LEARNING_OUTCOMES_BY_TYPE[product.product_type] ?? LEARNING_OUTCOMES_BY_TYPE.network_lab;
}

function resolvedImageUrl(product: Product): string {
    if (product.thumbnail_url?.trim()) {
        return product.thumbnail_url.trim();
    }
    if (product.thumbnail_image?.trim()) {
        return product.thumbnail_image.trim();
    }
    const metadataImageUrl = product.resource_metadata?.image_url;
    if (typeof metadataImageUrl === "string" && metadataImageUrl.trim()) {
        return metadataImageUrl.trim();
    }
    const metadataImage = product.resource_metadata?.image;
    if (typeof metadataImage === "string" && metadataImage.trim()) {
        return metadataImage.trim();
    }
    return "";
}

function resolvedPackageTotalPrice(product: Product): string {
    const fromMetadata = product.resource_metadata?.package_price_usd;
    const parsedMetadata = typeof fromMetadata === "number" || typeof fromMetadata === "string"
        ? Number.parseFloat(String(fromMetadata))
        : Number.NaN;
    if (Number.isFinite(parsedMetadata) && parsedMetadata > 0) {
        return toMoneyString(parsedMetadata);
    }

    const normalizedDuration = Math.max(1, product.default_duration_days || 1);
    const configuredPerDay = parseMoney(product.per_day_cost_usd || "0.00");
    return toMoneyString(configuredPerDay * normalizedDuration);
}

export default function AdminLabEditorPage() {
    const params = useParams<{ productId: string }>();
    const productId = typeof params?.productId === "string" ? params.productId : "";
    const queryClient = useQueryClient();

    const [feedback, setFeedback] = useState<string | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [styleHint, setStyleHint] = useState("");

    const [marketplaceStatus, setMarketplaceStatus] = useState<"LIVE" | "OFFLINE">("LIVE");
    const [isFeatured, setIsFeatured] = useState(false);
    const [displayLabel, setDisplayLabel] = useState("");
    const [skillLevel, setSkillLevel] = useState<(typeof SKILL_LEVEL_OPTIONS)[number] | string>("INTERMEDIATE");
    const [displayCategory, setDisplayCategory] = useState("");
    const [isNewCategory, setIsNewCategory] = useState(false);
    const [totalPriceUsd, setTotalPriceUsd] = useState("0.00");
    const [defaultDurationDays, setDefaultDurationDays] = useState(1);
    const [about, setAbout] = useState("");
    const [technicalSpecsText, setTechnicalSpecsText] = useState("");
    const [learningOutcomesText, setLearningOutcomesText] = useState("");
    const [thumbnailUrl, setThumbnailUrl] = useState("");

    const productQuery = useQuery({
        queryKey: ["admin", "labs", "product", productId],
        enabled: Boolean(productId),
        queryFn: async () => {
            const response = await api.get<Product>(`/api/v1/admin/products/${productId}`);
            return response.data;
        },
    });

    const productsCatalogQuery = useQuery({
        queryKey: ["admin", "labs", "categories"],
        queryFn: async () => {
            const response = await api.get<{ results: Product[] }>("/api/v1/admin/products", {
                params: { page: 1, per_page: 500 },
            });
            return response.data.results;
        },
    });

    const categoryOptions = useMemo(() => {
        const products = productsCatalogQuery.data ?? [];
        const unique = new Set<string>();
        for (const product of products) {
            const category = (product.display_category || "").trim();
            if (category) {
                unique.add(category);
                continue;
            }
            unique.add(labelForProductType(product.product_type));
        }
        if (displayCategory.trim()) {
            unique.add(displayCategory.trim());
        }
        return Array.from(unique).sort((a, b) => a.localeCompare(b));
    }, [displayCategory, productsCatalogQuery.data]);

    useEffect(() => {
        const product = productQuery.data;
        if (!product) {
            return;
        }
        setMarketplaceStatus(product.marketplace_status);
        setIsFeatured(Boolean(product.is_featured));
        setDisplayLabel((product.display_label || product.name || "").trim());
        const normalizedSkill = (product.skill_level || "").trim().toUpperCase();
        setSkillLevel(
            (SKILL_LEVEL_OPTIONS as readonly string[]).includes(normalizedSkill)
                ? normalizedSkill
                : estimateSkillLevel(product.max_duration_days)
        );
        const normalizedCategory = (product.display_category || labelForProductType(product.product_type) || "").trim();
        setDisplayCategory(normalizedCategory);
        setIsNewCategory(false);
        const normalizedDuration = Math.max(1, product.default_duration_days || 1);
        setTotalPriceUsd(resolvedPackageTotalPrice(product));
        setDefaultDurationDays(normalizedDuration);
        setAbout(normalizeDescriptionForEditor(product));
        setTechnicalSpecsText(listToText(resolvedTechnicalSpecs(product)));
        setLearningOutcomesText(listToText(resolvedLearningOutcomes(product)));
        setThumbnailUrl(resolvedImageUrl(product));
    }, [productQuery.data]);

    const saveMutation = useMutation({
        mutationFn: async (payload: ProductPatchPayload) => {
            const response = await api.patch<Product>(`/api/v1/admin/products/${productId}`, payload, {
                params: { mode: "draft" },
            });
            return response.data;
        },
        onSuccess: async () => {
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: ["admin", "labs", "inventory"] }),
                queryClient.invalidateQueries({ queryKey: ["admin", "labs", "product", productId] }),
                queryClient.invalidateQueries({ queryKey: ["marketplace", "products"] }),
                queryClient.invalidateQueries({ queryKey: ["marketplace", "product-detail", productId] }),
            ]);
        },
    });

    const publishMutation = useMutation({
        mutationFn: async () => {
            const response = await api.post<Product>(`/api/v1/admin/products/${productId}/publish`, {});
            return response.data;
        },
        onSuccess: async () => {
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: ["admin", "labs", "inventory"] }),
                queryClient.invalidateQueries({ queryKey: ["admin", "labs", "product", productId] }),
                queryClient.invalidateQueries({ queryKey: ["marketplace", "products"] }),
                queryClient.invalidateQueries({ queryKey: ["marketplace", "product-detail", productId] }),
            ]);
        },
    });

    const uploadMutation = useMutation({
        mutationFn: async (file: File) => {
            const formData = new FormData();
            formData.append("image", file);
            formData.append("focus_x", "50");
            formData.append("focus_y", "50");
            const response = await api.post<ProductImageResponse>(`/api/v1/admin/products/${productId}/image-upload`, formData, {
                headers: { "Content-Type": "multipart/form-data" },
            });
            return response.data;
        },
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ["admin", "labs", "product", productId] });
        },
    });

    const autoGenerateMutation = useMutation({
        mutationFn: async () => {
            const response = await api.post<ProductImageResponse>(
                `/api/v1/admin/products/${productId}/image-autogenerate`,
                { style_hint: styleHint }
            );
            return response.data;
        },
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ["admin", "labs", "product", productId] });
        },
    });

    const unlUploadMutation = useMutation({
        mutationFn: async (file: File) => {
            const formData = new FormData();
            formData.append("unl_file", file);
            const response = await api.post<ProductImageResponse>(`/api/v1/admin/products/${productId}/unl-upload`, formData, {
                headers: { "Content-Type": "multipart/form-data" },
            });
            return response.data;
        },
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ["admin", "labs", "product", productId] });
        },
    });

    const previewProduct = useMemo(() => {
        const base = productQuery.data;
        if (!base) {
            return null;
        }
        return {
            ...base,
            marketplace_status: marketplaceStatus,
            is_featured: isFeatured,
            display_label: displayLabel,
            skill_level: skillLevel,
            display_category: displayCategory,
            per_day_cost_usd: derivePerDayCost(totalPriceUsd, defaultDurationDays),
            default_duration_days: defaultDurationDays,
            about,
            technical_specs: textToList(technicalSpecsText),
            learning_outcomes: textToList(learningOutcomesText),
            thumbnail_url: thumbnailUrl,
        } as Product;
    }, [
        about,
        defaultDurationDays,
        displayCategory,
        displayLabel,
        learningOutcomesText,
        marketplaceStatus,
        isFeatured,
        productQuery.data,
        skillLevel,
        technicalSpecsText,
        totalPriceUsd,
        thumbnailUrl,
    ]);

    const computedPerDayCostUsd = useMemo(
        () => derivePerDayCost(totalPriceUsd, defaultDurationDays),
        [defaultDurationDays, totalPriceUsd]
    );

    const lifecycleTimeline = useMemo(
        () => productQuery.data?.marketplace_timeline ?? [],
        [productQuery.data?.marketplace_timeline]
    );

    async function saveChanges(): Promise<void> {
        setFeedback(null);
        setErrorMessage(null);

        if (defaultDurationDays < 1 || Number.isNaN(defaultDurationDays)) {
            setErrorMessage("Default duration must be at least 1 day.");
            return;
        }
        const normalizedTotalPriceUsd = toMoneyString(parseMoney(totalPriceUsd));
        if (parseMoney(normalizedTotalPriceUsd) <= 0) {
            setErrorMessage("Total lab price must be greater than 0.");
            return;
        }

        try {
            setTotalPriceUsd(normalizedTotalPriceUsd);
            await saveMutation.mutateAsync({
                marketplace_status: marketplaceStatus,
                is_featured: isFeatured,
                display_label: displayLabel,
                skill_level: skillLevel,
                display_category: displayCategory,
                per_day_cost_usd: derivePerDayCost(normalizedTotalPriceUsd, defaultDurationDays),
                default_duration_days: defaultDurationDays,
                about,
                technical_specs: textToList(technicalSpecsText),
                learning_outcomes: textToList(learningOutcomesText),
                thumbnail_url: thumbnailUrl,
                resource_metadata: {
                    ...(productQuery.data?.resource_metadata ?? {}),
                    package_price_usd: normalizedTotalPriceUsd,
                },
            });
            setFeedback("Draft saved. Publish to push changes to marketplace.");
        } catch (error) {
            setErrorMessage(getErrorMessage(error));
        }
    }

    async function publishChanges(): Promise<void> {
        setFeedback(null);
        setErrorMessage(null);
        try {
            await publishMutation.mutateAsync();
            setFeedback("Draft published to marketplace.");
        } catch (error) {
            setErrorMessage(getErrorMessage(error));
        }
    }

    async function onImageFileSelected(event: ChangeEvent<HTMLInputElement>): Promise<void> {
        const file = event.target.files?.[0];
        if (!file) {
            return;
        }
        setFeedback(null);
        setErrorMessage(null);
        try {
            await uploadMutation.mutateAsync(file);
            setFeedback("Image uploaded and optimized.");
        } catch (error) {
            setErrorMessage(getErrorMessage(error));
        } finally {
            event.target.value = "";
        }
    }

    async function autoGenerateImage(): Promise<void> {
        setFeedback(null);
        setErrorMessage(null);
        try {
            await autoGenerateMutation.mutateAsync();
            setFeedback("Generated and applied a new lab image.");
        } catch (error) {
            setErrorMessage(getErrorMessage(error));
        }
    }

    async function onUnlFileSelected(event: ChangeEvent<HTMLInputElement>): Promise<void> {
        const file = event.target.files?.[0];
        if (!file) {
            return;
        }
        setFeedback(null);
        setErrorMessage(null);
        try {
            await unlUploadMutation.mutateAsync(file);
            setFeedback("UNL file uploaded and lab_name updated.");
        } catch (error) {
            setErrorMessage(getErrorMessage(error));
        } finally {
            event.target.value = "";
        }
    }

    const busy = saveMutation.isPending
        || uploadMutation.isPending
        || autoGenerateMutation.isPending
        || unlUploadMutation.isPending
        || publishMutation.isPending;

    return (
        <DashboardLayout role="ADMIN">
            <div className="mx-auto grid w-full max-w-7xl gap-6 xl:grid-cols-[1.25fr_0.85fr]">
                <section className="space-y-5 rounded-2xl border border-gray-100 bg-white shadow-sm p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <p className="text-xs uppercase tracking-[0.12em] text-gray-400">Marketplace › Labs</p>
                            <h1 className="mt-1 text-2xl font-semibold text-gray-900">Lab Product Editor</h1>
                            {previewProduct?.has_unpublished_changes && (
                                <p className="mt-1 text-xs font-semibold uppercase tracking-[0.1em] text-amber-600">
                                    Unpublished Draft
                                </p>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                            <Link href="/admin/labs" className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 transition">
                                Back to Inventory
                            </Link>
                            <button
                                type="button"
                                onClick={saveChanges}
                                disabled={busy || productQuery.isLoading || !previewProduct}
                                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 transition disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                {saveMutation.isPending ? "Saving Draft..." : "Save Draft"}
                            </button>
                            <button
                                type="button"
                                onClick={publishChanges}
                                disabled={busy || productQuery.isLoading || !previewProduct || !previewProduct.has_unpublished_changes}
                                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 transition disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                {publishMutation.isPending ? "Publishing..." : "Publish"}
                            </button>
                        </div>
                    </div>

                    {feedback && (
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                            {feedback}
                        </div>
                    )}

                    {errorMessage && (
                        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                            {errorMessage}
                        </div>
                    )}

                    {productQuery.isLoading && (
                        <div className="rounded-lg border border-gray-100 bg-gray-50 px-3 py-3 text-sm text-gray-500">
                            <Loader2 size={14} className="mr-2 inline animate-spin" /> Loading lab editor...
                        </div>
                    )}

                    {previewProduct && (
                        <>
                            <div className="rounded-2xl border border-gray-100 bg-white shadow-sm p-4">
                                <h2 className="text-base font-semibold text-gray-900">General Information</h2>
                                <div className="mt-3 grid gap-3 md:grid-cols-2">
                                    <label className="space-y-1 text-sm text-gray-700">
                                        Product Label
                                        <input
                                            value={displayLabel}
                                            onChange={(event) => setDisplayLabel(event.target.value)}
                                            className="mt-1 h-10 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                        />
                                    </label>
                                    <label className="space-y-1 text-sm text-gray-700">
                                        Skill Level
                                        <select
                                            value={skillLevel}
                                            onChange={(event) => setSkillLevel(event.target.value.toUpperCase())}
                                            className="mt-1 h-10 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                        >
                                            {SKILL_LEVEL_OPTIONS.map((option) => (
                                                <option key={option} value={option}>{option}</option>
                                            ))}
                                        </select>
                                    </label>
                                    <label className="space-y-1 text-sm text-gray-700">
                                        Category
                                        <select
                                            value={isNewCategory ? "__NEW__" : displayCategory}
                                            onChange={(event) => {
                                                const value = event.target.value;
                                                if (value === "__NEW__") {
                                                    setIsNewCategory(true);
                                                    setDisplayCategory("");
                                                    return;
                                                }
                                                setIsNewCategory(false);
                                                setDisplayCategory(value);
                                            }}
                                            className="mt-1 h-10 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                        >
                                            {categoryOptions.map((option) => (
                                                <option key={option} value={option}>{option}</option>
                                            ))}
                                            <option value="__NEW__">+ CREATE NEW CATEGORY</option>
                                        </select>
                                        {isNewCategory && (
                                            <input
                                                value={displayCategory}
                                                onChange={(event) => setDisplayCategory(event.target.value)}
                                                placeholder="Enter new category"
                                                className="mt-1 h-10 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                            />
                                        )}
                                    </label>
                                    <label className="space-y-1 text-sm text-gray-700">
                                        Visibility Status
                                        <select
                                            value={marketplaceStatus}
                                            onChange={(event) => setMarketplaceStatus(event.target.value as "LIVE" | "OFFLINE")}
                                            className="mt-1 h-10 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                        >
                                            <option value="LIVE">LIVE</option>
                                            <option value="OFFLINE">OFFLINE</option>
                                        </select>
                                    </label>
                                    <label className="md:col-span-2 space-y-2 rounded-lg border border-gray-100 bg-gray-50 px-3 py-3 text-sm text-gray-700">
                                        <span className="text-sm font-semibold text-gray-900">Featured Lab</span>
                                        <span className="block text-xs text-gray-500">
                                            Enable to surface this lab in the Featured Labs section on marketplace.
                                        </span>
                                        <span className="mt-1 inline-flex items-center gap-2">
                                            <input
                                                type="checkbox"
                                                checked={isFeatured}
                                                onChange={(event) => setIsFeatured(event.target.checked)}
                                                className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                                            />
                                            <span className="text-sm font-medium text-gray-700">
                                                {isFeatured ? "Featured" : "Not featured"}
                                            </span>
                                        </span>
                                    </label>
                                </div>
                            </div>

                            <div className="rounded-2xl border border-gray-100 bg-white shadow-sm p-4">
                                <h2 className="text-base font-semibold text-gray-900">Pricing &amp; Logic</h2>
                                <div className="mt-3 grid gap-3 md:grid-cols-2">
                                    <label className="space-y-1 text-sm text-gray-700">
                                        Total Lab Price (USD)
                                        <input
                                            value={totalPriceUsd}
                                            onChange={(event) => setTotalPriceUsd(event.target.value)}
                                            className="mt-1 h-10 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                        />
                                    </label>
                                    <label className="space-y-1 text-sm text-gray-700">
                                        Default Duration (Days)
                                        <input
                                            type="number"
                                            min={1}
                                            value={defaultDurationDays}
                                            onChange={(event) => setDefaultDurationDays(Number.parseInt(event.target.value || "1", 10))}
                                            className="mt-1 h-10 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                        />
                                    </label>
                                </div>
                                <div className="mt-3 rounded-lg border border-gray-100 bg-gray-50 px-3 py-2">
                                    <p className="text-xs uppercase tracking-[0.1em] text-gray-400">Auto-calculated for Extensions</p>
                                    <p className="mt-1 text-sm font-semibold text-gray-900">{formatUsd(computedPerDayCostUsd)} per day</p>
                                    <p className="mt-1 text-xs text-gray-500">
                                        Computed from total package price ÷ default duration and used by extension checkout.
                                    </p>
                                </div>
                            </div>

                            <div className="rounded-2xl border border-gray-100 bg-white shadow-sm p-4">
                                <h2 className="text-base font-semibold text-gray-900">Content Blocks</h2>
                                <div className="mt-3 space-y-3">
                                    <label className="space-y-1 text-sm text-gray-700">
                                        About this Lab
                                        <textarea
                                            value={about}
                                            onChange={(event) => setAbout(event.target.value)}
                                            rows={4}
                                            className="mt-1 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                        />
                                    </label>
                                    <label className="space-y-1 text-sm text-gray-700">
                                        Technical Specs (one per line)
                                        <textarea
                                            value={technicalSpecsText}
                                            onChange={(event) => setTechnicalSpecsText(event.target.value)}
                                            rows={5}
                                            className="mt-1 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                        />
                                    </label>
                                    <label className="space-y-1 text-sm text-gray-700">
                                        What you will learn (one per line)
                                        <textarea
                                            value={learningOutcomesText}
                                            onChange={(event) => setLearningOutcomesText(event.target.value)}
                                            rows={5}
                                            className="mt-1 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                        />
                                    </label>
                                </div>
                            </div>

                            <div className="rounded-2xl border border-gray-100 bg-white shadow-sm p-4">
                                <h2 className="text-base font-semibold text-gray-900">Media Assets</h2>
                                <div className="mt-3 space-y-3">
                                    <label className="space-y-1 text-sm text-gray-700">
                                        External Image URL
                                        <input
                                            value={thumbnailUrl}
                                            onChange={(event) => setThumbnailUrl(event.target.value)}
                                            placeholder="https://..."
                                            className="mt-1 h-10 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                        />
                                    </label>

                                    <div className="grid gap-2 md:grid-cols-2">
                                        <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 transition">
                                            <UploadCloud size={14} />
                                            Upload Image
                                            <input type="file" accept="image/*" className="hidden" onChange={onImageFileSelected} />
                                        </label>

                                        <button
                                            type="button"
                                            onClick={autoGenerateImage}
                                            disabled={autoGenerateMutation.isPending}
                                            className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 transition disabled:cursor-not-allowed disabled:opacity-60"
                                        >
                                            {autoGenerateMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                                            Autogenerate
                                        </button>
                                    </div>

                                    <label className="space-y-1 text-sm text-gray-700">
                                        Autogenerate Style Hint
                                        <input
                                            value={styleHint}
                                            onChange={(event) => setStyleHint(event.target.value)}
                                            placeholder="enterprise data center, neon ambient, realistic"
                                            className="mt-1 h-10 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                        />
                                    </label>
                                </div>
                            </div>

                            <div className="rounded-2xl border border-gray-100 bg-white shadow-sm p-4">
                                <h2 className="text-base font-semibold text-gray-900">UNL Topology File</h2>
                                <p className="mt-1 text-sm text-gray-500">
                                    Upload the EVE-NG UNL topology file. The lab_name will be auto-updated from the filename.
                                </p>
                                <div className="mt-3 space-y-3">
                                    {productQuery.data?.unl_file && (
                                        <div className="rounded-lg border border-gray-100 bg-gray-50 px-3 py-2">
                                            <div className="flex items-center justify-between">
                                                <div className="flex flex-col">
                                                    <span className="text-sm font-semibold text-gray-900">Current File</span>
                                                    <span className="text-xs text-gray-500">{productQuery.data.lab_name}</span>
                                                </div>
                                                <a
                                                    href={productQuery.data.unl_file}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition"
                                                >
                                                    Download
                                                </a>
                                            </div>
                                        </div>
                                    )}

                                    <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 transition">
                                        <UploadCloud size={14} />
                                        Upload UNL File
                                        <input
                                            type="file"
                                            accept=".zip"
                                            className="hidden"
                                            onChange={onUnlFileSelected}
                                            disabled={unlUploadMutation.isPending}
                                        />
                                    </label>

                                    {unlUploadMutation.isPending && (
                                        <p className="text-sm text-gray-500">Uploading...</p>
                                    )}
                                </div>
                            </div>

                            <div className="rounded-2xl border border-gray-100 bg-white shadow-sm p-4">
                                <h2 className="text-base font-semibold text-gray-900">Lab Lifecycle Timeline</h2>
                                <p className="mt-1 text-sm text-gray-500">
                                    Tracks status changes and configuration updates such as price and duration updates.
                                </p>
                                <div className="mt-3 space-y-3">
                                    {lifecycleTimeline.length === 0 && (
                                        <p className="text-sm text-gray-400">No lifecycle events found for this lab yet.</p>
                                    )}
                                    {lifecycleTimeline.map((entry) => (
                                        <div key={entry.id} className="rounded-lg border border-gray-100 bg-gray-50 px-3 py-2">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <p className="text-sm font-semibold text-gray-900">{timelineTitle(entry)}</p>
                                                <span
                                                    className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.1em] ${
                                                        entry.to_status === "LIVE"
                                                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                                            : "border-amber-200 bg-amber-50 text-amber-700"
                                                    }`}
                                                >
                                                    {entry.to_status}
                                                </span>
                                            </div>
                                            <p className="mt-1 text-xs text-gray-400">{new Date(entry.occurred_at).toLocaleString()}</p>
                                            {(entry.actor_email || entry.note) && (
                                                <p className="mt-1 text-xs text-gray-500">
                                                    {entry.actor_email ? `By ${entry.actor_email}` : "System"}
                                                    {entry.note ? ` · ${entry.note}` : ""}
                                                </p>
                                            )}
                                            {entry.changes.length > 0 && (
                                                <div className="mt-2 space-y-1 rounded-lg border border-gray-100 bg-white px-2.5 py-2 text-xs text-gray-700">
                                                    {entry.changes.map((change) => (
                                                        <p key={`${entry.id}-${change.field}`}>
                                                            {change.label}: {change.from_value} {"->"} {change.to_value}
                                                        </p>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </>
                    )}
                </section>

                <aside className="space-y-4 rounded-2xl border border-gray-100 bg-white shadow-sm p-5 xl:sticky xl:top-24 xl:self-start">
                    <h2 className="text-base font-semibold text-gray-900">Marketplace Preview</h2>
                    {!previewProduct && (
                        <p className="text-sm text-gray-400">Load a product to preview.</p>
                    )}
                    {previewProduct && (
                        <article className="overflow-hidden rounded-xl border border-gray-100 bg-gray-50">
                            <div
                                className="h-44 bg-cover bg-center"
                                style={{
                                    backgroundImage: `linear-gradient(180deg, rgba(8,16,34,0.25) 0%, rgba(8,16,34,0.75) 100%), url('${pickImage(previewProduct, 0)}')`,
                                }}
                            />
                            <div className="space-y-3 p-4">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-gray-700">
                                        {(previewProduct.display_label || labelForProductType(previewProduct.product_type)).toUpperCase()}
                                    </span>
                                    <span
                                        className={`rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] ${
                                            previewProduct.marketplace_status === "OFFLINE"
                                                ? "border border-amber-200 bg-amber-50 text-amber-700"
                                                : "border border-emerald-200 bg-emerald-50 text-emerald-700"
                                        }`}
                                    >
                                        {previewProduct.marketplace_status}
                                    </span>
                                </div>
                                <p className="text-sm text-indigo-600">
                                    {previewProduct.display_category || labelForProductType(previewProduct.product_type)}
                                </p>
                                <h3 className="text-2xl font-semibold leading-tight text-gray-900">{previewProduct.name}</h3>
                                <p className="text-sm text-gray-500">
                                    {previewProduct.about || previewProduct.description || "No description added yet."}
                                </p>
                                <div className="rounded-lg border border-gray-100 bg-white p-3">
                                    <p className="text-xs uppercase tracking-[0.12em] text-gray-400">Package Price</p>
                                    <p className="mt-1 text-2xl font-bold text-gray-900">
                                        {formatUsd(totalPriceUsd)}
                                    </p>
                                    <p className="text-xs text-gray-500">
                                        {formatUsd(computedPerDayCostUsd)} per day (auto) · default {previewProduct.default_duration_days} day(s)
                                    </p>
                                </div>
                            </div>
                        </article>
                    )}
                </aside>
            </div>
        </DashboardLayout>
    );
}
