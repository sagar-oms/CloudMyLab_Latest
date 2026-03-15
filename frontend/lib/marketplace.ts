import { AxiosError } from "axios";

export interface PaginatedResponse<T> {
    count: number;
    next: string | null;
    previous: string | null;
    results: T[];
}

export interface Product {
    id: string;
    name: string;
    description: string;
    product_type: string;
    lab_name: string;
    per_day_cost_usd: string;
    default_duration_days: number;
    max_duration_days: number;
    marketplace_status: "LIVE" | "OFFLINE";
    is_featured: boolean;
    display_category: string;
    display_label: string;
    skill_level: string;
    about: string;
    technical_specs: string[];
    learning_outcomes: string[];
    thumbnail_url: string;
    thumbnail_image: string;
    thumbnail_focus_x: number;
    thumbnail_focus_y: number;
    has_unpublished_changes?: boolean;
    draft_updated_at?: string | null;
    awx_provision_template_id: number;
    awx_destroy_template_id: number;
    resource_metadata: Record<string, unknown>;
    marketplace_timeline?: MarketplaceTimelineEntry[];
    unl_file?: string;
}

export interface ProductCreatePayload {
    name: string;
    product_type: string;
    per_day_cost_usd: string;
    default_duration_days: number;
    skill_level: string;
}

export interface MarketplaceTimelineEntry {
    id: string;
    occurred_at: string;
    from_status: "LIVE" | "OFFLINE" | null;
    to_status: "LIVE" | "OFFLINE";
    trigger: "CREATED" | "PUBLISH" | "ROLLBACK";
    note: string;
    actor_email: string;
    changes: MarketplaceTimelineChange[];
}

export interface MarketplaceTimelineChange {
    field: string;
    label: string;
    from_value: string;
    to_value: string;
}

export interface SchedulerConfigResponse {
    stripe: { mode: string };
    awx: { launch_mode: string; real_awx_ready: boolean; base_url: string };
    scheduler: {
        provisioning_lead_time_minutes: number;
        booking_horizon_days: number;
    };
}

export interface ScheduleSlotsResponse {
    product_id: string;
    start_date: string;
    duration_days: number;
    timezone?: string;
    slots: string[];
}

export interface CreateOrderResponse {
    id: string;
}

export type SlotFilter = "all" | "morning" | "afternoon" | "evening";

interface ApiErrorBody {
    detail?: string | string[];
    message?: string;
    [key: string]: unknown;
}

const IMAGE_FALLBACKS = [
    "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1510511459019-5dda7724fd87?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1573164574572-cb89e39749b4?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1516321497487-e288fb19713f?auto=format&fit=crop&w=1200&q=80",
    "https://images.unsplash.com/photo-1550751827-4bd374c3f58b?auto=format&fit=crop&w=1200&q=80",
];

function resolveApiBaseUrlForAssets(): string {
    const envUrl = process.env.NEXT_PUBLIC_API_URL;

    if (typeof window === "undefined") {
        return (envUrl || "http://localhost:8000").replace(/\/$/, "");
    }
    if (!envUrl) {
        return `${window.location.protocol}//${window.location.hostname}:8000`;
    }

    try {
        const parsed = new URL(envUrl);
        if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
            parsed.hostname = window.location.hostname;
            return parsed.toString().replace(/\/$/, "");
        }
        return envUrl.replace(/\/$/, "");
    } catch {
        return envUrl.replace(/\/$/, "");
    }
}

function resolveAssetUrl(value: string): string {
    const normalized = value.trim();
    if (!normalized) {
        return "";
    }
    if (normalized.startsWith("http://") || normalized.startsWith("https://") || normalized.startsWith("data:")) {
        return normalized;
    }
    if (normalized.startsWith("/")) {
        return `${resolveApiBaseUrlForAssets()}${normalized}`;
    }
    return normalized;
}

