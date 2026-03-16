"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, RefreshCcw, Save, Trash2, X } from "lucide-react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import {
    AdminCloudFlavor,
    AdminCloudFlavorCreatePayload,
    AdminCloudFamily,
    AdminCloudFamilyCreatePayload,
    AdminCloudPlan,
    AdminCloudPlanCreatePayload,
    CloudBillingInterval,
    createAdminCloudFlavor,
    createAdminCloudFamily,
    createAdminCloudPlan,
    deleteAdminCloudPlan,
    fetchAdminCloudFlavors,
    fetchAdminCloudFamilies,
    fetchAdminCloudPlans,
    updateAdminCloudFlavor,
    updateAdminCloudFamily,
    updateAdminCloudPlan,
} from "@/lib/cloudInstances";
import { extractApiErrorMessage } from "@/lib/marketplace";
import { cn } from "@/lib/utils";

const DEFAULT_FLAVOR_OPTIONS: Array<{ value: string; label: string }> = [
    { value: "small", label: "Small" },
    { value: "medium", label: "Medium" },
    { value: "large", label: "Large" },
];

const BILLING_OPTIONS: Array<{ value: CloudBillingInterval; label: string }> = [
    { value: "weekly", label: "Weekly" },
    { value: "monthly", label: "Monthly" },
    { value: "quarterly", label: "Quarterly" },
    { value: "yearly", label: "Yearly" },
];

interface FamilyFormState {
    code: string;
    display_name: string;
    description: string;
    is_active: boolean;
}

interface FlavorFormState {
    code: string;
    display_name: string;
    description: string;
    sort_order: string;
    vcpu: string;
    memory_gb: string;
    storage_gb: string;
    is_active: boolean;
}

interface PlanFormState {
    family: string;
    size: string;
    billing_interval: CloudBillingInterval;
    display_name: string;
    description: string;
    price_usd: string;
    currency: string;
    stripe_price_id: string;
    vcpu: string;
    memory_gb: string;
    storage_gb: string;
    is_active: boolean;
}

const DEFAULT_FAMILY_FORM: FamilyFormState = {
    code: "",
    display_name: "",
    description: "",
    is_active: true,
};

const DEFAULT_FLAVOR_FORM: FlavorFormState = {
    code: "",
    display_name: "",
    description: "",
    sort_order: "100",
    vcpu: "8",
    memory_gb: "16",
    storage_gb: "80",
    is_active: true,
};

const DEFAULT_PLAN_FORM: PlanFormState = {
    family: "",
    size: "small",
    billing_interval: "monthly",
    display_name: "",
    description: "",
    price_usd: "",
    currency: "USD",
    stripe_price_id: "",
    vcpu: "8",
    memory_gb: "16",
    storage_gb: "80",
    is_active: true,
};

function toFamilyPayload(input: FamilyFormState): AdminCloudFamilyCreatePayload {
    const normalizedCode = normalizeFamilyCode(input.code);
    const fallbackLabel = familyCodeLabel(normalizedCode);
    return {
        code: normalizedCode,
        display_name: input.display_name.trim() || fallbackLabel,
        description: input.description.trim(),
        is_active: input.is_active,
    };
}

function toPlanPayload(input: PlanFormState): AdminCloudPlanCreatePayload {
    return {
        family: input.family,
        size: input.size,
        billing_interval: input.billing_interval,
        display_name: input.display_name.trim(),
        description: input.description.trim(),
        price_usd: input.price_usd.trim(),
        currency: input.currency.trim().toUpperCase(),
        stripe_price_id: input.stripe_price_id.trim() || null,
        vcpu: Number.parseInt(input.vcpu, 10),
        memory_gb: Number.parseInt(input.memory_gb, 10),
        storage_gb: Number.parseInt(input.storage_gb, 10),
        is_active: input.is_active,
    };
}

function toFlavorPayload(input: FlavorFormState): AdminCloudFlavorCreatePayload {
    const normalizedCode = normalizeFlavorCode(input.code);
    return {
        code: normalizedCode,
        display_name: input.display_name.trim() || familyCodeLabel(normalizedCode),
        description: input.description.trim(),
        sort_order: Number.parseInt(input.sort_order, 10) || 100,
        vcpu: Number.parseInt(input.vcpu, 10) || 8,
        memory_gb: Number.parseInt(input.memory_gb, 10) || 16,
        storage_gb: Number.parseInt(input.storage_gb, 10) || 80,
        is_active: input.is_active,
    };
}

function isValidPlanForm(input: PlanFormState): boolean {
    if (!input.family || !input.size.trim() || !input.price_usd.trim() || !input.currency.trim()) {
        return false;
    }

    const vcpu = Number.parseInt(input.vcpu, 10);
    const memory = Number.parseInt(input.memory_gb, 10);
    const storage = Number.parseInt(input.storage_gb, 10);
    const price = Number.parseFloat(input.price_usd);

    return Number.isFinite(vcpu) && vcpu > 0
        && Number.isFinite(memory) && memory > 0
        && Number.isFinite(storage) && storage > 0
        && Number.isFinite(price) && price >= 0;
}

