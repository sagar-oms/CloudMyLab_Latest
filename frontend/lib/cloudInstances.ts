import api from "@/lib/api";

export type CloudBillingInterval = "weekly" | "monthly" | "quarterly" | "yearly";
export type CloudFlavorCode = string;

export interface CloudProductFamily {
    id: string;
    code: string;
    display_name: string;
    description: string;
    is_active: boolean;
}

export interface CloudProductFlavor {
    id: string;
    code: CloudFlavorCode;
    display_name: string;
    description: string;
    sort_order: number;
    vcpu: number;
    memory_gb: number;
    storage_gb: number;
    is_active: boolean;
}

export interface CloudInstancePlan {
    id: string;
    family_id: string;
    family_code: string;
    family_display_name: string;
    size: CloudFlavorCode;
    size_display_name?: string;
    billing_interval: CloudBillingInterval;
    display_name: string;
    description: string;
    price_usd: string;
    currency: string;
    vcpu: number;
    memory_gb: number;
    storage_gb: number;
    is_active: boolean;
}

export interface CloudCheckoutSessionRequest {
    plan_id: string;
    success_url: string;
    cancel_url: string;
}

export interface CloudCheckoutSessionResponse {
    subscription_id: string;
    checkout_url: string;
    stripe_session_id: string;
}

export interface AdminCloudFamily {
    id: string;
    code: string;
    display_name: string;
    description: string;
    is_active: boolean;
    metadata: Record<string, unknown>;
    created_at: string;
    updated_at: string;
}

export interface AdminCloudPlan {
    id: string;
    family: string;
    size: CloudFlavorCode;
    size_display_name?: string;
    billing_interval: CloudBillingInterval;
    display_name: string;
    description: string;
    price_usd: string;
    currency: string;
    stripe_price_id: string | null;
    vcpu: number;
    memory_gb: number;
    storage_gb: number;
    is_active: boolean;
    metadata: Record<string, unknown>;
    created_at: string;
    updated_at: string;
}

export interface AdminCloudFamilyCreatePayload {
    code: string;
    display_name: string;
    description: string;
    is_active: boolean;
}

export interface AdminCloudPlanCreatePayload {
    family: string;
    size: CloudFlavorCode;
    billing_interval: CloudBillingInterval;
    display_name: string;
    description: string;
    price_usd: string;
    currency: string;
    stripe_price_id?: string | null;
    vcpu: number;
    memory_gb: number;
    storage_gb: number;
    is_active: boolean;
}

export interface AdminCloudFlavor {
    id: string;
    code: CloudFlavorCode;
    display_name: string;
    description: string;
    sort_order: number;
    vcpu: number;
    memory_gb: number;
    storage_gb: number;
    is_active: boolean;
    metadata: Record<string, unknown>;
    created_at: string;
    updated_at: string;
}

export interface AdminCloudFlavorCreatePayload {
    code: CloudFlavorCode;
    display_name: string;
    description: string;
    sort_order: number;
    vcpu: number;
    memory_gb: number;
    storage_gb: number;
    is_active: boolean;
}

export async function fetchCloudFamilies(): Promise<CloudProductFamily[]> {
    const response = await api.get<CloudProductFamily[]>("/api/v1/cloud-instances/families", {
        params: { active: true },
    });
    return response.data;
}

export async function fetchCloudPlans(params: {
    family?: string;
    billingInterval?: CloudBillingInterval;
    active?: boolean;
}): Promise<CloudInstancePlan[]> {
    const response = await api.get<CloudInstancePlan[]>("/api/v1/cloud-instances/plans", {
        params: {
            ...(params.family ? { family: params.family } : {}),
            ...(params.billingInterval ? { billing_interval: params.billingInterval } : {}),
            active: params.active ?? true,
        },
    });
    return response.data;
}