export function labelForProductType(type: string): string {
    return type.replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

export function parseCurrency(value: string): string {
    const amount = Number.parseFloat(value);
    if (Number.isNaN(amount)) {
        return "$0";
    }
    return `$${amount.toFixed(0)}`;
}

export function parsePackagePrice(perDayValue: string, durationDays: number): string {
    const perDay = Number.parseFloat(perDayValue);
    if (Number.isNaN(perDay) || durationDays <= 0) {
        return "$0";
    }
    return `$${(perDay * durationDays).toFixed(2)}`;
}

function positiveMoney(value: unknown): number | null {
    if (typeof value === "number" && Number.isFinite(value) && value > 0) {
        return value;
    }
    if (typeof value === "string") {
        const parsed = Number.parseFloat(value);
        if (Number.isFinite(parsed) && parsed > 0) {
            return parsed;
        }
    }
    return null;
}

export function packageTotalValue(product: Pick<Product, "per_day_cost_usd" | "default_duration_days" | "resource_metadata">): number {
    const fromMetadata = positiveMoney(product.resource_metadata?.package_price_usd);
    if (fromMetadata !== null) {
        return fromMetadata;
    }

    const perDay = Number.parseFloat(product.per_day_cost_usd);
    if (Number.isNaN(perDay) || product.default_duration_days <= 0) {
        return 0;
    }
    return perDay * product.default_duration_days;
}

export function packagePriceForProduct(product: Pick<Product, "per_day_cost_usd" | "default_duration_days" | "resource_metadata">): string {
    const total = packageTotalValue(product);
    if (!Number.isFinite(total) || total <= 0) {
        return "$0.00";
    }
    return `$${total.toFixed(2)}`;
}

export function packagePerDayValue(product: Pick<Product, "per_day_cost_usd" | "default_duration_days" | "resource_metadata">): number {
    const duration = Math.max(1, product.default_duration_days);
    const total = packageTotalValue(product);
    if (!Number.isFinite(total) || total <= 0) {
        return 0;
    }
    return total / duration;
}

export function toDateInputValue(input: Date): string {
    const year = input.getUTCFullYear();
    const month = `${input.getUTCMonth() + 1}`.padStart(2, "0");
    const day = `${input.getUTCDate()}`.padStart(2, "0");
    return `${year}-${month}-${day}`;
}

export function resolveClientTimeZone(): string {
    if (typeof window === "undefined") {
        return "UTC";
    }
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    } catch {
        return "UTC";
    }
}

function hourInTimeZone(date: Date, timeZone: string): number {
    const parts = new Intl.DateTimeFormat("en-GB", {
        hour: "2-digit",
        hourCycle: "h23",
        timeZone,
    }).formatToParts(date);
    const hourPart = parts.find((part) => part.type === "hour")?.value;
    const parsed = Number.parseInt(hourPart ?? "", 10);
    if (Number.isNaN(parsed)) {
        return date.getUTCHours();
    }
    return parsed % 24;
}

export function formatSlotDate(value: string, timeZone: string = "UTC"): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return value;
    }
    return date.toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone,
    });
}

export function formatSlotDay(value: string, timeZone: string = "UTC"): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return value;
    }
    return date.toLocaleDateString([], {
        month: "long",
        day: "numeric",
        year: "numeric",
        timeZone,
    });
}

export function formatSlotTime(value: string, timeZone: string = "UTC"): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return value;
    }
    return date.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        timeZone,
    });
}

export function slotDayPart(value: string, timeZone: string = "UTC"): "Morning" | "Noon" | "Afternoon" | "Evening" | "Night" {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return "Morning";
    }

    const hour = hourInTimeZone(date, timeZone);
    if (hour >= 5 && hour < 12) {
        return "Morning";
    }
    if (hour >= 12 && hour < 14) {
        return "Noon";
    }
    if (hour >= 14 && hour < 18) {
        return "Afternoon";
    }
    if (hour >= 18 && hour < 22) {
        return "Evening";
    }
    return "Night";
}

export function slotMatchesFilter(value: string, filter: SlotFilter, timeZone: string = "UTC"): boolean {
    if (filter === "all") {
        return true;
    }

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return false;
    }

    const hour = hourInTimeZone(date, timeZone);
    if (filter === "morning") {
        return hour >= 5 && hour < 12;
    }
    if (filter === "afternoon") {
        return hour >= 12 && hour < 18;
    }
    return hour >= 18 || hour < 5;
}

