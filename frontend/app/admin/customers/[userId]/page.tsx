"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import {
    ArrowLeft,
    CheckCircle2,
    Loader2,
    Star,
    ChevronRight,
    Ban,
    RotateCcw,
    KeyRound,
    X,
    Shuffle,
    Lock,
    ShieldCheck,
    Clock,
    Globe,
    Mail,
    Phone,
    Briefcase,
} from "lucide-react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import api from "@/lib/api";

// ─── Types ──────────────────────────────────────────────────────────────────

interface CustomerProfile {
    id: string;
    email: string;
    full_name: string;
    first_name: string;
    last_name: string;
    phone: string;
    role: string;
    is_active: boolean;
    email_verified: boolean;
    timezone: string;
    created_at: string;
    updated_at: string;
    last_login: string | null;
}

interface CustomerKPIs {
    lifetime_value_usd: string;
    orders_count: number;
    total_paid_usd: string;
    outstanding_usd: string;
    active_subscription: boolean;
    open_tickets: number;
    labs_booked: number;
    csat_average: number | null;
    flags: string[];
}

interface Overview {
    profile: CustomerProfile;
    kpis: CustomerKPIs;
}

interface PaginatedResponse<T> {
    count: number;
    next: string | null;
    previous: string | null;
    results: T[];
}

// ─── Constants ──────────────────────────────────────────────────────────────

const TABS = ["overview", "orders", "billing", "labs", "support", "feedback", "audit"] as const;
type Tab = (typeof TABS)[number];

const TAB_LABELS: Record<Tab, string> = {
    overview: "Overview",
    orders: "Orders",
    billing: "Billing",
    labs: "Labs",
    support: "Support",
    feedback: "Feedback",
    audit: "Audit",
};

const FLAG_STYLES: Record<string, { label: string; color: string }> = {
    payment_overdue: { label: "Payment Overdue", color: "bg-red-900/40 text-red-300 border-red-700" },
    open_p1_ticket: { label: "Open P1 Ticket", color: "bg-orange-900/40 text-orange-300 border-orange-700" },
    negative_csat: { label: "Negative CSAT", color: "bg-yellow-900/40 text-yellow-300 border-yellow-700" },
    high_value_customer: { label: "High Value", color: "bg-emerald-900/40 text-emerald-300 border-emerald-700" },
};

const ORDER_STATE_COLORS: Record<string, string> = {
    ACTIVE: "text-emerald-400",
    EXTENDED: "text-teal-400",
    PENDING_PAYMENT: "text-yellow-400",
    PAYMENT_CONFIRMED: "text-blue-400",
    PROVISIONING: "text-blue-400",
    PROVISIONING_COMPLETE: "text-blue-400",
    DESTROYED: "text-slate-400",
    CANCELLED: "text-slate-400",
    FAILED: "text-red-400",
};

const TICKET_STATUS_COLORS: Record<string, string> = {
    OPEN: "text-red-400",
    IN_PROGRESS: "text-blue-400",
    SUPPORT_PENDING: "text-yellow-400",
    PENDING_CUSTOMER: "text-orange-400",
    RESOLVED: "text-emerald-400",
    CLOSED: "text-slate-400",
};

const AVATAR_COLORS = [
    "bg-blue-600", "bg-violet-600", "bg-emerald-600", "bg-rose-600",
    "bg-amber-600", "bg-cyan-600", "bg-indigo-600", "bg-teal-600",
];

function avatarColor(id: string): string {
    let hash = 0;
    for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) & 0xffff;
    return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

function getInitials(name: string, email: string): string {
    if (name.trim()) {
        const parts = name.trim().split(" ");
        return parts.length >= 2
            ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
            : parts[0].slice(0, 2).toUpperCase();
    }
    return email.slice(0, 2).toUpperCase();
}

function SectionEmpty({ text }: { text: string }) {
    return <div className="py-16 text-center text-slate-500 text-sm">{text}</div>;
}

