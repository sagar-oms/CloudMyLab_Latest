import { cn } from "@/lib/utils";

interface StatusBadgeProps {
    status: string;
    variant?: "primary" | "success" | "warning" | "error" | "default";
}

export function StatusBadge({ status, variant = "default" }: StatusBadgeProps) {
    const styles = {
        primary: "bg-primary/10 text-primary border-primary/20",
        success: "bg-emerald-500/10 text-emerald-500 border-emerald-500/20",
        warning: "bg-amber-500/10 text-amber-500 border-amber-500/20",
        error: "bg-rose-500/10 text-rose-500 border-rose-500/20",
        default: "bg-slate-800 text-slate-400 border-slate-700",
    };

    return (
        <span className={cn(
            "px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border",
            styles[variant]
        )}>
            {status.replace("_", " ")}
        </span>
    );
}