export function extractApiErrorMessage(error: unknown): string {
    const axiosError = error as AxiosError<ApiErrorBody | string[]>;
    const payload = axiosError.response?.data;

    if (typeof payload === "string") {
        return payload;
    }

    if (Array.isArray(payload)) {
        const first = payload.find((entry) => typeof entry === "string");
        if (first) {
            return first;
        }
    }

    if (payload && typeof payload === "object" && !Array.isArray(payload)) {
        const body = payload as ApiErrorBody;
        const detail = body.detail;
        if (typeof detail === "string") {
            if (detail.includes("Requested=") && detail.includes("remaining=")) {
                const requestedMatch = detail.match(/Requested=(\d+)/i);
                const remainingMatch = detail.match(/remaining=(\d+)/i);
                const capMatch = detail.match(/cap=(\d+)/i);
                const requested = requestedMatch ? Number.parseInt(requestedMatch[1], 10) : null;
                const remaining = remainingMatch ? Number.parseInt(remainingMatch[1], 10) : null;
                const cap = capMatch ? Number.parseInt(capMatch[1], 10) : null;
                if (remaining !== null) {
                    const requestedText = requested === null ? "" : `Requested ${requested} day(s). `;
                    const capText = cap === null ? "" : ` (max cap: ${cap} day(s))`;
                    return `${requestedText}You can extend up to ${remaining} day(s) for this order${capText}.`;
                }
            }
            return detail;
        }
        if (Array.isArray(detail)) {
            const first = detail.find((entry) => typeof entry === "string");
            if (first) {
                return first;
            }
        }
        if (typeof body.message === "string") {
            return body.message;
        }

        for (const [key, value] of Object.entries(body)) {
            if (key === "detail" || key === "message") {
                continue;
            }
            if (typeof value === "string" && value.trim().length > 0) {
                return value;
            }
            if (Array.isArray(value)) {
                const firstString = value.find((entry) => typeof entry === "string");
                if (typeof firstString === "string" && firstString.trim().length > 0) {
                    return firstString;
                }
            }
        }
    }

    return "Request failed. Please try again.";
}

export function pickImage(product: Product, index: number): string {
    const productThumbnailImage = resolveAssetUrl(product.thumbnail_image ?? "");
    if (productThumbnailImage) {
        return productThumbnailImage;
    }

    const productThumbnailUrl = resolveAssetUrl(product.thumbnail_url ?? "");
    if (productThumbnailUrl) {
        return productThumbnailUrl;
    }

    const metadataImageUrl = product.resource_metadata?.image_url;
    if (typeof metadataImageUrl === "string" && metadataImageUrl.trim().length > 0) {
        return resolveAssetUrl(metadataImageUrl);
    }

    const metadataImage = product.resource_metadata?.image;
    if (typeof metadataImage === "string" && metadataImage.trim().length > 0) {
        return resolveAssetUrl(metadataImage);
    }

    const key = `${product.name} ${product.lab_name} ${product.product_type}`.toLowerCase();

    if (key.includes("aws") || key.includes("azure") || key.includes("cloud")) {
        return "https://images.unsplash.com/photo-1534723328310-e82dad3ee43f?auto=format&fit=crop&w=1200&q=80";
    }
    if (key.includes("security") || key.includes("palo") || key.includes("juniper")) {
        return "https://images.unsplash.com/photo-1563986768609-322da13575f3?auto=format&fit=crop&w=1200&q=80";
    }
    if (key.includes("devops") || key.includes("linux") || key.includes("automation")) {
        return "https://images.unsplash.com/photo-1555949963-ff9fe0c870eb?auto=format&fit=crop&w=1200&q=80";
    }
    if (key.includes("network") || key.includes("cisco") || key.includes("sd-wan")) {
        return "https://images.unsplash.com/photo-1581092921461-eab10380b2e8?auto=format&fit=crop&w=1200&q=80";
    }

    return IMAGE_FALLBACKS[index % IMAGE_FALLBACKS.length];
}
