import { cn } from "@/lib/utils";

// Maps order/lab status strings to badge style variants
const STATUS_VARIANT_MAP: Record<string, string> = {
    // Active states
    ACTIVE: "emerald",
    EXTENDED: "emerald",
    READY_FOR_DELIVERY: "blue",
    DELIVERED: "blue",
    // In-progress states
    PROVISIONING: "sky",
    PENDING: "amber",
    PENDING_PAYMENT: "amber",
    AWAITING_PAYMENT: "amber",
    // End states
    FAILED: "red",
    CANCELLED: "gray",
    EXPIRED: "gray",
    ARCHIVED: "gray",
    // Support priorities
    URGENT: "red",
    HIGH: "orange",
    MEDIUM: "amber",
    LOW: "gray",
    // Generic
    OPEN: "blue",
    RESOLVED: "emerald",
    IN_PROGRESS: "sky",
};

const VARIANT_STYLES: Record<string, string> = {
    emerald: "bg-emerald-50 text-emerald-700 border-emerald-200",
    blue: "bg-blue-50 text-blue-700 border-blue-200",
    sky: "bg-sky-50 text-sky-700 border-sky-200",
    amber: "bg-amber-50 text-amber-700 border-amber-200",
    orange: "bg-orange-50 text-orange-700 border-orange-200",
    red: "bg-red-50 text-red-700 border-red-200",
    violet: "bg-violet-50 text-violet-700 border-violet-200",
    indigo: "bg-indigo-50 text-indigo-700 border-indigo-200",
    gray: "bg-gray-100 text-gray-600 border-gray-200",
};

interface StatusBadgeProps {
    status: string;
    variant?: keyof typeof VARIANT_STYLES;
    className?: string;
}

export function StatusBadge({ status, variant, className }: StatusBadgeProps) {
    const resolvedVariant =
        variant ?? STATUS_VARIANT_MAP[status?.toUpperCase()] ?? "gray";
    const style = VARIANT_STYLES[resolvedVariant] ?? VARIANT_STYLES.gray;

    return (
        <span
            className={cn(
                "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium",
                style,
                className
            )}
        >
            {status.replace(/_/g, " ")}
        </span>
    );
}