function KpiCard({ label, value, valueColor }: { label: string; value: string | number; valueColor?: string }) {
    return (
        <div className="rounded-xl border border-[#1e3a5f] bg-[#0d1f3c] p-4">
            <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-2">{label}</div>
            <div className={`text-2xl font-bold ${valueColor ?? "text-slate-100"}`}>{value}</div>
        </div>
    );
}

// ─── Tab content ─────────────────────────────────────────────────────────────

function OverviewTab({ overview }: { overview: Overview }) {
    const { kpis, profile } = overview;
    return (
        <div className="space-y-5">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <KpiCard label="Lifetime Value" value={`$${parseFloat(kpis.lifetime_value_usd).toFixed(2)}`} />
                <KpiCard label="Orders" value={kpis.orders_count} />
                <KpiCard label="Total Paid" value={`$${parseFloat(kpis.total_paid_usd).toFixed(2)}`} />
                <KpiCard
                    label="Outstanding"
                    value={`$${parseFloat(kpis.outstanding_usd).toFixed(2)}`}
                    valueColor={parseFloat(kpis.outstanding_usd) > 0 ? "text-red-400" : "text-slate-100"}
                />
                <KpiCard label="Labs Booked" value={kpis.labs_booked} />
                <KpiCard
                    label="Open Tickets"
                    value={kpis.open_tickets}
                    valueColor={kpis.open_tickets > 0 ? "text-orange-400" : "text-slate-100"}
                />
                <KpiCard label="CSAT Average" value={kpis.csat_average !== null ? `${kpis.csat_average} / 5` : "—"} />
                <KpiCard
                    label="Active Subscription"
                    value={kpis.active_subscription ? "Yes" : "No"}
                    valueColor={kpis.active_subscription ? "text-emerald-400" : "text-slate-100"}
                />
            </div>

            <div className="rounded-xl border border-[#1e3a5f] bg-[#0a1628] p-5">
                <h3 className="text-sm font-semibold text-slate-200 mb-4">Profile Details</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-0 divide-y divide-[#1e3a5f] md:divide-y-0">
                    {[
                        { icon: Mail, label: "Email", value: profile.email, type: "text" },
                        { icon: Phone, label: "Phone", value: profile.phone || "—", type: "text" },
                        { icon: Briefcase, label: "Role", value: profile.role, type: "badge" },
                        { icon: Globe, label: "Timezone", value: profile.timezone, type: "text" },
                        { icon: ShieldCheck, label: "Email Verified", value: profile.email_verified ? "Yes" : "No", type: profile.email_verified ? "verified" : "text" },
                        { icon: CheckCircle2, label: "Account Status", value: profile.is_active ? "Active" : "Suspended", type: profile.is_active ? "active" : "suspended" },
                        { icon: Clock, label: "Joined", value: new Date(profile.created_at).toLocaleDateString("en-US", { month: "numeric", day: "numeric", year: "numeric" }), type: "text" },
                        { icon: Clock, label: "Last Login", value: profile.last_login ? new Date(profile.last_login).toLocaleString() : "—", type: "text" },
                    ].map(({ icon: Icon, label, value, type }) => (
                        <div key={label} className="flex items-center justify-between py-3 border-b border-[#1e3a5f] last:border-0 px-1 md:odd:pr-8">
                            <div className="flex items-center gap-2 text-slate-400 text-sm min-w-0">
                                <Icon className="w-3.5 h-3.5 flex-shrink-0" />
                                <span>{label}</span>
                            </div>
                            <div className="text-sm font-medium ml-4">
                                {type === "badge" && (
                                    <span className="px-2.5 py-0.5 rounded-md text-xs font-semibold bg-slate-800 text-slate-300 border border-slate-700">{value}</span>
                                )}
                                {type === "verified" && (
                                    <span className="flex items-center gap-1 text-emerald-400">
                                        <CheckCircle2 className="w-3.5 h-3.5" /> {value}
                                    </span>
                                )}
                                {type === "active" && <span className="text-emerald-400">{value}</span>}
                                {type === "suspended" && <span className="text-red-400">{value}</span>}
                                {type === "text" && <span className="text-slate-200">{value}</span>}
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}

function OrdersTab({ userId }: { userId: string }) {
    const router = useRouter();
    const { data, isLoading } = useQuery<PaginatedResponse<any>>({
        queryKey: ["admin", "customer-orders", userId],
        queryFn: async () => (await api.get(`/api/v1/admin/customers/${userId}/orders`)).data,
    });
    if (isLoading) return <div className="py-12 text-center text-slate-400"><Loader2 className="inline w-5 h-5 animate-spin" /></div>;
    if (!data?.results?.length) return <SectionEmpty text="No orders found." />;
    return (
        <div className="rounded-xl border border-[#1e3a5f] overflow-hidden">
            <table className="w-full text-sm">
                <thead className="bg-[#0a1628] border-b border-[#1e3a5f]">
                    <tr>
                        {["Invoice", "Product", "Amount", "State", "Date", ""].map((h) => (
                            <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">{h}</th>
                        ))}
                    </tr>
                </thead>
                <tbody className="divide-y divide-[#1e3a5f] bg-[#060f1e]">
                    {data.results.map((o: any) => (
                        <tr key={o.id} className="hover:bg-[#0a1628] cursor-pointer transition-colors" onClick={() => router.push(`/admin/orders/${o.id}`)}>
                            <td className="px-4 py-3.5 text-slate-400 font-mono text-xs">{o.invoice_number || "—"}</td>
                            <td className="px-4 py-3.5 text-slate-200">{o.product_name || "—"}</td>
                            <td className="px-4 py-3.5 text-slate-200 font-semibold">${o.total_amount_usd}</td>
                            <td className={`px-4 py-3.5 text-xs font-semibold ${ORDER_STATE_COLORS[o.state] ?? "text-slate-300"}`}>{o.state}</td>
                            <td className="px-4 py-3.5 text-slate-500 text-xs">{new Date(o.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</td>
                            <td className="px-4 py-3.5"><ChevronRight className="w-4 h-4 text-slate-600" /></td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function BillingTab({ userId }: { userId: string }) {
    const { data, isLoading } = useQuery<PaginatedResponse<any>>({
        queryKey: ["admin", "customer-billing", userId],
        queryFn: async () => (await api.get(`/api/v1/admin/customers/${userId}/billing`)).data,
    });
    if (isLoading) return <div className="py-12 text-center text-slate-400"><Loader2 className="inline w-5 h-5 animate-spin" /></div>;
    if (!data?.results?.length) return <SectionEmpty text="No invoices found." />;
    return (
        <div className="rounded-xl border border-[#1e3a5f] overflow-hidden">
            <table className="w-full text-sm">
                <thead className="bg-[#0a1628] border-b border-[#1e3a5f]">
                    <tr>
                        {["Invoice #", "Amount", "Order State", "Issued", "PDF"].map((h) => (
                            <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">{h}</th>
                        ))}
                    </tr>
                </thead>
                <tbody className="divide-y divide-[#1e3a5f] bg-[#060f1e]">
                    {data.results.map((inv: any) => (
                        <tr key={inv.id} className="hover:bg-[#0a1628] transition-colors">
                            <td className="px-4 py-3.5 text-slate-300 font-mono text-xs">{inv.invoice_number}</td>
                            <td className="px-4 py-3.5 text-slate-200 font-semibold">${inv.amount_usd}</td>
                            <td className={`px-4 py-3.5 text-xs font-semibold ${ORDER_STATE_COLORS[inv.order_state] ?? "text-slate-300"}`}>{inv.order_state}</td>
                            <td className="px-4 py-3.5 text-slate-500 text-xs">{new Date(inv.issued_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</td>
                            <td className="px-4 py-3.5">
                                {inv.pdf_url
                                    ? <a href={inv.pdf_url} target="_blank" rel="noreferrer" className="text-blue-400 hover:underline text-xs">Download</a>
                                    : <span className="text-slate-600 text-xs">—</span>}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function LabsTab({ userId }: { userId: string }) {
    const { data, isLoading } = useQuery<PaginatedResponse<any>>({
        queryKey: ["admin", "customer-subscriptions", userId],
        queryFn: async () => (await api.get(`/api/v1/admin/customers/${userId}/subscriptions`)).data,
    });
    if (isLoading) return <div className="py-12 text-center text-slate-400"><Loader2 className="inline w-5 h-5 animate-spin" /></div>;
    if (!data?.results?.length) return <SectionEmpty text="No cloud subscriptions found." />;
    return (
        <div className="rounded-xl border border-[#1e3a5f] overflow-hidden">
            <table className="w-full text-sm">
                <thead className="bg-[#0a1628] border-b border-[#1e3a5f]">
                    <tr>
                        {["Plan", "Status", "Period Start", "Period End", "Expires", "Created"].map((h) => (
                            <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">{h}</th>
                        ))}
                    </tr>
                </thead>
                <tbody className="divide-y divide-[#1e3a5f] bg-[#060f1e]">
                    {data.results.map((s: any) => (
                        <tr key={s.id} className="hover:bg-[#0a1628] transition-colors">
                            <td className="px-4 py-3.5 text-slate-200">{s.plan_name || "—"}</td>
                            <td className="px-4 py-3.5">
                                <span className={`text-xs font-semibold ${s.status === "ACTIVE" ? "text-emerald-400" : "text-slate-400"}`}>{s.status}</span>
                            </td>
                            <td className="px-4 py-3.5 text-slate-500 text-xs">{s.billing_period_start ? new Date(s.billing_period_start).toLocaleDateString() : "—"}</td>
                            <td className="px-4 py-3.5 text-slate-500 text-xs">{s.billing_period_end ? new Date(s.billing_period_end).toLocaleDateString() : "—"}</td>
                            <td className="px-4 py-3.5 text-slate-500 text-xs">{s.expires_at ? new Date(s.expires_at).toLocaleDateString() : "—"}</td>
                            <td className="px-4 py-3.5 text-slate-500 text-xs">{new Date(s.created_at).toLocaleDateString()}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function SupportTab({ userId }: { userId: string }) {
    const router = useRouter();
    const { data, isLoading } = useQuery<PaginatedResponse<any>>({
        queryKey: ["admin", "customer-tickets", userId],
        queryFn: async () => (await api.get(`/api/v1/admin/customers/${userId}/tickets`)).data,
    });
    if (isLoading) return <div className="py-12 text-center text-slate-400"><Loader2 className="inline w-5 h-5 animate-spin" /></div>;
    if (!data?.results?.length) return <SectionEmpty text="No support tickets found." />;
    return (
        <div className="rounded-xl border border-[#1e3a5f] overflow-hidden">
            <table className="w-full text-sm">
                <thead className="bg-[#0a1628] border-b border-[#1e3a5f]">
                    <tr>
                        {["Subject", "Priority", "Status", "Assigned To", "SLA", "CSAT", "Created"].map((h) => (
                            <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">{h}</th>
                        ))}
                    </tr>
                </thead>
                <tbody className="divide-y divide-[#1e3a5f] bg-[#060f1e]">
                    {data.results.map((t: any) => (
                        <tr key={t.id} className="hover:bg-[#0a1628] cursor-pointer transition-colors" onClick={() => router.push(`/admin/support?ticket=${t.id}`)}>
                            <td className="px-4 py-3.5 text-slate-200 max-w-xs truncate">{t.subject}</td>
                            <td className="px-4 py-3.5">
                                <span className={`text-xs font-semibold ${t.priority === "URGENT" ? "text-red-400" : t.priority === "HIGH" ? "text-orange-400" : "text-slate-400"}`}>{t.priority}</span>
                            </td>
                            <td className={`px-4 py-3.5 text-xs font-semibold ${TICKET_STATUS_COLORS[t.status] ?? "text-slate-300"}`}>{t.status}</td>
                            <td className="px-4 py-3.5 text-slate-500 text-xs">{t.assigned_to || "Unassigned"}</td>
                            <td className="px-4 py-3.5">
                                {t.sla_breached
                                    ? <span className="text-red-400 text-xs font-semibold">Breached</span>
                                    : <span className="text-emerald-400 text-xs font-semibold">OK</span>}
                            </td>
                            <td className="px-4 py-3.5 text-slate-300 text-xs">{t.csat != null ? `${t.csat}/5` : "—"}</td>
                            <td className="px-4 py-3.5 text-slate-500 text-xs">{new Date(t.created_at).toLocaleDateString()}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function FeedbackTab({ userId }: { userId: string }) {
    const { data, isLoading } = useQuery<{ product_feedback: any[]; support_feedback: any[] }>({
        queryKey: ["admin", "customer-feedback", userId],
        queryFn: async () => (await api.get(`/api/v1/admin/customers/${userId}/feedback`)).data,
    });
    if (isLoading) return <div className="py-12 text-center text-slate-400"><Loader2 className="inline w-5 h-5 animate-spin" /></div>;
    const hasAny = data && (data.product_feedback?.length || data.support_feedback?.length);
    if (!hasAny) return <SectionEmpty text="No feedback found." />;
    return (
        <div className="space-y-6">
            {!!data?.product_feedback?.length && (
                <div>
                    <h3 className="text-sm font-semibold text-slate-300 mb-3">Product Feedback</h3>
                    <div className="space-y-2">
                        {data.product_feedback.map((f: any) => (
                            <div key={f.id} className="flex items-center justify-between rounded-xl border border-[#1e3a5f] bg-[#0a1628] px-4 py-3">
                                <span className="text-slate-300 text-sm">{f.category}</span>
                                <span className="text-slate-500 text-xs">{new Date(f.created_at).toLocaleDateString()}</span>
                            </div>
                        ))}
                    </div>
                </div>
            )}
            {!!data?.support_feedback?.length && (
                <div>
                    <h3 className="text-sm font-semibold text-slate-300 mb-3">Support Experience</h3>
                    <div className="space-y-2">
                        {data.support_feedback.map((f: any) => (
                            <div key={f.id} className="flex items-center justify-between rounded-xl border border-[#1e3a5f] bg-[#0a1628] px-4 py-3">
                                <div className="flex items-center gap-2">
                                    <Star className="w-4 h-4 text-yellow-400" />
                                    <span className="text-slate-300 text-sm">{f.rating != null ? `${f.rating}/5` : "—"}</span>
                                </div>
                                <span className="text-slate-500 text-xs">{new Date(f.created_at).toLocaleDateString()}</span>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}

function AuditTab({ userId }: { userId: string }) {
    const { data, isLoading } = useQuery<PaginatedResponse<any>>({
        queryKey: ["admin", "customer-audit", userId],
        queryFn: async () => (await api.get(`/api/v1/admin/customers/${userId}/audit`)).data,
    });
    if (isLoading) return <div className="py-12 text-center text-slate-400"><Loader2 className="inline w-5 h-5 animate-spin" /></div>;
    if (!data?.results?.length) return <SectionEmpty text="No audit events found." />;
    return (
        <div className="space-y-2">
            {data.results.map((log: any) => (
                <div key={log.id} className="flex items-start justify-between rounded-xl border border-[#1e3a5f] bg-[#0a1628] px-4 py-3">
                    <div>
                        <div className="text-sm text-slate-200 font-medium">{log.event_type}</div>
                        <div className="text-xs text-slate-500 mt-0.5">
                            {log.actor_email && <span>by {log.actor_email} · </span>}
                            {log.triggered_by && <span>{log.triggered_by}</span>}
                            {log.before_state && log.after_state && (
                                <span className="ml-2 text-slate-600">{log.before_state} → {log.after_state}</span>
                            )}
                        </div>
                    </div>
                    <span className="text-xs text-slate-600 flex-shrink-0 ml-4">{new Date(log.created_at).toLocaleString()}</span>
                </div>
            ))}
        </div>
    );
}

// ─── Reset Password Modal ─────────────────────────────────────────────────────

function ResetPasswordModal({
    userId,
    onClose,
    onSuccess,
}: {
    userId: string;
    onClose: () => void;
    onSuccess: (msg: string) => void;
}) {
    const [mode, setMode] = useState<"random" | "manual">("random");
    const [manualPassword, setManualPassword] = useState("");
    const [error, setError] = useState<string | null>(null);

    const mutation = useMutation({
        mutationFn: async () => {
            const payload =
                mode === "random"
                    ? { action: "reset-password-random" }
                    : { action: "reset-password-manual", new_password: manualPassword };
            return (await api.post(`/api/v1/admin/customers/${userId}/actions`, payload)).data;
        },
        onSuccess: (data) => { onSuccess(data.detail); onClose(); },
        onError: (err: any) => { setError(err?.response?.data?.detail ?? "Something went wrong."); },
    });

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
            <div className="w-full max-w-md rounded-xl border border-[#1e3a5f] bg-[#0a1628] shadow-2xl">
                <div className="flex items-center justify-between px-5 py-4 border-b border-[#1e3a5f]">
                    <div className="flex items-center gap-2">
                        <KeyRound className="w-4 h-4 text-blue-400" />
                        <span className="text-sm font-semibold text-slate-100">Reset Customer Password</span>
                    </div>
                    <button onClick={onClose} className="text-slate-500 hover:text-slate-200 transition-colors"><X className="w-4 h-4" /></button>
                </div>
                <div className="p-5 space-y-4">
                    <p className="text-sm text-slate-400">The customer will be emailed their new password immediately. Their active sessions will be invalidated.</p>
                    <div className="flex rounded-lg border border-[#1e3a5f] overflow-hidden">
                        <button onClick={() => setMode("random")} className={`flex-1 flex items-center justify-center gap-2 py-2.5 text-sm font-medium transition-colors ${mode === "random" ? "bg-[#0f2247] text-blue-400" : "bg-transparent text-slate-400 hover:text-slate-200"}`}>
                            <Shuffle className="w-3.5 h-3.5" /> Generate Random
                        </button>
                        <button onClick={() => setMode("manual")} className={`flex-1 flex items-center justify-center gap-2 py-2.5 text-sm font-medium transition-colors border-l border-[#1e3a5f] ${mode === "manual" ? "bg-[#0f2247] text-blue-400" : "bg-transparent text-slate-400 hover:text-slate-200"}`}>
                            <Lock className="w-3.5 h-3.5" /> Set Manually
                        </button>
                    </div>
                    {mode === "random" && (
                        <div className="rounded-lg border border-[#1e3a5f] bg-[#060f1e] px-4 py-3 text-sm text-slate-400">
                            A secure random password will be generated and sent to the customer by email.
                        </div>
                    )}
                    {mode === "manual" && (
                        <div>
                            <label className="block text-xs text-slate-400 mb-1.5">New Password <span className="text-slate-600">(min 8 characters)</span></label>
                            <input
                                type="password"
                                value={manualPassword}
                                onChange={(e) => setManualPassword(e.target.value)}
                                placeholder="Enter new password…"
                                className="w-full px-3 py-2.5 rounded-lg border border-[#325180] bg-[#060f1e] text-slate-100 text-sm placeholder-slate-600 focus:outline-none focus:border-blue-500"
                                autoFocus
                            />
                            {manualPassword.length > 0 && manualPassword.length < 8 && (
                                <p className="text-xs text-red-400 mt-1">Must be at least 8 characters.</p>
                            )}
                        </div>
                    )}
                    {error && <div className="text-xs text-red-400 bg-red-900/20 border border-red-800 rounded px-3 py-2">{error}</div>}
                </div>
                <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-[#1e3a5f]">
                    <button onClick={onClose} className="px-4 py-2 rounded-lg border border-[#1e3a5f] text-slate-300 text-sm hover:bg-[#0f2247] transition-colors">Cancel</button>
                    <button
                        onClick={() => mutation.mutate()}
                        disabled={(mode === "manual" && manualPassword.length < 8) || mutation.isPending}
                        className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium disabled:opacity-50 transition-colors"
                    >
                        {mutation.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        {mode === "random" ? "Generate & Send" : "Set Password & Send"}
                    </button>
                </div>
            </div>
        </div>
    );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function CustomerDetailPage() {
    const params = useParams();
    const router = useRouter();
    const queryClient = useQueryClient();
    const userId = params.userId as string;
    const [activeTab, setActiveTab] = useState<Tab>("overview");
    const [actionMsg, setActionMsg] = useState<string | null>(null);
    const [showResetModal, setShowResetModal] = useState(false);

    const { data: overview, isLoading } = useQuery<Overview>({
        queryKey: ["admin", "customer-overview", userId],
        queryFn: async () => (await api.get(`/api/v1/admin/customers/${userId}/overview`)).data,
    });

    const actionMutation = useMutation({
        mutationFn: async (action: string) =>
            (await api.post(`/api/v1/admin/customers/${userId}/actions`, { action })).data,
        onSuccess: (data) => {
            setActionMsg(data.detail);
            queryClient.invalidateQueries({ queryKey: ["admin", "customer-overview", userId] });
        },
    });

    if (isLoading) {
        return (
            <DashboardLayout>
                <div className="flex items-center justify-center min-h-screen">
                    <Loader2 className="w-8 h-8 animate-spin text-blue-400" />
                </div>
            </DashboardLayout>
        );
    }

    if (!overview) {
        return (
            <DashboardLayout>
                <div className="flex flex-col items-center justify-center min-h-screen gap-4">
                    <p className="text-slate-400">Customer not found.</p>
                    <button onClick={() => router.back()} className="text-blue-400 hover:underline text-sm">Go back</button>
                </div>
            </DashboardLayout>
        );
    }

    const { profile, kpis } = overview;
    const initials = getInitials(profile.full_name, profile.email);
    const color = avatarColor(profile.id);

    return (
        <DashboardLayout hideBreadcrumbs>
            <div className="min-h-screen bg-[#060f1e] p-6">
                {/* Breadcrumb */}
                <nav className="flex items-center gap-1.5 text-xs text-slate-500 mb-4">
                    <button onClick={() => router.push("/admin")} className="hover:text-slate-300 transition-colors">Admin</button>
                    <span>›</span>
                    <button onClick={() => router.push("/admin/customers")} className="hover:text-slate-300 transition-colors">Customers 360</button>
                    <span>›</span>
                    <span className="text-slate-300 font-medium">{profile.full_name || profile.email}</span>
                </nav>

                {/* Back */}
                <button onClick={() => router.push("/admin/customers")} className="flex items-center gap-1.5 text-slate-400 hover:text-slate-200 text-sm mb-5 transition-colors">
                    <ArrowLeft className="w-3.5 h-3.5" /> Back to Customers 360
                </button>

                {/* Header card */}
                <div className="rounded-xl border border-[#1e3a5f] bg-[#0a1628] p-5 mb-5">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div className="flex items-center gap-4">
                            <div className={`w-14 h-14 rounded-xl ${color} flex items-center justify-center flex-shrink-0`}>
                                <span className="text-lg font-bold text-white">{initials}</span>
                            </div>
                            <div>
                                <div className="flex items-center gap-2.5 flex-wrap">
                                    <h1 className="text-xl font-bold text-slate-100">{profile.full_name || profile.email}</h1>
                                    {profile.is_active ? (
                                        <span className="flex items-center gap-1 text-[11px] font-semibold text-emerald-400 border border-emerald-800 bg-emerald-900/30 px-2 py-0.5 rounded-full">
                                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" /> ACTIVE
                                        </span>
                                    ) : (
                                        <span className="flex items-center gap-1 text-[11px] font-semibold text-red-400 border border-red-800 bg-red-900/30 px-2 py-0.5 rounded-full">
                                            <span className="w-1.5 h-1.5 rounded-full bg-red-400" /> SUSPENDED
                                        </span>
                                    )}
                                    {kpis.flags.map((flag) => {
                                        const style = FLAG_STYLES[flag];
                                        return style ? (
                                            <span key={flag} className={`text-[11px] font-semibold border px-2 py-0.5 rounded-full ${style.color}`}>{style.label}</span>
                                        ) : null;
                                    })}
                                </div>
                                <div className="text-sm text-slate-400 mt-1">
                                    {profile.email} · <span className="text-slate-300 font-medium">{profile.role}</span> · {profile.timezone} · Joined {new Date(profile.created_at).toLocaleDateString("en-US", { month: "numeric", day: "numeric", year: "numeric" })}
                                </div>
                            </div>
                        </div>

                        <div className="flex items-center gap-2 flex-shrink-0">
                            {profile.is_active ? (
                                <button
                                    onClick={() => actionMutation.mutate("suspend")}
                                    disabled={actionMutation.isPending}
                                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-800 bg-red-900/20 text-red-300 text-sm font-medium hover:bg-red-900/40 transition-colors disabled:opacity-50"
                                >
                                    <Ban className="w-3.5 h-3.5" /> Suspend
                                </button>
                            ) : (
                                <button
                                    onClick={() => actionMutation.mutate("reactivate")}
                                    disabled={actionMutation.isPending}
                                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-800 bg-emerald-900/20 text-emerald-300 text-sm font-medium hover:bg-emerald-900/40 transition-colors disabled:opacity-50"
                                >
                                    <RotateCcw className="w-3.5 h-3.5" /> Reactivate
                                </button>
                            )}
                            <button
                                onClick={() => setShowResetModal(true)}
                                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#1e3a5f] bg-[#0f2247] text-slate-200 text-sm font-medium hover:bg-[#1e3a5f] transition-colors"
                            >
                                <KeyRound className="w-3.5 h-3.5" /> Reset Password
                            </button>
                        </div>
                    </div>

                    {actionMsg && (
                        <div className="mt-4 text-xs text-emerald-400 bg-emerald-900/20 border border-emerald-800 rounded-lg px-3 py-2.5">
                            {actionMsg}
                        </div>
                    )}
                </div>

                {/* Tabs */}
                <div className="flex border-b border-[#1e3a5f] mb-6 overflow-x-auto">
                    {TABS.map((tab) => (
                        <button
                            key={tab}
                            onClick={() => setActiveTab(tab)}
                            className={`px-5 py-3 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
                                activeTab === tab
                                    ? "border-blue-500 text-blue-400"
                                    : "border-transparent text-slate-400 hover:text-slate-200 hover:border-slate-600"
                            }`}
                        >
                            {TAB_LABELS[tab]}
                        </button>
                    ))}
                </div>

                <div>
                    {activeTab === "overview" && <OverviewTab overview={overview} />}
                    {activeTab === "orders" && <OrdersTab userId={userId} />}
                    {activeTab === "billing" && <BillingTab userId={userId} />}
                    {activeTab === "labs" && <LabsTab userId={userId} />}
                    {activeTab === "support" && <SupportTab userId={userId} />}
                    {activeTab === "feedback" && <FeedbackTab userId={userId} />}
                    {activeTab === "audit" && <AuditTab userId={userId} />}
                </div>
            </div>

            {showResetModal && (
                <ResetPasswordModal
                    userId={userId}
                    onClose={() => setShowResetModal(false)}
                    onSuccess={(msg) => setActionMsg(msg)}
                />
            )}
        </DashboardLayout>
    );
}