function familyCodeLabel(value: string): string {
    const cleaned = value.trim();
    if (!cleaned) {
        return "";
    }
    return cleaned
        .replace(/[_-]+/g, " ")
        .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function normalizeFamilyCode(value: string): string {
    return value.trim().toLowerCase().replace(/\s+/g, "_");
}

function normalizeFlavorCode(value: string): string {
    return value.trim().toLowerCase().replace(/\s+/g, "_");
}

function intervalLabel(value: CloudBillingInterval): string {
    return value.charAt(0).toUpperCase() + value.slice(1);
}

function defaultPlanDisplayName(
    familyName: string,
    flavorName: string,
    billingInterval: CloudBillingInterval
): string {
    return `${familyName} ${flavorName} ${intervalLabel(billingInterval)}`;
}

function defaultPlanDescription(
    familyName: string,
    flavorName: string,
    billingInterval: CloudBillingInterval
): string {
    return `${familyName} ${flavorName} plan billed ${billingInterval}.`;
}

function planToForm(plan: AdminCloudPlan): PlanFormState {
    return {
        family: plan.family,
        size: plan.size,
        billing_interval: plan.billing_interval,
        display_name: plan.display_name,
        description: plan.description,
        price_usd: plan.price_usd,
        currency: plan.currency,
        stripe_price_id: plan.stripe_price_id ?? "",
        vcpu: String(plan.vcpu),
        memory_gb: String(plan.memory_gb),
        storage_gb: String(plan.storage_gb),
        is_active: plan.is_active,
    };
}

export default function AdminCloudInstancesInventoryPage() {
    const queryClient = useQueryClient();
    const [message, setMessage] = useState<string | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const [newFamily, setNewFamily] = useState<FamilyFormState>(DEFAULT_FAMILY_FORM);
    const [editingFamilyId, setEditingFamilyId] = useState<string | null>(null);
    const [editingFamily, setEditingFamily] = useState<FamilyFormState>(DEFAULT_FAMILY_FORM);

    const [newFlavor, setNewFlavor] = useState<FlavorFormState>(DEFAULT_FLAVOR_FORM);
    const [editingFlavorId, setEditingFlavorId] = useState<string | null>(null);
    const [editingFlavor, setEditingFlavor] = useState<FlavorFormState>(DEFAULT_FLAVOR_FORM);

    const [newPlan, setNewPlan] = useState<PlanFormState>(DEFAULT_PLAN_FORM);
    const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
    const [editingPlan, setEditingPlan] = useState<PlanFormState>(DEFAULT_PLAN_FORM);
    const [planFilterFamily, setPlanFilterFamily] = useState<string>("all");
    const [planFilterSize, setPlanFilterSize] = useState<string>("all");
    const [planFilterBilling, setPlanFilterBilling] = useState<CloudBillingInterval | "all">("all");

    const flavorsQuery = useQuery({
        queryKey: ["admin", "cloud-instances", "flavors"],
        queryFn: fetchAdminCloudFlavors,
    });

    const familiesQuery = useQuery({
        queryKey: ["admin", "cloud-instances", "families"],
        queryFn: fetchAdminCloudFamilies,
    });

    const plansQuery = useQuery({
        queryKey: ["admin", "cloud-instances", "plans"],
        queryFn: fetchAdminCloudPlans,
    });

    useEffect(() => {
        if (!newPlan.family && familiesQuery.data && familiesQuery.data.length > 0) {
            setNewPlan((previous) => ({ ...previous, family: familiesQuery.data[0].id }));
        }
    }, [familiesQuery.data, newPlan.family]);

    const flavorOptions = useMemo(() => {
        if (!flavorsQuery.data || flavorsQuery.data.length === 0) {
            return DEFAULT_FLAVOR_OPTIONS;
        }
        return flavorsQuery.data
            .slice()
            .sort((left, right) => left.sort_order - right.sort_order || left.display_name.localeCompare(right.display_name))
            .map((flavor) => ({
                value: flavor.code,
                label: flavor.display_name || familyCodeLabel(flavor.code),
            }));
    }, [flavorsQuery.data]);

    useEffect(() => {
        if (!flavorOptions.some((flavor) => flavor.value === newPlan.size)) {
            setNewPlan((previous) => ({ ...previous, size: flavorOptions[0]?.value ?? "small" }));
        }
    }, [flavorOptions, newPlan.size]);

    const createFamilyMutation = useMutation({
        mutationFn: createAdminCloudFamily,
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ["admin", "cloud-instances", "families"] });
        },
    });

    const updateFamilyMutation = useMutation({
        mutationFn: ({ familyId, payload }: { familyId: string; payload: Partial<AdminCloudFamilyCreatePayload> }) => (
            updateAdminCloudFamily(familyId, payload)
        ),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ["admin", "cloud-instances", "families"] });
            await queryClient.invalidateQueries({ queryKey: ["admin", "cloud-instances", "plans"] });
        },
    });

    const createFlavorMutation = useMutation({
        mutationFn: createAdminCloudFlavor,
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ["admin", "cloud-instances", "flavors"] });
        },
    });

    const updateFlavorMutation = useMutation({
        mutationFn: ({ flavorId, payload }: { flavorId: string; payload: Partial<AdminCloudFlavorCreatePayload> }) => (
            updateAdminCloudFlavor(flavorId, payload)
        ),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ["admin", "cloud-instances", "flavors"] });
            await queryClient.invalidateQueries({ queryKey: ["admin", "cloud-instances", "plans"] });
        },
    });

    const createPlanMutation = useMutation({
        mutationFn: createAdminCloudPlan,
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ["admin", "cloud-instances", "plans"] });
        },
    });

    const updatePlanMutation = useMutation({
        mutationFn: ({ planId, payload }: { planId: string; payload: Partial<AdminCloudPlanCreatePayload> }) => (
            updateAdminCloudPlan(planId, payload)
        ),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ["admin", "cloud-instances", "plans"] });
        },
    });

    const deletePlanMutation = useMutation({
        mutationFn: deleteAdminCloudPlan,
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ["admin", "cloud-instances", "plans"] });
        },
    });

    const flavors = useMemo(() => flavorsQuery.data ?? [], [flavorsQuery.data]);
    const flavorsByCode = useMemo(() => {
        const mapper = new Map<string, AdminCloudFlavor>();
        flavors.forEach((flavor) => mapper.set(flavor.code, flavor));
        return mapper;
    }, [flavors]);

    const families = useMemo(() => familiesQuery.data ?? [], [familiesQuery.data]);
    const plans = useMemo(() => plansQuery.data ?? [], [plansQuery.data]);

    const familyById = useMemo(() => {
        const mapper = new Map<string, AdminCloudFamily>();
        families.forEach((family) => mapper.set(family.id, family));
        return mapper;
    }, [families]);

    const stats = useMemo(() => {
        const activeFlavors = flavors.filter((flavor) => flavor.is_active).length;
        const activeFamilies = families.filter((family) => family.is_active).length;
        const activePlans = plans.filter((plan) => plan.is_active).length;

        return {
            totalFlavors: flavors.length,
            totalFamilies: families.length,
            totalPlans: plans.length,
            activeFlavors,
            inactiveFlavors: flavors.length - activeFlavors,
            activeFamilies,
            inactiveFamilies: families.length - activeFamilies,
            activePlans,
            inactivePlans: plans.length - activePlans,
        };
    }, [flavors, families, plans]);

    useEffect(() => {
        const selectedFlavor = flavorsByCode.get(newPlan.size);
        if (!selectedFlavor) {
            return;
        }
        setNewPlan((previous) => {
            const nextVcpu = String(selectedFlavor.vcpu);
            const nextMemory = String(selectedFlavor.memory_gb);
            const nextStorage = String(selectedFlavor.storage_gb);
            if (previous.vcpu === nextVcpu && previous.memory_gb === nextMemory && previous.storage_gb === nextStorage) {
                return previous;
            }
            return {
                ...previous,
                vcpu: nextVcpu,
                memory_gb: nextMemory,
                storage_gb: nextStorage,
            };
        });
    }, [flavorsByCode, newPlan.size]);

    const filteredPlans = useMemo(() => (
        plans.filter((plan) => {
            if (planFilterFamily !== "all" && plan.family !== planFilterFamily) {
                return false;
            }
            if (planFilterSize !== "all" && plan.size !== planFilterSize) {
                return false;
            }
            if (planFilterBilling !== "all" && plan.billing_interval !== planFilterBilling) {
                return false;
            }
            return true;
        })
    ), [planFilterBilling, planFilterFamily, planFilterSize, plans]);

    async function handleCreateFamily(): Promise<void> {
        setMessage(null);
        setErrorMessage(null);
        try {
            await createFamilyMutation.mutateAsync(toFamilyPayload(newFamily));
            setMessage(`Family ${newFamily.display_name || newFamily.code} created.`);
            setNewFamily(DEFAULT_FAMILY_FORM);
        } catch (error) {
            setErrorMessage(extractApiErrorMessage(error));
        }
    }

    async function handleSaveFamily(): Promise<void> {
        if (!editingFamilyId) {
            return;
        }
        setMessage(null);
        setErrorMessage(null);
        try {
            await updateFamilyMutation.mutateAsync({
                familyId: editingFamilyId,
                payload: toFamilyPayload(editingFamily),
            });
            setMessage("Family updated.");
            setEditingFamilyId(null);
            setEditingFamily(DEFAULT_FAMILY_FORM);
        } catch (error) {
            setErrorMessage(extractApiErrorMessage(error));
        }
    }

    async function handleToggleFamily(family: AdminCloudFamily): Promise<void> {
        setMessage(null);
        setErrorMessage(null);
        try {
            await updateFamilyMutation.mutateAsync({
                familyId: family.id,
                payload: { is_active: !family.is_active },
            });
            setMessage(`${family.display_name} ${family.is_active ? "disabled" : "enabled"}.`);
        } catch (error) {
            setErrorMessage(extractApiErrorMessage(error));
        }
    }

    async function handleCreateFlavor(): Promise<void> {
        setMessage(null);
        setErrorMessage(null);
        try {
            await createFlavorMutation.mutateAsync(toFlavorPayload(newFlavor));
            setMessage(`Flavor ${newFlavor.display_name || newFlavor.code} created.`);
            setNewFlavor(DEFAULT_FLAVOR_FORM);
        } catch (error) {
            setErrorMessage(extractApiErrorMessage(error));
        }
    }

    async function handleSaveFlavor(): Promise<void> {
        if (!editingFlavorId) {
            return;
        }
        setMessage(null);
        setErrorMessage(null);
        try {
            await updateFlavorMutation.mutateAsync({
                flavorId: editingFlavorId,
                payload: toFlavorPayload(editingFlavor),
            });
            setMessage("Flavor updated.");
            setEditingFlavorId(null);
            setEditingFlavor(DEFAULT_FLAVOR_FORM);
        } catch (error) {
            setErrorMessage(extractApiErrorMessage(error));
        }
    }

    async function handleToggleFlavor(flavor: AdminCloudFlavor): Promise<void> {
        setMessage(null);
        setErrorMessage(null);
        try {
            await updateFlavorMutation.mutateAsync({
                flavorId: flavor.id,
                payload: { is_active: !flavor.is_active },
            });
            setMessage(`${flavor.display_name} ${flavor.is_active ? "disabled" : "enabled"}.`);
        } catch (error) {
            setErrorMessage(extractApiErrorMessage(error));
        }
    }

    async function handleCreatePlan(): Promise<void> {
        setMessage(null);
        setErrorMessage(null);
        if (!isValidPlanForm(newPlan)) {
            setErrorMessage("Please provide valid family, billing interval, and price before creating plan.");
            return;
        }

        try {
            const selectedFamily = familyById.get(newPlan.family);
            const selectedFlavor = flavorsByCode.get(newPlan.size);
            if (!selectedFamily || !selectedFlavor) {
                setErrorMessage("Please select a valid family and flavor.");
                return;
            }

            const payload = toPlanPayload({
                ...newPlan,
                display_name: newPlan.display_name.trim()
                    || defaultPlanDisplayName(selectedFamily.display_name, selectedFlavor.display_name, newPlan.billing_interval),
                description: newPlan.description.trim()
                    || defaultPlanDescription(selectedFamily.display_name, selectedFlavor.display_name, newPlan.billing_interval),
                vcpu: String(selectedFlavor.vcpu),
                memory_gb: String(selectedFlavor.memory_gb),
                storage_gb: String(selectedFlavor.storage_gb),
            });

            await createPlanMutation.mutateAsync(payload);
            setMessage(`Plan ${payload.display_name} created.`);
            setNewPlan((previous) => ({ ...DEFAULT_PLAN_FORM, family: previous.family }));
        } catch (error) {
            setErrorMessage(extractApiErrorMessage(error));
        }
    }

    async function handleSavePlan(): Promise<void> {
        if (!editingPlanId) {
            return;
        }
        setMessage(null);
        setErrorMessage(null);
        if (!isValidPlanForm(editingPlan)) {
            setErrorMessage("Please provide valid plan values before saving.");
            return;
        }

        try {
            await updatePlanMutation.mutateAsync({
                planId: editingPlanId,
                payload: toPlanPayload(editingPlan),
            });
            setMessage("Plan updated.");
            setEditingPlanId(null);
            setEditingPlan(DEFAULT_PLAN_FORM);
        } catch (error) {
            setErrorMessage(extractApiErrorMessage(error));
        }
    }

    async function handleTogglePlan(plan: AdminCloudPlan): Promise<void> {
        setMessage(null);
        setErrorMessage(null);
        try {
            await updatePlanMutation.mutateAsync({
                planId: plan.id,
                payload: { is_active: !plan.is_active },
            });
            setMessage(`${plan.display_name} ${plan.is_active ? "disabled" : "enabled"}.`);
        } catch (error) {
            setErrorMessage(extractApiErrorMessage(error));
        }
    }

    async function handleDeletePlan(plan: AdminCloudPlan): Promise<void> {
        setMessage(null);
        setErrorMessage(null);
        const confirmed = window.confirm(
            `Remove plan "${plan.display_name}"?\n\nThis is a hard delete and is only allowed when no subscriptions reference the plan.`
        );
        if (!confirmed) {
            return;
        }
        try {
            await deletePlanMutation.mutateAsync(plan.id);
            setMessage(`${plan.display_name} removed.`);
            if (editingPlanId === plan.id) {
                setEditingPlanId(null);
                setEditingPlan(DEFAULT_PLAN_FORM);
            }
        } catch (error) {
            setErrorMessage(extractApiErrorMessage(error));
        }
    }

    return (
        <DashboardLayout role="ADMIN">
            <div className="mx-auto w-full max-w-7xl space-y-6">
                <section className="rounded-2xl border border-gray-100 bg-white shadow-sm p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h1 className="text-2xl font-semibold text-gray-900">Cloud Instance Inventory</h1>
                            <p className="mt-1 text-sm text-gray-500">
                                Add, modify, enable, and disable cloud families and plans for marketplace inventory.
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => {
                                void flavorsQuery.refetch();
                                void familiesQuery.refetch();
                                void plansQuery.refetch();
                            }}
                            className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm font-semibold text-gray-900"
                        >
                            <RefreshCcw size={14} className={cn((flavorsQuery.isFetching || familiesQuery.isFetching || plansQuery.isFetching) && "animate-spin")} />
                            Refresh
                        </button>
                    </div>
                </section>

                <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <article className="rounded-2xl border border-gray-100 bg-white shadow-sm p-4">
                        <p className="text-xs font-medium uppercase tracking-wide text-gray-400">Flavors</p>
                        <p className="mt-2 text-3xl font-semibold text-gray-900">{stats.totalFlavors}</p>
                        <p className="mt-1 text-xs text-gray-400 text-gray-400">{stats.activeFlavors} active / {stats.inactiveFlavors} inactive</p>
                    </article>
                    <article className="rounded-2xl border border-gray-100 bg-white shadow-sm p-4">
                        <p className="text-xs font-medium uppercase tracking-wide text-gray-400">Families</p>
                        <p className="mt-2 text-3xl font-semibold text-gray-900">{stats.totalFamilies}</p>
                        <p className="mt-1 text-xs text-gray-400 text-gray-400">{stats.activeFamilies} active / {stats.inactiveFamilies} inactive</p>
                    </article>
                    <article className="rounded-2xl border border-gray-100 bg-white shadow-sm p-4">
                        <p className="text-xs font-medium uppercase tracking-wide text-gray-400">Plans</p>
                        <p className="mt-2 text-3xl font-semibold text-gray-900">{stats.totalPlans}</p>
                        <p className="mt-1 text-xs text-gray-400 text-gray-400">{stats.activePlans} active / {stats.inactivePlans} inactive</p>
                    </article>
                    <article className="rounded-2xl border border-gray-100 bg-white shadow-sm p-4">
                        <p className="text-xs font-medium uppercase tracking-wide text-gray-400">Remove Policy</p>
                        <p className="mt-2 text-sm font-medium text-gray-700">Disable hides a plan; Remove deletes unreferenced plans.</p>
                        <p className="mt-1 text-xs text-gray-400 text-gray-400">If a subscription exists, hard delete is blocked by backend.</p>
                    </article>
                </section>

                {message && (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                        {message}
                    </div>
                )}

                {errorMessage && (
                    <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                        {errorMessage}
                    </div>
                )}

                <section className="rounded-2xl border border-gray-100 bg-white shadow-sm p-5">
                    <div className="mb-4 flex items-center justify-between gap-2">
                        <h2 className="text-base font-semibold text-gray-900">Product Families</h2>
                    </div>

                    <div className="mb-4 grid gap-3 rounded-xl border border-gray-100 bg-gray-50 p-3 lg:grid-cols-5">
                        <input
                            type="text"
                            value={newFamily.code}
                            onChange={(event) => setNewFamily((previous) => ({ ...previous, code: event.target.value }))}
                            onBlur={(event) => {
                                const normalized = normalizeFamilyCode(event.target.value);
                                setNewFamily((previous) => ({
                                    ...previous,
                                    code: normalized,
                                    display_name: previous.display_name.trim() ? previous.display_name : familyCodeLabel(normalized),
                                }));
                            }}
                            placeholder="Family code (e.g. eve_ng_pro_enterprise)"
                            className="h-10 rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                        />
                        <input
                            type="text"
                            value={newFamily.display_name}
                            onChange={(event) => setNewFamily((previous) => ({ ...previous, display_name: event.target.value }))}
                            placeholder="Display name"
                            className="h-10 rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                        />
                        <input
                            type="text"
                            value={newFamily.description}
                            onChange={(event) => setNewFamily((previous) => ({ ...previous, description: event.target.value }))}
                            placeholder="Description"
                            className="h-10 rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition lg:col-span-2"
                        />
                        <button
                            type="button"
                            onClick={() => {
                                void handleCreateFamily();
                            }}
                            disabled={createFamilyMutation.isPending || !newFamily.code.trim()}
                            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-3 text-sm font-semibold disabled:opacity-60 transition"
                        >
                            {createFamilyMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                            Add Family
                        </button>
                    </div>

                    <div className="overflow-x-auto overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
                        <table className="min-w-full divide-y divide-gray-100 text-sm">
                            <thead className="bg-gray-50">
                                <tr>
                                    <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Code</th>
                                    <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Display Name</th>
                                    <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Description</th>
                                    <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Status</th>
                                    <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {families.map((family) => {
                                    const isEditing = editingFamilyId === family.id;
                                    return (
                                        <tr key={family.id}>
                                            <td className="px-4 py-3.5 text-sm text-gray-700">
                                                {isEditing ? (
                                                    <input
                                                        type="text"
                                                        value={editingFamily.code}
                                                        onChange={(event) => setEditingFamily((previous) => ({ ...previous, code: event.target.value }))}
                                                        onBlur={(event) => {
                                                            const normalized = normalizeFamilyCode(event.target.value);
                                                            setEditingFamily((previous) => ({ ...previous, code: normalized }));
                                                        }}
                                                        className="h-9 w-full rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                                    />
                                                ) : family.code}
                                            </td>
                                            <td className="px-4 py-3.5 text-sm text-gray-700">
                                                {isEditing ? (
                                                    <input
                                                        type="text"
                                                        value={editingFamily.display_name}
                                                        onChange={(event) => setEditingFamily((previous) => ({ ...previous, display_name: event.target.value }))}
                                                        className="h-9 w-full rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                                    />
                                                ) : family.display_name}
                                            </td>
                                            <td className="px-4 py-3.5 text-sm text-gray-700">
                                                {isEditing ? (
                                                    <input
                                                        type="text"
                                                        value={editingFamily.description}
                                                        onChange={(event) => setEditingFamily((previous) => ({ ...previous, description: event.target.value }))}
                                                        className="h-9 w-full rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                                    />
                                                ) : (
                                                    <span className="text-gray-400">{family.description || "-"}</span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3.5 text-sm text-gray-700">
                                                <span className={cn(
                                                    "inline-flex rounded-full border px-2 py-1 text-xs font-semibold",
                                                    family.is_active
                                                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                                        : "border-amber-200 bg-amber-50 text-amber-700"
                                                )}
                                                >
                                                    {family.is_active ? "Enabled" : "Disabled"}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3.5 text-sm text-gray-700">
                                                <div className="flex flex-wrap gap-2">
                                                    {isEditing ? (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    void handleSaveFamily();
                                                                }}
                                                                className="inline-flex items-center gap-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white px-2 py-1 text-xs font-semibold transition"
                                                            >
                                                                <Save size={12} /> Save
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setEditingFamilyId(null);
                                                                    setEditingFamily(DEFAULT_FAMILY_FORM);
                                                                }}
                                                                className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white text-gray-700 px-2 py-1 text-xs font-semibold hover:bg-gray-50 transition"
                                                            >
                                                                <X size={12} /> Cancel
                                                            </button>
                                                        </>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setEditingFamilyId(family.id);
                                                                setEditingFamily({
                                                                    code: family.code,
                                                                    display_name: family.display_name,
                                                                    description: family.description,
                                                                    is_active: family.is_active,
                                                                });
                                                            }}
                                                            className="rounded-md border border-gray-200 bg-white text-gray-700 px-2 py-1 text-xs font-semibold hover:bg-gray-50 transition"
                                                        >
                                                            Edit
                                                        </button>
                                                    )}

                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            void handleToggleFamily(family);
                                                        }}
                                                        className={cn(
                                                            "rounded-md border px-2 py-1 text-xs font-semibold",
                                                            family.is_active
                                                                ? "border-amber-200 bg-amber-50 text-amber-700"
                                                                : "border-emerald-200 bg-emerald-50 text-emerald-700"
                                                        )}
                                                    >
                                                        {family.is_active ? "Disable" : "Enable"}
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </section>

                <section className="rounded-2xl border border-gray-100 bg-white shadow-sm p-5">
                    <div className="mb-4 flex items-center justify-between gap-2">
                        <h2 className="text-base font-semibold text-gray-900">Product Flavors</h2>
                    </div>

                    <div className="mb-4 grid gap-3 rounded-xl border border-gray-100 bg-gray-50 p-3 lg:grid-cols-7">
                        <input
                            type="text"
                            value={newFlavor.code}
                            onChange={(event) => setNewFlavor((previous) => ({ ...previous, code: event.target.value }))}
                            onBlur={(event) => {
                                const normalized = normalizeFlavorCode(event.target.value);
                                setNewFlavor((previous) => ({
                                    ...previous,
                                    code: normalized,
                                    display_name: previous.display_name.trim() ? previous.display_name : familyCodeLabel(normalized),
                                }));
                            }}
                            placeholder="Flavor code (e.g. xlarge)"
                            className="h-10 rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                        />
                        <input
                            type="text"
                            value={newFlavor.display_name}
                            onChange={(event) => setNewFlavor((previous) => ({ ...previous, display_name: event.target.value }))}
                            placeholder="Display name"
                            className="h-10 rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                        />
                        <input
                            type="text"
                            value={newFlavor.description}
                            onChange={(event) => setNewFlavor((previous) => ({ ...previous, description: event.target.value }))}
                            placeholder="Description"
                            className="h-10 rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                        />
                        <input
                            type="number"
                            min="1"
                            value={newFlavor.vcpu}
                            onChange={(event) => setNewFlavor((previous) => ({ ...previous, vcpu: event.target.value }))}
                            placeholder="vCPU"
                            className="h-10 rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                        />
                        <input
                            type="number"
                            min="1"
                            value={newFlavor.memory_gb}
                            onChange={(event) => setNewFlavor((previous) => ({ ...previous, memory_gb: event.target.value }))}
                            placeholder="Memory GB"
                            className="h-10 rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                        />
                        <input
                            type="number"
                            min="1"
                            value={newFlavor.storage_gb}
                            onChange={(event) => setNewFlavor((previous) => ({ ...previous, storage_gb: event.target.value }))}
                            placeholder="Storage GB"
                            className="h-10 rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                        />
                        <button
                            type="button"
                            onClick={() => {
                                void handleCreateFlavor();
                            }}
                            disabled={createFlavorMutation.isPending || !newFlavor.code.trim()}
                            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-3 text-sm font-semibold disabled:opacity-60 transition"
                        >
                            {createFlavorMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                            Add Flavor
                        </button>
                    </div>

                    <div className="overflow-x-auto overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
                        <table className="min-w-full divide-y divide-gray-100 text-sm">
                            <thead className="bg-gray-50">
                                <tr>
                                    <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Code</th>
                                    <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Display Name</th>
                                    <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Description</th>
                                    <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">vCPU</th>
                                    <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Memory</th>
                                    <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Storage</th>
                                    <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Status</th>
                                    <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {flavors.map((flavor) => {
                                    const isEditing = editingFlavorId === flavor.id;
                                    return (
                                        <tr key={flavor.id}>
                                            <td className="px-4 py-3.5 text-sm text-gray-700">
                                                {isEditing ? (
                                                    <input
                                                        type="text"
                                                        value={editingFlavor.code}
                                                        onChange={(event) => setEditingFlavor((previous) => ({ ...previous, code: event.target.value }))}
                                                        onBlur={(event) => {
                                                            const normalized = normalizeFlavorCode(event.target.value);
                                                            setEditingFlavor((previous) => ({ ...previous, code: normalized }));
                                                        }}
                                                        className="h-9 w-full rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                                    />
                                                ) : flavor.code}
                                            </td>
                                            <td className="px-4 py-3.5 text-sm text-gray-700">
                                                {isEditing ? (
                                                    <input
                                                        type="text"
                                                        value={editingFlavor.display_name}
                                                        onChange={(event) => setEditingFlavor((previous) => ({ ...previous, display_name: event.target.value }))}
                                                        className="h-9 w-full rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                                    />
                                                ) : flavor.display_name}
                                            </td>
                                            <td className="px-4 py-3.5 text-sm text-gray-700">
                                                {isEditing ? (
                                                    <input
                                                        type="text"
                                                        value={editingFlavor.description}
                                                        onChange={(event) => setEditingFlavor((previous) => ({ ...previous, description: event.target.value }))}
                                                        className="h-9 w-full rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                                    />
                                                ) : (
                                                    <span className="text-gray-400">{flavor.description || "-"}</span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3.5 text-sm text-gray-700">
                                                {isEditing ? (
                                                    <input
                                                        type="number"
                                                        min="1"
                                                        value={editingFlavor.vcpu}
                                                        onChange={(event) => setEditingFlavor((previous) => ({ ...previous, vcpu: event.target.value }))}
                                                        className="h-9 w-20 rounded border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900"
                                                    />
                                                ) : flavor.vcpu}
                                            </td>
                                            <td className="px-4 py-3.5 text-sm text-gray-700">
                                                {isEditing ? (
                                                    <input
                                                        type="number"
                                                        min="1"
                                                        value={editingFlavor.memory_gb}
                                                        onChange={(event) => setEditingFlavor((previous) => ({ ...previous, memory_gb: event.target.value }))}
                                                        className="h-9 w-24 rounded border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900"
                                                    />
                                                ) : `${flavor.memory_gb} GB`}
                                            </td>
                                            <td className="px-4 py-3.5 text-sm text-gray-700">
                                                {isEditing ? (
                                                    <input
                                                        type="number"
                                                        min="1"
                                                        value={editingFlavor.storage_gb}
                                                        onChange={(event) => setEditingFlavor((previous) => ({ ...previous, storage_gb: event.target.value }))}
                                                        className="h-9 w-24 rounded border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900"
                                                    />
                                                ) : `${flavor.storage_gb} GB`}
                                            </td>
                                            <td className="px-4 py-3.5 text-sm text-gray-700">
                                                <span className={cn(
                                                    "inline-flex rounded-full border px-2 py-1 text-xs font-semibold",
                                                    flavor.is_active
                                                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                                        : "border-amber-200 bg-amber-50 text-amber-700"
                                                )}
                                                >
                                                    {flavor.is_active ? "Enabled" : "Disabled"}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3.5 text-sm text-gray-700">
                                                <div className="flex flex-wrap gap-2">
                                                    {isEditing ? (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    void handleSaveFlavor();
                                                                }}
                                                                className="inline-flex items-center gap-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white px-2 py-1 text-xs font-semibold transition"
                                                            >
                                                                <Save size={12} /> Save
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setEditingFlavorId(null);
                                                                    setEditingFlavor(DEFAULT_FLAVOR_FORM);
                                                                }}
                                                                className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white text-gray-700 px-2 py-1 text-xs font-semibold hover:bg-gray-50 transition"
                                                            >
                                                                <X size={12} /> Cancel
                                                            </button>
                                                        </>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setEditingFlavorId(flavor.id);
                                                                setEditingFlavor({
                                                                    code: flavor.code,
                                                                    display_name: flavor.display_name,
                                                                    description: flavor.description,
                                                                    sort_order: String(flavor.sort_order),
                                                                    vcpu: String(flavor.vcpu),
                                                                    memory_gb: String(flavor.memory_gb),
                                                                    storage_gb: String(flavor.storage_gb),
                                                                    is_active: flavor.is_active,
                                                                });
                                                            }}
                                                            className="rounded-md border border-gray-200 bg-white text-gray-700 px-2 py-1 text-xs font-semibold hover:bg-gray-50 transition"
                                                        >
                                                            Edit
                                                        </button>
                                                    )}

                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            void handleToggleFlavor(flavor);
                                                        }}
                                                        className={cn(
                                                            "rounded-md border px-2 py-1 text-xs font-semibold",
                                                            flavor.is_active
                                                                ? "border-amber-200 bg-amber-50 text-amber-700"
                                                                : "border-emerald-200 bg-emerald-50 text-emerald-700"
                                                        )}
                                                    >
                                                        {flavor.is_active ? "Disable" : "Enable"}
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </section>

                <section className="rounded-2xl border border-gray-100 bg-white shadow-sm p-5">
                    <div className="mb-4 flex items-center justify-between gap-2">
                        <h2 className="text-base font-semibold text-gray-900">Plans & Pricing</h2>
                    </div>

                    <div className="mb-4 grid gap-3 rounded-xl border border-gray-100 bg-gray-50 p-3 lg:grid-cols-5">
                        <select
                            value={newPlan.family}
                            onChange={(event) => setNewPlan((previous) => ({ ...previous, family: event.target.value }))}
                            className="h-10 rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                        >
                            {families.map((family) => (
                                <option key={family.id} value={family.id}>{family.display_name}</option>
                            ))}
                        </select>
                        <select
                            value={newPlan.size}
                            onChange={(event) => {
                                const selectedCode = event.target.value;
                                const selectedFlavor = flavorsByCode.get(selectedCode);
                                setNewPlan((previous) => ({
                                    ...previous,
                                    size: selectedCode,
                                    vcpu: selectedFlavor ? String(selectedFlavor.vcpu) : previous.vcpu,
                                    memory_gb: selectedFlavor ? String(selectedFlavor.memory_gb) : previous.memory_gb,
                                    storage_gb: selectedFlavor ? String(selectedFlavor.storage_gb) : previous.storage_gb,
                                }));
                            }}
                            className="h-10 rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                        >
                            {flavorOptions.map((option) => (
                                <option key={option.value} value={option.value}>{option.label}</option>
                            ))}
                        </select>
                        <select
                            value={newPlan.billing_interval}
                            onChange={(event) => setNewPlan((previous) => ({ ...previous, billing_interval: event.target.value as CloudBillingInterval }))}
                            className="h-10 rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                        >
                            {BILLING_OPTIONS.map((option) => (
                                <option key={option.value} value={option.value}>{option.label}</option>
                            ))}
                        </select>
                        <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={newPlan.price_usd}
                            onChange={(event) => setNewPlan((previous) => ({ ...previous, price_usd: event.target.value }))}
                            placeholder="Price USD"
                            className="h-10 rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                        />
                        <button
                            type="button"
                            onClick={() => {
                                void handleCreatePlan();
                            }}
                            disabled={createPlanMutation.isPending || !isValidPlanForm(newPlan)}
                            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-3 text-sm font-semibold disabled:opacity-60 transition"
                        >
                            {createPlanMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                            Add Plan
                        </button>

                        <input
                            type="text"
                            value={newPlan.display_name}
                            onChange={(event) => setNewPlan((previous) => ({ ...previous, display_name: event.target.value }))}
                            placeholder="Custom display name (optional)"
                            className="h-10 rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition lg:col-span-2"
                        />
                        <input
                            type="text"
                            value={newPlan.description}
                            onChange={(event) => setNewPlan((previous) => ({ ...previous, description: event.target.value }))}
                            placeholder="Custom description (optional)"
                            className="h-10 rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition lg:col-span-2"
                        />
                        <input
                            type="text"
                            value={newPlan.stripe_price_id}
                            onChange={(event) => setNewPlan((previous) => ({ ...previous, stripe_price_id: event.target.value }))}
                            placeholder="Stripe Price ID (optional)"
                            className="h-10 rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition lg:col-span-2"
                        />
                        <div className="inline-flex h-10 items-center rounded-xl border border-gray-200 bg-gray-50 px-3 text-xs text-gray-700 lg:col-span-2">
                            Resources auto from flavor:
                            <span className="ml-2 font-semibold text-gray-900">
                                {newPlan.vcpu} vCPU / {newPlan.memory_gb} GB / {newPlan.storage_gb} GB
                            </span>
                        </div>
                    </div>

                    <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                        <select
                            value={planFilterFamily}
                            onChange={(event) => setPlanFilterFamily(event.target.value)}
                            className="h-9 rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                        >
                            <option value="all">All Families</option>
                            {families.map((family) => (
                                <option key={family.id} value={family.id}>
                                    {family.display_name}
                                </option>
                            ))}
                        </select>
                        <select
                            value={planFilterSize}
                            onChange={(event) => setPlanFilterSize(event.target.value)}
                            className="h-9 rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                        >
                            <option value="all">All Flavors</option>
                            {flavorOptions.map((option) => (
                                <option key={option.value} value={option.value}>
                                    {option.label}
                                </option>
                            ))}
                        </select>
                        <select
                            value={planFilterBilling}
                            onChange={(event) => setPlanFilterBilling(event.target.value as CloudBillingInterval | "all")}
                            className="h-9 rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                        >
                            <option value="all">All Billing</option>
                            {BILLING_OPTIONS.map((option) => (
                                <option key={option.value} value={option.value}>
                                    {option.label}
                                </option>
                            ))}
                        </select>
                        <button
                            type="button"
                            onClick={() => {
                                setPlanFilterFamily("all");
                                setPlanFilterSize("all");
                                setPlanFilterBilling("all");
                            }}
                            className="h-9 rounded-xl border border-gray-200 bg-white px-3 text-sm font-semibold text-gray-700 hover:bg-gray-50 transition"
                        >
                            Clear Filters
                        </button>
                    </div>

                    <div className="overflow-x-auto overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
                        <table className="min-w-full divide-y divide-gray-100 text-sm">
                            <thead className="bg-gray-50">
                                <tr>
                                    <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Family</th>
                                    <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Size</th>
                                    <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Billing</th>
                                    <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Display</th>
                                    <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Price</th>
                                    <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Resources</th>
                                    <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Status</th>
                                    <th className="text-xs font-medium uppercase tracking-wide text-gray-400 px-4 py-3 text-left border-b border-gray-50">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {filteredPlans.map((plan) => {
                                    const family = familyById.get(plan.family);
                                    const isEditing = editingPlanId === plan.id;
                                    return (
                                        <tr key={plan.id}>
                                            <td className="px-4 py-3.5 text-sm text-gray-700">
                                                {isEditing ? (
                                                    <select
                                                        value={editingPlan.family}
                                                        onChange={(event) => setEditingPlan((previous) => ({ ...previous, family: event.target.value }))}
                                                        className="h-9 rounded border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900"
                                                    >
                                                        {families.map((familyOption) => (
                                                            <option key={familyOption.id} value={familyOption.id}>
                                                                {familyOption.display_name}
                                                            </option>
                                                        ))}
                                                    </select>
                                                ) : (family?.display_name ?? familyCodeLabel(plan.family))}
                                            </td>
                                            <td className="px-4 py-3.5 text-sm text-gray-700">
                                                {isEditing ? (
                                                    <select
                                                        value={editingPlan.size}
                                                        onChange={(event) => {
                                                            const selectedCode = event.target.value;
                                                            const selectedFlavor = flavorsByCode.get(selectedCode);
                                                            setEditingPlan((previous) => ({
                                                                ...previous,
                                                                size: selectedCode,
                                                                vcpu: selectedFlavor ? String(selectedFlavor.vcpu) : previous.vcpu,
                                                                memory_gb: selectedFlavor ? String(selectedFlavor.memory_gb) : previous.memory_gb,
                                                                storage_gb: selectedFlavor ? String(selectedFlavor.storage_gb) : previous.storage_gb,
                                                            }));
                                                        }}
                                                        className="h-9 rounded border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900"
                                                    >
                                                        {flavorOptions.map((option) => (
                                                            <option key={option.value} value={option.value}>{option.label}</option>
                                                        ))}
                                                    </select>
                                                ) : (plan.size_display_name || flavorsByCode.get(plan.size)?.display_name || familyCodeLabel(plan.size))}
                                            </td>
                                            <td className="px-4 py-3.5 text-sm text-gray-700">
                                                {isEditing ? (
                                                    <select
                                                        value={editingPlan.billing_interval}
                                                        onChange={(event) => setEditingPlan((previous) => ({ ...previous, billing_interval: event.target.value as CloudBillingInterval }))}
                                                        className="h-9 rounded border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900"
                                                    >
                                                        {BILLING_OPTIONS.map((option) => (
                                                            <option key={option.value} value={option.value}>{option.label}</option>
                                                        ))}
                                                    </select>
                                                ) : plan.billing_interval}
                                            </td>
                                            <td className="px-4 py-3.5 text-sm text-gray-700">
                                                {isEditing ? (
                                                    <div className="space-y-1">
                                                        <input
                                                            type="text"
                                                            value={editingPlan.display_name}
                                                            onChange={(event) => setEditingPlan((previous) => ({ ...previous, display_name: event.target.value }))}
                                                            className="h-9 w-full rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                                        />
                                                        <input
                                                            type="text"
                                                            value={editingPlan.description}
                                                            onChange={(event) => setEditingPlan((previous) => ({ ...previous, description: event.target.value }))}
                                                            className="h-9 w-full rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                                        />
                                                    </div>
                                                ) : (
                                                    <div>
                                                        <p className="font-medium text-gray-900">{plan.display_name}</p>
                                                        <p className="text-xs text-gray-400">{plan.description || "-"}</p>
                                                        <p className="text-xs text-gray-500">
                                                            Stripe: {plan.stripe_price_id || "not set"}
                                                        </p>
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-4 py-3.5 text-sm text-gray-700">
                                                {isEditing ? (
                                                    <div className="space-y-1.5">
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            step="0.01"
                                                            value={editingPlan.price_usd}
                                                            onChange={(event) => setEditingPlan((previous) => ({ ...previous, price_usd: event.target.value }))}
                                                            className="h-9 w-full rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                                        />
                                                        <input
                                                            type="text"
                                                            value={editingPlan.currency}
                                                            onChange={(event) => setEditingPlan((previous) => ({ ...previous, currency: event.target.value }))}
                                                            className="h-9 w-full rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                                        />
                                                        <input
                                                            type="text"
                                                            value={editingPlan.stripe_price_id}
                                                            onChange={(event) => setEditingPlan((previous) => ({ ...previous, stripe_price_id: event.target.value }))}
                                                            placeholder="Stripe Price ID"
                                                            className="h-9 w-full rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                                        />
                                                    </div>
                                                ) : (
                                                    <div>
                                                        <p className="font-medium text-gray-900">${Number.parseFloat(plan.price_usd).toFixed(2)}</p>
                                                        <p className="text-xs text-gray-400">{plan.currency}</p>
                                                    </div>
                                                )}
                                            </td>
                                            <td className="px-4 py-3.5 text-sm text-gray-700">
                                                {isEditing ? (
                                                    <div className="grid grid-cols-3 gap-1">
                                                        <input
                                                            type="number"
                                                            min="1"
                                                            value={editingPlan.vcpu}
                                                            onChange={(event) => setEditingPlan((previous) => ({ ...previous, vcpu: event.target.value }))}
                                                            className="h-9 rounded border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900"
                                                        />
                                                        <input
                                                            type="number"
                                                            min="1"
                                                            value={editingPlan.memory_gb}
                                                            onChange={(event) => setEditingPlan((previous) => ({ ...previous, memory_gb: event.target.value }))}
                                                            className="h-9 rounded border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900"
                                                        />
                                                        <input
                                                            type="number"
                                                            min="1"
                                                            value={editingPlan.storage_gb}
                                                            onChange={(event) => setEditingPlan((previous) => ({ ...previous, storage_gb: event.target.value }))}
                                                            className="h-9 rounded border border-gray-200 bg-gray-50 px-2 text-sm text-gray-900"
                                                        />
                                                    </div>
                                                ) : (
                                                    <p className="text-xs text-gray-700">{plan.vcpu} vCPU / {plan.memory_gb} GB / {plan.storage_gb} GB</p>
                                                )}
                                            </td>
                                            <td className="px-4 py-3.5 text-sm text-gray-700">
                                                <span className={cn(
                                                    "inline-flex rounded-full border px-2 py-1 text-xs font-semibold",
                                                    plan.is_active
                                                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                                        : "border-amber-200 bg-amber-50 text-amber-700"
                                                )}
                                                >
                                                    {plan.is_active ? "Enabled" : "Disabled"}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3.5 text-sm text-gray-700">
                                                <div className="flex flex-wrap gap-2">
                                                    {isEditing ? (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    void handleSavePlan();
                                                                }}
                                                                className="inline-flex items-center gap-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white px-2 py-1 text-xs font-semibold transition"
                                                            >
                                                                <Save size={12} /> Save
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setEditingPlanId(null);
                                                                    setEditingPlan(DEFAULT_PLAN_FORM);
                                                                }}
                                                                className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white text-gray-700 px-2 py-1 text-xs font-semibold hover:bg-gray-50 transition"
                                                            >
                                                                <X size={12} /> Cancel
                                                            </button>
                                                        </>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setEditingPlanId(plan.id);
                                                                setEditingPlan(planToForm(plan));
                                                            }}
                                                            className="rounded-md border border-gray-200 bg-white text-gray-700 px-2 py-1 text-xs font-semibold hover:bg-gray-50 transition"
                                                        >
                                                            Edit
                                                        </button>
                                                    )}

                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            void handleTogglePlan(plan);
                                                        }}
                                                        className={cn(
                                                            "rounded-md border px-2 py-1 text-xs font-semibold",
                                                            plan.is_active
                                                                ? "border-amber-200 bg-amber-50 text-amber-700"
                                                                : "border-emerald-200 bg-emerald-50 text-emerald-700"
                                                        )}
                                                    >
                                                        {plan.is_active ? "Disable" : "Enable"}
                                                    </button>
                                                    {!isEditing && (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                void handleDeletePlan(plan);
                                                            }}
                                                            disabled={deletePlanMutation.isPending}
                                                            className="inline-flex items-center gap-1 rounded-md border border-rose-500/60 bg-rose-950/30 px-2 py-1 text-xs font-semibold text-rose-200 disabled:opacity-60"
                                                        >
                                                            <Trash2 size={12} /> Remove
                                                        </button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                                {filteredPlans.length === 0 && (
                                    <tr>
                                        <td colSpan={8} className="px-3 py-6 text-center text-sm text-gray-400">
                                            No plans match current filters.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </section>
            </div>
        </DashboardLayout>
    );
}
