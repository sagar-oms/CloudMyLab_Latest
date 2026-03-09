"use client";

import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { Search, Filter, Download, Zap, Database, ArrowRightLeft } from "lucide-react";

export default function AuditLogPage() {
    const logs = [
        { id: "LOG-8821", time: "2026-03-02 15:42:11", type: "STATE_TRANSITION", actor: "system", orderId: "ORD-9421", before: "PROVISIONING", after: "SUPPORT_QA" },
        { id: "LOG-8820", time: "2026-03-02 15:40:02", type: "PAYMENT_RECEIVED", actor: "stripe", orderId: "ORD-9421", amount: "$150.00" },
        { id: "LOG-8819", time: "2026-03-02 15:35:45", type: "QA_ITEM_PASSED", actor: "admin@cml.io", orderId: "ORD-9418", item: "Console Access" },
        { id: "LOG-8818", time: "2026-03-02 15:32:00", type: "AWX_JOB_STARTED", actor: "system", orderId: "ORD-9430", job: "#721a" },
    ];

    return (
        <DashboardLayout role="ADMIN">
            <div className="space-y-8 max-w-7xl mx-auto">
                <div className="flex items-end justify-between px-1">
                    <div className="space-y-1">
                        <h1 className="text-4xl font-bold tracking-tight text-white">Global Audit Log</h1>
                        <p className="text-slate-400 font-medium">Historical audit trail of all platform, user, and automated events.</p>
                    </div>
                    <div className="flex gap-3">
                        <button className="flex items-center gap-2 px-4 py-2 bg-slate-900 border border-slate-800 rounded-xl text-xs font-bold text-slate-300 hover:text-white transition-all">
                            <Download size={16} /> Export CSV
                        </button>
                    </div>
                </div>

                {/* Powerful Filter Bar */}
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 bg-slate-900/50 p-4 rounded-xl border border-slate-800">
                    <div className="relative md:col-span-2">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-600" size={16} />
                        <input
                            type="text"
                            placeholder="Search by Order ID, Actor, or Metadata..."
                            className="w-full bg-slate-950 border border-slate-800 rounded-lg py-2 pl-10 pr-4 text-xs focus:ring-1 focus:ring-primary focus:outline-none transition-all"
                        />
                    </div>
                    <button className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs font-bold text-slate-400 hover:text-white transition-colors text-left">
                        <div className="flex items-center gap-2"><Filter size={14} /> Event Type</div>
                        <span className="text-[10px] text-primary">All</span>
                    </button>
                    <button className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs font-bold text-slate-400 hover:text-white transition-colors text-left">
                        <div className="flex items-center gap-2"><Zap size={14} /> Actor</div>
                        <span className="text-[10px] text-primary">All</span>
                    </button>
                </div>

                {/* High Density Log Viewer */}
                <div className="glass-card rounded-2xl overflow-hidden border-slate-800 shadow-2xl">
                    <table className="w-full text-left border-collapse">
                        <thead>
                            <tr className="bg-slate-900/80 border-b border-slate-800">
                                <th className="px-6 py-4 text-[10px] font-bold text-slate-500 uppercase tracking-widest">Timestamp (UTC)</th>
                                <th className="px-6 py-4 text-[10px] font-bold text-slate-500 uppercase tracking-widest">Event Type</th>
                                <th className="px-6 py-4 text-[10px] font-bold text-slate-500 uppercase tracking-widest">Actor</th>
                                <th className="px-6 py-4 text-[10px] font-bold text-slate-500 uppercase tracking-widest">Context</th>
                                <th className="px-6 py-4 text-[10px] font-bold text-slate-500 uppercase tracking-widest">Change / Metadata</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/50 font-mono text-[11px]">
                            {logs.map((log) => (
                                <tr key={log.id} className="hover:bg-primary/5 transition-colors group">
                                    <td className="px-6 py-4 text-slate-500">{log.time}</td>
                                    <td className="px-6 py-4">
                                        <span className="flex items-center gap-1.5 font-bold text-slate-300">
                                            {log.type === "STATE_TRANSITION" && <ArrowRightLeft size={12} className="text-indigo-500" />}
                                            {log.type === "PAYMENT_RECEIVED" && <Database size={12} className="text-emerald-500" />}
                                            {log.type === "AWX_JOB_STARTED" && <Zap size={12} className="text-amber-500" />}
                                            {log.type.replace("_", " ")}
                                        </span>
                                    </td>
                                    <td className="px-6 py-4">
                                        <span className="px-2 py-0.5 rounded bg-slate-900 text-slate-400 inline-block font-bold">@{log.actor}</span>
                                    </td>
                                    <td className="px-6 py-4 text-primary font-bold">{log.orderId}</td>
                                    <td className="px-6 py-4">
                                        <div className="flex items-center gap-2 text-slate-500">
                                            {log.before && (
                                                <>
                                                    <span className="text-rose-500/80">{log.before}</span>
                                                    <span>→</span>
                                                    <span className="text-emerald-500/80">{log.after}</span>
                                                </>
                                            )}
                                            {!log.before && <span className="truncate max-w-xs">{JSON.stringify(log)}</span>}
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
        </DashboardLayout>
    );
}