export async function fetchCloudFlavors(): Promise<CloudProductFlavor[]> {
    const response = await api.get<CloudProductFlavor[]>("/api/v1/cloud-instances/flavors", {
        params: { active: true },
    });
    return response.data;
}

export async function createCloudCheckoutSession(
    payload: CloudCheckoutSessionRequest
): Promise<CloudCheckoutSessionResponse> {
    const response = await api.post<CloudCheckoutSessionResponse>("/api/v1/cloud-instances/checkout/session", payload);
    return response.data;
}

export async function fetchAdminCloudFamilies(): Promise<AdminCloudFamily[]> {
    const response = await api.get<AdminCloudFamily[]>("/api/v1/admin/cloud-instances/families");
    return response.data;
}

export async function createAdminCloudFamily(payload: AdminCloudFamilyCreatePayload): Promise<AdminCloudFamily> {
    const response = await api.post<AdminCloudFamily>("/api/v1/admin/cloud-instances/families", payload);
    return response.data;
}

export async function updateAdminCloudFamily(
    familyId: string,
    payload: Partial<AdminCloudFamilyCreatePayload>
): Promise<AdminCloudFamily> {
    const response = await api.patch<AdminCloudFamily>(`/api/v1/admin/cloud-instances/families/${familyId}`, payload);
    return response.data;
}

export async function fetchAdminCloudPlans(): Promise<AdminCloudPlan[]> {
    const response = await api.get<AdminCloudPlan[]>("/api/v1/admin/cloud-instances/plans");
    return response.data;
}

export async function fetchAdminCloudFlavors(): Promise<AdminCloudFlavor[]> {
    const response = await api.get<AdminCloudFlavor[]>("/api/v1/admin/cloud-instances/flavors");
    return response.data;
}

export async function createAdminCloudFlavor(payload: AdminCloudFlavorCreatePayload): Promise<AdminCloudFlavor> {
    const response = await api.post<AdminCloudFlavor>("/api/v1/admin/cloud-instances/flavors", payload);
    return response.data;
}

export async function updateAdminCloudFlavor(
    flavorId: string,
    payload: Partial<AdminCloudFlavorCreatePayload>
): Promise<AdminCloudFlavor> {
    const response = await api.patch<AdminCloudFlavor>(`/api/v1/admin/cloud-instances/flavors/${flavorId}`, payload);
    return response.data;
}

export async function createAdminCloudPlan(payload: AdminCloudPlanCreatePayload): Promise<AdminCloudPlan> {
    const response = await api.post<AdminCloudPlan>("/api/v1/admin/cloud-instances/plans", payload);
    return response.data;
}

export async function updateAdminCloudPlan(
    planId: string,
    payload: Partial<AdminCloudPlanCreatePayload>
): Promise<AdminCloudPlan> {
    const response = await api.patch<AdminCloudPlan>(`/api/v1/admin/cloud-instances/plans/${planId}`, payload);
    return response.data;
}

export async function deleteAdminCloudPlan(planId: string): Promise<void> {
    await api.delete(`/api/v1/admin/cloud-instances/plans/${planId}`);
}

export function formatCloudPrice(value: string, currency: string): string {
    const parsed = Number.parseFloat(value);
    if (!Number.isFinite(parsed)) {
        return "$0.00";
    }

    if (currency.toUpperCase() !== "USD") {
        return `${parsed.toFixed(2)} ${currency.toUpperCase()}`;
    }

    return `$${parsed.toFixed(2)}`;
}

export function intervalSuffix(interval: CloudBillingInterval): string {
    if (interval === "weekly") {
        return "/wk";
    }
    if (interval === "monthly") {
        return "/mo";
    }
    if (interval === "quarterly") {
        return "/qtr";
    }
    return "/yr";
}

export function normalizeFamilyLabel(code: string, fallback: string): string {
    if (fallback.trim()) {
        return fallback;
    }

    return code
        .replace(/_/g, " ")
        .replace(/\b\w/g, (letter) => letter.toUpperCase());
}
