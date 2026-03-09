import { ExternalLink, Clock, Server, CheckCircle2, AlertCircle, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";

interface LabCardProps {
    id: string;
    name: string;
    state: "PROVISIONING" | "ACTIVE" | "PENDING_PAYMENT" | "DESTROYED" | "QA_FAILED" | "FAILED";
    expiresAt: string;
    productType: string;
}

export function LabCard({ name, state, expiresAt, productType }: LabCardProps) {
    const isProvisioning = state === "PROVISIONING";

    return (
        <div className="glass-card rounded-2xl p-5 border-slate-800 hover:border-slate-700 transition-colors group relative overflow-hidden">
            {/* State Indicator Bar */}
            <div className={cn(
                "absolute top-0 left-0 bottom-0 w-1",
                state === "ACTIVE" && "bg-emerald-500",
                state === "PROVISIONING" && "bg-primary animate-pulse",
                state === "QA_FAILED" && "bg-amber-500",
                state === "FAILED" && "bg-rose-500"
            )} />

            <div className="flex flex-col gap-4">
                <div className="flex items-start justify-between">
                    <div className="flex flex-col gap-1">
                        <span className="text-[10px] text-slate-500 uppercase font-bold tracking-widest">{productType}</span>
                        <h3 className="text-lg font-bold text-white group-hover:text-primary transition-colors">{name}</h3>
                    </div>
                    <div className={cn(
                        "flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border",
                        state === "ACTIVE" && "bg-emerald-500/10 text-emerald-500 border-emerald-500/20",
                        state === "PROVISIONING" && "bg-primary/10 text-primary border-primary/20",
                        state === "QA_FAILED" && "bg-amber-500/10 text-amber-500 border-amber-500/20"
                    )}>
                        {isProvisioning && <RefreshCw size={10} className="animate-spin" />}
                        {state === "ACTIVE" && <CheckCircle2 size={10} />}
                        {state === "QA_FAILED" && <AlertCircle size={10} />}
                        {state.replace("_", " ")}
                    </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                    <div className="flex items-center gap-2 text-slate-400 text-xs">
                        <Clock size={14} className="text-slate-500" />
                        <span>Expires in 2d 4h</span>
                    </div>
                    <div className="flex items-center gap-2 text-slate-400 text-xs">
                        <Server size={14} className="text-slate-500" />
                        <span>VM-ID: #1429</span>
                    </div>
                </div>

                <div className="flex items-center gap-2 pt-2">
                    {state === "ACTIVE" ? (
                        <>
                            <button className="flex-1 bg-primary text-primary-foreground py-2 rounded-lg text-xs font-bold hover:opacity-90 transition-opacity flex items-center justify-center gap-2 glow-primary">
                                Open Console <ExternalLink size={12} />
                            </button>
                            <button className="px-3 py-2 border border-slate-800 rounded-lg text-xs font-bold hover:bg-slate-900 transition-colors text-slate-400">
                                Extend
                            </button>
                        </>
                    ) : (
                        <div className="w-full bg-slate-900/50 rounded-lg py-2 px-4 text-[10px] font-medium text-slate-500 border border-slate-800/50">
                            {isProvisioning ? "Initializing environment components..." : "Awaiting verification..."}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
