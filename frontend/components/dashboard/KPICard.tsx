import { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface KPICardProps {
    title: string;
    value: string | number;
    icon: LucideIcon;
    trend?: {
        value: string;
        positive: boolean;
    };
    subtitle?: string;
    glowColor?: "primary" | "success" | "warning";
}

export function KPICard({ title, value, icon: Icon, trend, subtitle, glowColor = "primary" }: KPICardProps) {
    return (
        <div className={cn(
            "glass-card rounded-2xl p-6 flex flex-col gap-4 relative overflow-hidden group hover:scale-[1.02] transition-transform duration-300",
            glowColor === "primary" && "hover:glow-primary",
            glowColor === "success" && "hover:glow-success"
        )}>
            {/* Decorative background glow */}
            <div className={cn(
                "absolute -right-4 -top-4 w-24 h-24 blur-[64px] opacity-10 rounded-full",
                glowColor === "primary" && "bg-primary",
                glowColor === "success" && "bg-emerald-500",
                glowColor === "warning" && "bg-amber-500"
            )} />

            <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-400 uppercase tracking-wider">{title}</span>
                <div className={cn(
                    "p-2 rounded-lg bg-slate-900 border border-slate-800",
                    glowColor === "primary" && "text-primary",
                    glowColor === "success" && "text-emerald-500",
                    glowColor === "warning" && "text-amber-500"
                )}>
                    <Icon size={20} />
                </div>
            </div>

            <div className="flex flex-col gap-1">
                <span className="text-3xl font-bold text-white tabular-nums tracking-tight">{value}</span>
                {trend && (
                    <div className="flex items-center gap-2">
                        <span className={cn(
                            "text-xs font-bold px-2 py-0.5 rounded-full",
                            trend.positive ? "bg-emerald-500/10 text-emerald-500" : "bg-rose-500/10 text-rose-500"
                        )}>
                            {trend.positive ? "+" : ""}{trend.value}
                        </span>
                        <span className="text-[10px] text-slate-500 font-medium uppercase">{subtitle || "from last month"}</span>
                    </div>
                )}
            </div>
        </div>
    );
}
