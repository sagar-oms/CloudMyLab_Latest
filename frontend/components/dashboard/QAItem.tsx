import { Check, X, RotateCw, User } from "lucide-react";
import { cn } from "@/lib/utils";

interface QAItemProps {
    label: string;
    description: string;
    status: "PENDING" | "PASSED" | "FAILED" | "RESOLVED";
    checkedBy?: string;
    checkedAt?: string;
}

export function QAItem({ label, description, status, checkedBy, checkedAt }: QAItemProps) {
    return (
        <div className={cn(
            "p-4 rounded-xl border transition-all flex items-start gap-4",
            status === "PENDING" && "bg-slate-900/50 border-slate-800",
            status === "PASSED" && "bg-emerald-500/5 border-emerald-500/20",
            status === "FAILED" && "bg-rose-500/5 border-rose-500/20",
            status === "RESOLVED" && "bg-amber-500/5 border-amber-500/20"
        )}>
            <div className={cn(
                "mt-1 p-2 rounded-lg border",
                status === "PENDING" && "bg-slate-800 border-slate-700 text-slate-500",
                status === "PASSED" && "bg-emerald-500 text-white border-emerald-400",
                status === "FAILED" && "bg-rose-500 text-white border-rose-400",
                status === "RESOLVED" && "bg-amber-500 text-white border-amber-400"
            )}>
                {status === "PENDING" && <RotateCw size={16} className="animate-spin" />}
                {status === "PASSED" && <Check size={16} />}
                {status === "FAILED" && <X size={16} />}
                {status === "RESOLVED" && <Check size={16} />}
            </div>

            <div className="flex-1 space-y-2">
                <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-white tracking-tight">{label}</h4>
                    {checkedBy && (
                        <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500 uppercase tracking-tighter">
                            <User size={12} /> {checkedBy} • {checkedAt}
                        </div>
                    )}
                </div>
                <p className="text-xs text-slate-400 leading-relaxed font-medium">
                    {description}
                </p>

                {status === "PENDING" && (
                    <div className="flex gap-2 pt-2">
                        <button className="px-3 py-1 bg-emerald-600 text-white text-[10px] font-bold rounded-lg hover:bg-emerald-500 transition-colors shadow-lg shadow-emerald-900/20">
                            Pass Item
                        </button>
                        <button className="px-3 py-1 bg-rose-600 text-white text-[10px] font-bold rounded-lg hover:bg-rose-500 transition-colors shadow-lg shadow-rose-900/20">
                            Fail Item
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}
