import { cn } from "@/lib/utils";
import { LucideIcon } from "lucide-react";

const COLOR_MAP = {
    indigo: {
        gradient: "from-indigo-500 to-indigo-700",
        accent: "from-indigo-400 to-indigo-600",
        sub: "text-indigo-600",
        glow: "shadow-indigo-100",
    },
    emerald: {
        gradient: "from-emerald-500 to-emerald-700",
        accent: "from-emerald-400 to-emerald-600",
        sub: "text-emerald-600",
        glow: "shadow-emerald-100",
    },
    violet: {
        gradient: "from-violet-500 to-violet-700",
        accent: "from-violet-400 to-violet-600",
        sub: "text-violet-600",
        glow: "shadow-violet-100",
    },
    amber: {
        gradient: "from-amber-400 to-amber-600",
        accent: "from-amber-300 to-amber-500",
        sub: "text-amber-600",
        glow: "shadow-amber-100",
    },
    sky: {
        gradient: "from-sky-400 to-sky-600",
        accent: "from-sky-300 to-sky-500",
        sub: "text-sky-600",
        glow: "shadow-sky-100",
    },
    rose: {
        gradient: "from-rose-500 to-rose-700",
        accent: "from-rose-400 to-rose-600",
        sub: "text-rose-600",
        glow: "shadow-rose-100",
    },
};

interface StatCardProps {
    label: string;
    value: string | number;
    subLabel?: string;
    icon: LucideIcon;
    color?: keyof typeof COLOR_MAP;
    loading?: boolean;
    className?: string;
}

export function StatCard({
    label,
    value,
    subLabel,
    icon: Icon,
    color = "indigo",
    loading = false,
    className,
}: StatCardProps) {
    const colors = COLOR_MAP[color];

    if (loading) {
        return (
            <div className={cn("relative overflow-hidden bg-white rounded-2xl shadow-sm border border-gray-100 p-5", className)}>
                <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-gray-100 to-gray-200 animate-pulse" />
                <div className="flex justify-between items-start">
                    <div className="space-y-2 flex-1">
                        <div className="h-3 w-24 rounded-full bg-gray-100 animate-pulse" />
                        <div className="h-7 w-16 rounded-full bg-gray-100 animate-pulse" />
                        <div className="h-3 w-20 rounded-full bg-gray-100 animate-pulse" />
                    </div>
                    <div className="h-11 w-11 rounded-xl bg-gray-100 animate-pulse" />
                </div>
            </div>
        );
    }

    return (
        <div className={cn("relative overflow-hidden bg-white rounded-2xl shadow-sm border border-gray-100 p-5 hover:shadow-md transition-shadow duration-200", className)}>
            {/* Colored accent strip */}
            <div className={cn("absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r", colors.accent)} />

            <div className="flex justify-between items-start">
                <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-gray-500">{label}</p>
                    <p className="text-2xl font-bold text-gray-900 mt-1.5 tabular-nums tracking-tight">{value}</p>
                    {subLabel && (
                        <p className={cn("text-xs mt-1.5 font-medium", colors.sub)}>{subLabel}</p>
                    )}
                </div>
                {/* Gradient icon container */}
                <div className={cn(
                    "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br shadow-md",
                    colors.gradient,
                    colors.glow
                )}>
                    <Icon size={20} className="text-white" strokeWidth={1.75} />
                </div>
            </div>
        </div>
    );
}
