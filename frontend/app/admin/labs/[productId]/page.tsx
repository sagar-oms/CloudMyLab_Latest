"use client";

import Link from "next/link";
import { ChangeEvent, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Sparkles, UploadCloud } from "lucide-react";
import api from "@/lib/api";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { Product, parsePackagePrice, pickImage, labelForProductType } from "@/lib/marketplace";

interface ProductPatchPayload {
    marketplace_status: "LIVE" | "OFFLINE";
    display_label: string;
    skill_level: string;
    display_category: string;
    per_day_cost_usd: string;
    default_duration_days: number;
    about: string;
    technical_specs: string[];
    learning_outcomes: string[];
    thumbnail_url: string;
}

interface ProductImageResponse extends Product {}
interface ProductRevision {
    id: string;
    action: "PUBLISH" | "ROLLBACK";
    note: string;
    actor_email: string;
    created_at: string;
}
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

export default function AdminLabEditorPage() {
    const params = useParams<{ productId: string }>();
    const productId = typeof params?.productId === "string" ? params.productId : "";
    const queryClient = useQueryClient();

    const [feedback, setFeedback] = useState<string | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [styleHint, setStyleHint] = useState("");
    const [selectedRevisionId, setSelectedRevisionId] = useState("");

    const [marketplaceStatus, setMarketplaceStatus] = useState<"LIVE" | "OFFLINE">("LIVE");
    const [displayLabel, setDisplayLabel] = useState("");
    const [skillLevel, setSkillLevel] = useState<(typeof SKILL_LEVEL_OPTIONS)[number] | string>("INTERMEDIATE");
    const [displayCategory, setDisplayCategory] = useState("");
    const [isNewCategory, setIsNewCategory] = useState(false);
    const [perDayCostUsd, setPerDayCostUsd] = useState("0.00");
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

    const revisionsQuery = useQuery({
        queryKey: ["admin", "labs", "revisions", productId],
        enabled: Boolean(productId),
        queryFn: async () => {
            const response = await api.get<{ results: ProductRevision[] }>(`/api/v1/admin/products/${productId}/revisions`);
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
        setPerDayCostUsd(product.per_day_cost_usd || "0.00");
        setDefaultDurationDays(product.default_duration_days || 1);
        setAbout(normalizeDescriptionForEditor(product));
        setTechnicalSpecsText(listToText(resolvedTechnicalSpecs(product)));
        setLearningOutcomesText(listToText(resolvedLearningOutcomes(product)));
        setThumbnailUrl(resolvedImageUrl(product));
    }, [productQuery.data]);

    useEffect(() => {
        const revisions = revisionsQuery.data ?? [];
        if (revisions.length === 0) {
            setSelectedRevisionId("");
            return;
        }
        if (!selectedRevisionId || !revisions.some((revision) => revision.id === selectedRevisionId)) {
            setSelectedRevisionId(revisions[0].id);
        }
    }, [revisionsQuery.data, selectedRevisionId]);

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
                queryClient.invalidateQueries({ queryKey: ["admin", "labs", "revisions", productId] }),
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
                queryClient.invalidateQueries({ queryKey: ["admin", "labs", "revisions", productId] }),
                queryClient.invalidateQueries({ queryKey: ["marketplace", "products"] }),
                queryClient.invalidateQueries({ queryKey: ["marketplace", "product-detail", productId] }),
            ]);
        },
    });

    const rollbackMutation = useMutation({
        mutationFn: async (revisionId: string) => {
            const response = await api.post<Product>(`/api/v1/admin/products/${productId}/rollback`, {
                revision_id: revisionId,
            });
            return response.data;
        },
        onSuccess: async () => {
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: ["admin", "labs", "inventory"] }),
                queryClient.invalidateQueries({ queryKey: ["admin", "labs", "product", productId] }),
                queryClient.invalidateQueries({ queryKey: ["admin", "labs", "revisions", productId] }),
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

    const previewProduct = useMemo(() => {
        const base = productQuery.data;
        if (!base) {
            return null;
        }
        return {
            ...base,
            marketplace_status: marketplaceStatus,
            display_label: displayLabel,
            skill_level: skillLevel,
            display_category: displayCategory,
            per_day_cost_usd: perDayCostUsd,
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
        perDayCostUsd,
        productQuery.data,
        skillLevel,
        technicalSpecsText,
        thumbnailUrl,
    ]);

    async function saveChanges(): Promise<void> {
        setFeedback(null);
        setErrorMessage(null);

        try {
            await saveMutation.mutateAsync({
                marketplace_status: marketplaceStatus,
                display_label: displayLabel,
                skill_level: skillLevel,
                display_category: displayCategory,
                per_day_cost_usd: perDayCostUsd,
                default_duration_days: defaultDurationDays,
                about,
                technical_specs: textToList(technicalSpecsText),
                learning_outcomes: textToList(learningOutcomesText),
                thumbnail_url: thumbnailUrl,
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

    async function rollbackToRevision(): Promise<void> {
        if (!selectedRevisionId) {
            setErrorMessage("Select a revision first.");
            return;
        }
        setFeedback(null);
        setErrorMessage(null);
        try {
            await rollbackMutation.mutateAsync(selectedRevisionId);
            setFeedback("Product rolled back to selected revision.");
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

    const busy = saveMutation.isPending
        || uploadMutation.isPending
        || autoGenerateMutation.isPending
        || publishMutation.isPending
        || rollbackMutation.isPending;

    return (
        <DashboardLayout role="ADMIN">
            <div className="mx-auto grid w-full max-w-7xl gap-6 xl:grid-cols-[1.25fr_0.85fr]">
                <section className="space-y-5 rounded-2xl border border-[#1f3158] bg-[#0c1836] p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Marketplace › Labs</p>
                            <h1 className="mt-1 text-3xl font-semibold text-slate-100">Lab Product Editor</h1>
                            {previewProduct?.has_unpublished_changes && (
                                <p className="mt-1 text-xs font-semibold uppercase tracking-[0.1em] text-amber-300">
                                    Unpublished Draft
                                </p>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                            <Link href="/admin/labs" className="rounded-xl border border-[#2f5ca8] bg-[#122c5d] px-3 py-2 text-sm font-semibold text-slate-100">
                                Back to Inventory
                            </Link>
                            <button
                                type="button"
                                onClick={saveChanges}
                                disabled={busy || productQuery.isLoading || !previewProduct}
                                className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-[#042014] disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                {saveMutation.isPending ? "Saving Draft..." : "Save Draft"}
                            </button>
                            <button
                                type="button"
                                onClick={publishChanges}
                                disabled={busy || productQuery.isLoading || !previewProduct || !previewProduct.has_unpublished_changes}
                                className="rounded-xl border border-[#2f5ca8] bg-[#123d79] px-4 py-2 text-sm font-semibold text-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                {publishMutation.isPending ? "Publishing..." : "Publish"}
                            </button>
                        </div>
                    </div>

                    {feedback && (
                        <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 px-3 py-2 text-sm text-emerald-200">
                            {feedback}
                        </div>
                    )}

                    {errorMessage && (
                        <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-sm text-rose-200">
                            {errorMessage}
                        </div>
                    )}

                    {productQuery.isLoading && (
                        <div className="rounded-xl border border-[#2b416d] bg-[#102041] px-3 py-3 text-sm text-slate-300">
                            <Loader2 size={14} className="mr-2 inline animate-spin" /> Loading lab editor...
                        </div>
                    )}

                    {previewProduct && (
                        <>
                            <div className="rounded-2xl border border-[#203864] bg-[#0b1834] p-4">
                                <h2 className="text-xl font-semibold text-slate-100">General Information</h2>
                                <div className="mt-3 grid gap-3 md:grid-cols-2">
                                    <label className="space-y-1 text-sm text-slate-300">
                                        Product Label
                                        <input
                                            value={displayLabel}
                                            onChange={(event) => setDisplayLabel(event.target.value)}
                                            className="h-11 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100"
                                        />
                                    </label>
                                    <label className="space-y-1 text-sm text-slate-300">
                                        Skill Level
                                        <select
                                            value={skillLevel}
                                            onChange={(event) => setSkillLevel(event.target.value.toUpperCase())}
                                            className="h-11 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm font-semibold tracking-[0.04em] text-slate-100"
                                        >
                                            {SKILL_LEVEL_OPTIONS.map((option) => (
                                                <option key={option} value={option}>{option}</option>
                                            ))}
                                        </select>
                                    </label>
                                    <label className="space-y-1 text-sm text-slate-300">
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
                                            className="h-11 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100"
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
                                                className="h-11 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100"
                                            />
                                        )}
                                    </label>
                                    <label className="space-y-1 text-sm text-slate-300">
                                        Visibility Status
                                        <select
                                            value={marketplaceStatus}
                                            onChange={(event) => setMarketplaceStatus(event.target.value as "LIVE" | "OFFLINE")}
                                            className="h-11 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100"
                                        >
                                            <option value="LIVE">LIVE</option>
                                            <option value="OFFLINE">OFFLINE</option>
                                        </select>
                                    </label>
                                </div>
                            </div>

                            <div className="rounded-2xl border border-[#203864] bg-[#0b1834] p-4">
                                <h2 className="text-xl font-semibold text-slate-100">Pricing & Logic</h2>
                                <div className="mt-3 grid gap-3 md:grid-cols-2">
                                    <label className="space-y-1 text-sm text-slate-300">
                                        Price per Day (USD)
                                        <input
                                            value={perDayCostUsd}
                                            onChange={(event) => setPerDayCostUsd(event.target.value)}
                                            className="h-11 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100"
                                        />
                                    </label>
                                    <label className="space-y-1 text-sm text-slate-300">
                                        Default Duration (Days)
                                        <input
                                            type="number"
                                            min={1}
                                            value={defaultDurationDays}
                                            onChange={(event) => setDefaultDurationDays(Number.parseInt(event.target.value || "1", 10))}
                                            className="h-11 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100"
                                        />
                                    </label>
                                </div>
                            </div>

                            <div className="rounded-2xl border border-[#203864] bg-[#0b1834] p-4">
                                <h2 className="text-xl font-semibold text-slate-100">Revision History</h2>
                                <div className="mt-3 space-y-3">
                                    <div className="grid gap-3 md:grid-cols-[1fr_auto]">
                                        <label className="space-y-1 text-sm text-slate-300">
                                            Select Revision
                                            <select
                                                value={selectedRevisionId}
                                                onChange={(event) => setSelectedRevisionId(event.target.value)}
                                                className="h-11 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100"
                                            >
                                                {(revisionsQuery.data ?? []).map((revision) => (
                                                    <option key={revision.id} value={revision.id}>
                                                        {new Date(revision.created_at).toLocaleString()} · {revision.action}
                                                    </option>
                                                ))}
                                            </select>
                                        </label>
                                        <button
                                            type="button"
                                            onClick={rollbackToRevision}
                                            disabled={busy || !selectedRevisionId}
                                            className="self-end rounded-xl border border-[#5a6f99] bg-[#102041] px-4 py-2 text-sm font-semibold text-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
                                        >
                                            {rollbackMutation.isPending ? "Rolling Back..." : "Rollback"}
                                        </button>
                                    </div>
                                    {(revisionsQuery.data ?? []).length === 0 && (
                                        <p className="text-sm text-slate-400">No publish/rollback revisions yet.</p>
                                    )}
                                    {(revisionsQuery.data ?? []).slice(0, 5).map((revision) => (
                                        <div key={revision.id} className="rounded-xl border border-[#2c426e] bg-[#101e3b] px-3 py-2 text-xs text-slate-300">
                                            <p className="font-semibold text-slate-100">
                                                {revision.action} · {new Date(revision.created_at).toLocaleString()}
                                            </p>
                                            {revision.note && <p className="mt-1 text-slate-400">{revision.note}</p>}
                                            {revision.actor_email && <p className="mt-1 text-slate-500">By: {revision.actor_email}</p>}
                                        </div>
                                    ))}
                                </div>
                            </div>

                            <div className="rounded-2xl border border-[#203864] bg-[#0b1834] p-4">
                                <h2 className="text-xl font-semibold text-slate-100">Content Blocks</h2>
                                <div className="mt-3 space-y-3">
                                    <label className="space-y-1 text-sm text-slate-300">
                                        About this Lab
                                        <textarea
                                            value={about}
                                            onChange={(event) => setAbout(event.target.value)}
                                            rows={4}
                                            className="w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 py-2 text-sm text-slate-100"
                                        />
                                    </label>
                                    <label className="space-y-1 text-sm text-slate-300">
                                        Technical Specs (one per line)
                                        <textarea
                                            value={technicalSpecsText}
                                            onChange={(event) => setTechnicalSpecsText(event.target.value)}
                                            rows={5}
                                            className="w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 py-2 text-sm text-slate-100"
                                        />
                                    </label>
                                    <label className="space-y-1 text-sm text-slate-300">
                                        What you will learn (one per line)
                                        <textarea
                                            value={learningOutcomesText}
                                            onChange={(event) => setLearningOutcomesText(event.target.value)}
                                            rows={5}
                                            className="w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 py-2 text-sm text-slate-100"
                                        />
                                    </label>
                                </div>
                            </div>

                            <div className="rounded-2xl border border-[#203864] bg-[#0b1834] p-4">
                                <h2 className="text-xl font-semibold text-slate-100">Media Assets</h2>
                                <div className="mt-3 space-y-3">
                                    <label className="space-y-1 text-sm text-slate-300">
                                        External Image URL
                                        <input
                                            value={thumbnailUrl}
                                            onChange={(event) => setThumbnailUrl(event.target.value)}
                                            placeholder="https://..."
                                            className="h-11 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100"
                                        />
                                    </label>

                                    <div className="grid gap-2 md:grid-cols-2">
                                        <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 py-2 text-sm font-semibold text-slate-100 hover:border-[#4c6fb3]">
                                            <UploadCloud size={14} />
                                            Upload Image
                                            <input type="file" accept="image/*" className="hidden" onChange={onImageFileSelected} />
                                        </label>

                                        <button
                                            type="button"
                                            onClick={autoGenerateImage}
                                            disabled={autoGenerateMutation.isPending}
                                            className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 py-2 text-sm font-semibold text-slate-100 hover:border-[#4c6fb3] disabled:cursor-not-allowed disabled:opacity-60"
                                        >
                                            {autoGenerateMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                                            Autogenerate
                                        </button>
                                    </div>

                                    <label className="space-y-1 text-sm text-slate-300">
                                        Autogenerate Style Hint
                                        <input
                                            value={styleHint}
                                            onChange={(event) => setStyleHint(event.target.value)}
                                            placeholder="enterprise data center, neon ambient, realistic"
                                            className="h-11 w-full rounded-xl border border-[#2c426e] bg-[#111f3d] px-3 text-sm text-slate-100"
                                        />
                                    </label>
                                </div>
                            </div>
                        </>
                    )}
                </section>

                <aside className="space-y-4 rounded-2xl border border-[#1f3158] bg-[#0c1836] p-5 xl:sticky xl:top-24 xl:self-start">
                    <h2 className="text-xl font-semibold text-slate-100">Marketplace Preview</h2>
                    {!previewProduct && (
                        <p className="text-sm text-slate-400">Load a product to preview.</p>
                    )}
                    {previewProduct && (
                        <article className="overflow-hidden rounded-2xl border border-[#203864] bg-[#0b1834]">
                            <div
                                className="h-44 bg-cover bg-center"
                                style={{
                                    backgroundImage: `linear-gradient(180deg, rgba(8,16,34,0.25) 0%, rgba(8,16,34,0.75) 100%), url('${pickImage(previewProduct, 0)}')`,
                                }}
                            />
                            <div className="space-y-3 p-4">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="rounded-full bg-[#0e223f] px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-200">
                                        {(previewProduct.display_label || labelForProductType(previewProduct.product_type)).toUpperCase()}
                                    </span>
                                    <span
                                        className={`rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] ${
                                            previewProduct.marketplace_status === "OFFLINE"
                                                ? "border border-amber-400/50 bg-amber-950/70 text-amber-200"
                                                : "border border-emerald-500/40 bg-emerald-950/30 text-emerald-200"
                                        }`}
                                    >
                                        {previewProduct.marketplace_status}
                                    </span>
                                </div>
                                <p className="text-sm text-emerald-300">
                                    {previewProduct.display_category || labelForProductType(previewProduct.product_type)}
                                </p>
                                <h3 className="text-3xl font-semibold leading-tight text-slate-100">{previewProduct.name}</h3>
                                <p className="text-sm text-slate-300">
                                    {previewProduct.about || previewProduct.description || "No description added yet."}
                                </p>
                                <div className="rounded-xl border border-[#2b416d] bg-[#102041] p-3">
                                    <p className="text-xs uppercase tracking-[0.12em] text-slate-500">Package Price</p>
                                    <p className="mt-1 text-2xl font-bold text-slate-100">
                                        {parsePackagePrice(previewProduct.per_day_cost_usd, previewProduct.default_duration_days)}
                                    </p>
                                    <p className="text-xs text-slate-400">
                                        ${Number.parseFloat(previewProduct.per_day_cost_usd || "0").toFixed(2)} per day · min. {previewProduct.default_duration_days} day(s)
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
