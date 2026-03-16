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
import { StatusBadge } from "@/components/ui/StatusBadge";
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

const FLAG_STYLES: Record<string, { label: string; variant: "red" | "amber" | "emerald" | "gray" }> = {
    payment_overdue:      { label: "Payment Overdue",  variant: "red" },
    open_p1_ticket:       { label: "Open P1 Ticket",   variant: "amber" },
    negative_csat:        { label: "Negative CSAT",    variant: "amber" },
    high_value_customer:  { label: "High Value",        variant: "emerald" },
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
    return <div className="py-16 text-center text-sm text-gray-400">{text}</div>;
}

function KpiCard({ label, value, highlight }: { label: string; value: string | number; highlight?: "red" | "amber" | "emerald" }) {
    const valueColor = highlight === "red" ? "text-red-600" : highlight === "amber" ? "text-amber-600" : highlight === "emerald" ? "text-emerald-600" : "text-gray-900";
    return (
        <div className="rounded-xl border border-gray-100 bg-white p-4 shadow-sm">
            <p className="text-xs font-medium uppercase tracking-wide text-gray-400 mb-2">{label}</p>
            <p className={`text-2xl font-bold tabular-nums ${valueColor}`}>{value}</p>
        </div>
    );
}

// ─── Table wrapper ────────────────────────────────────────────────────────────

function TableCard({ headers, children }: { headers: string[]; children: React.ReactNode }) {
    return (
        <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
            <table className="w-full">
                <thead>
                    <tr className="border-b border-gray-50">
                        {headers.map((h) => (
                            <th key={h} className="px-5 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-400">{h}</th>
                        ))}
                    </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">{children}</tbody>
            </table>
        </div>
    );
}

// ─── Tab content ─────────────────────────────────────────────────────────────

function OverviewTab({ overview }: { overview: Overview }) {
    const { kpis, profile } = overview;
    return (
        <div className="space-y-5">
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                <KpiCard label="Lifetime Value" value={`$${parseFloat(kpis.lifetime_value_usd).toFixed(2)}`} />
                <KpiCard label="Orders" value={kpis.orders_count} />
                <KpiCard label="Total Paid" value={`$${parseFloat(kpis.total_paid_usd).toFixed(2)}`} />
                <KpiCard label="Outstanding" value={`$${parseFloat(kpis.outstanding_usd).toFixed(2)}`}
                    highlight={parseFloat(kpis.outstanding_usd) > 0 ? "red" : undefined} />
                <KpiCard label="Labs Booked" value={kpis.labs_booked} />
                <KpiCard label="Open Tickets" value={kpis.open_tickets}
                    highlight={kpis.open_tickets > 0 ? "amber" : undefined} />
                <KpiCard label="CSAT Average" value={kpis.csat_average !== null ? `${kpis.csat_average}/5` : "—"} />
                <KpiCard label="Active Subscription" value={kpis.active_subscription ? "Yes" : "No"}
                    highlight={kpis.active_subscription ? "emerald" : undefined} />
            </div>

            <div className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
                <h3 className="mb-4 text-base font-semibold text-gray-900">Profile Details</h3>
                <div className="divide-y divide-gray-50">
                    {[
                        { icon: Mail,        label: "Email",          value: profile.email },
                        { icon: Phone,       label: "Phone",          value: profile.phone || "—" },
                        { icon: Briefcase,   label: "Role",           value: profile.role },
                        { icon: Globe,       label: "Timezone",       value: profile.timezone },
                        { icon: ShieldCheck, label: "Email Verified", value: profile.email_verified ? "Verified" : "Not verified" },
                        { icon: CheckCircle2,label: "Status",         value: profile.is_active ? "Active" : "Suspended" },
                        { icon: Clock,       label: "Joined",         value: new Date(profile.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) },
                        { icon: Clock,       label: "Last Login",     value: profile.last_login ? new Date(profile.last_login).toLocaleString() : "—" },
                    ].map(({ icon: Icon, label, value }) => (
                        <div key={label} className="flex items-center justify-between py-3">
                            <div className="flex items-center gap-2 text-sm text-gray-500">
                                <Icon className="h-3.5 w-3.5 shrink-0" />
                                <span>{label}</span>
                            </div>
                            <span className="text-sm font-medium text-gray-900">{value}</span>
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
    if (isLoading) return <div className="py-12 text-center text-gray-400"><Loader2 className="inline h-5 w-5 animate-spin" /></div>;
    if (!data?.results?.length) return <SectionEmpty text="No orders found." />;
    return (
        <TableCard headers={["Invoice", "Product", "Amount", "State", "Date", ""]}>
            {data.results.map((o: any) => (
                <tr key={o.id} className="cursor-pointer hover:bg-gray-50 transition-colors" onClick={() => router.push(`/admin/orders/${o.id}`)}>
                    <td className="px-5 py-3.5 font-mono text-xs text-gray-400">{o.invoice_number || "—"}</td>
                    <td className="px-5 py-3.5 text-sm text-gray-700">{o.product_name || "—"}</td>
                    <td className="px-5 py-3.5 text-sm font-semibold tabular-nums text-gray-900">${o.total_amount_usd}</td>
                    <td className="px-5 py-3.5"><StatusBadge status={o.state} /></td>
                    <td className="px-5 py-3.5 text-sm text-gray-400">{new Date(o.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</td>
                    <td className="px-5 py-3.5"><ChevronRight className="h-4 w-4 text-gray-300" /></td>
                </tr>
            ))}
        </TableCard>
    );
}

function BillingTab({ userId }: { userId: string }) {
    const { data, isLoading } = useQuery<PaginatedResponse<any>>({
        queryKey: ["admin", "customer-billing", userId],
        queryFn: async () => (await api.get(`/api/v1/admin/customers/${userId}/billing`)).data,
    });
    if (isLoading) return <div className="py-12 text-center text-gray-400"><Loader2 className="inline h-5 w-5 animate-spin" /></div>;
    if (!data?.results?.length) return <SectionEmpty text="No invoices found." />;
    return (
        <TableCard headers={["Invoice #", "Amount", "State", "Issued", "PDF"]}>
            {data.results.map((inv: any) => (
                <tr key={inv.id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-5 py-3.5 font-mono text-xs text-gray-400">{inv.invoice_number}</td>
                    <td className="px-5 py-3.5 text-sm font-semibold tabular-nums text-gray-900">${inv.amount_usd}</td>
                    <td className="px-5 py-3.5"><StatusBadge status={inv.order_state} /></td>
                    <td className="px-5 py-3.5 text-sm text-gray-400">{new Date(inv.issued_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</td>
                    <td className="px-5 py-3.5">
                        {inv.pdf_url
                            ? <a href={inv.pdf_url} target="_blank" rel="noreferrer" className="text-xs font-medium text-indigo-600 hover:text-indigo-700">Download</a>
                            : <span className="text-xs text-gray-300">—</span>}
                    </td>
                </tr>
            ))}
        </TableCard>
    );
}

function LabsTab({ userId }: { userId: string }) {
    const { data, isLoading } = useQuery<PaginatedResponse<any>>({
        queryKey: ["admin", "customer-subscriptions", userId],
        queryFn: async () => (await api.get(`/api/v1/admin/customers/${userId}/subscriptions`)).data,
    });
    if (isLoading) return <div className="py-12 text-center text-gray-400"><Loader2 className="inline h-5 w-5 animate-spin" /></div>;
    if (!data?.results?.length) return <SectionEmpty text="No cloud subscriptions found." />;
    return (
        <TableCard headers={["Plan", "Status", "Period Start", "Period End", "Expires", "Created"]}>
            {data.results.map((s: any) => (
                <tr key={s.id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-5 py-3.5 text-sm text-gray-700">{s.plan_name || "—"}</td>
                    <td className="px-5 py-3.5"><StatusBadge status={s.status} /></td>
                    <td className="px-5 py-3.5 text-sm text-gray-400">{s.billing_period_start ? new Date(s.billing_period_start).toLocaleDateString() : "—"}</td>
                    <td className="px-5 py-3.5 text-sm text-gray-400">{s.billing_period_end ? new Date(s.billing_period_end).toLocaleDateString() : "—"}</td>
                    <td className="px-5 py-3.5 text-sm text-gray-400">{s.expires_at ? new Date(s.expires_at).toLocaleDateString() : "—"}</td>
                    <td className="px-5 py-3.5 text-sm text-gray-400">{new Date(s.created_at).toLocaleDateString()}</td>
                </tr>
            ))}
        </TableCard>
    );
}

function SupportTab({ userId }: { userId: string }) {
    const router = useRouter();
    const { data, isLoading } = useQuery<PaginatedResponse<any>>({
        queryKey: ["admin", "customer-tickets", userId],
        queryFn: async () => (await api.get(`/api/v1/admin/customers/${userId}/tickets`)).data,
    });
    if (isLoading) return <div className="py-12 text-center text-gray-400"><Loader2 className="inline h-5 w-5 animate-spin" /></div>;
    if (!data?.results?.length) return <SectionEmpty text="No support tickets found." />;
    return (
        <TableCard headers={["Subject", "Priority", "Status", "Assigned To", "SLA", "CSAT", "Created"]}>
            {data.results.map((t: any) => (
                <tr key={t.id} className="cursor-pointer hover:bg-gray-50 transition-colors" onClick={() => router.push(`/admin/support?ticket=${t.id}`)}>
                    <td className="max-w-xs truncate px-5 py-3.5 text-sm text-gray-700">{t.subject}</td>
                    <td className="px-5 py-3.5"><StatusBadge status={t.priority} /></td>
                    <td className="px-5 py-3.5"><StatusBadge status={t.status} /></td>
                    <td className="px-5 py-3.5 text-sm text-gray-400">{t.assigned_to || "Unassigned"}</td>
                    <td className="px-5 py-3.5">
                        <StatusBadge status={t.sla_breached ? "Breached" : "OK"} variant={t.sla_breached ? "red" : "emerald"} />
                    </td>
                    <td className="px-5 py-3.5 text-sm text-gray-600">{t.csat != null ? `${t.csat}/5` : "—"}</td>
                    <td className="px-5 py-3.5 text-sm text-gray-400">{new Date(t.created_at).toLocaleDateString()}</td>
                </tr>
            ))}
        </TableCard>
    );
}

function FeedbackTab({ userId }: { userId: string }) {
    const { data, isLoading } = useQuery<{ product_feedback: any[]; support_feedback: any[] }>({
        queryKey: ["admin", "customer-feedback", userId],
        queryFn: async () => (await api.get(`/api/v1/admin/customers/${userId}/feedback`)).data,
    });
    if (isLoading) return <div className="py-12 text-center text-gray-400"><Loader2 className="inline h-5 w-5 animate-spin" /></div>;
    const hasAny = data && (data.product_feedback?.length || data.support_feedback?.length);
    if (!hasAny) return <SectionEmpty text="No feedback found." />;
    return (
        <div className="space-y-6">
            {!!data?.product_feedback?.length && (
                <div>
                    <h3 className="mb-3 text-sm font-semibold text-gray-900">Product Feedback</h3>
                    <div className="space-y-2">
                        {data.product_feedback.map((f: any) => (
                            <div key={f.id} className="flex items-center justify-between rounded-xl border border-gray-100 bg-white px-4 py-3 shadow-sm">
                                <span className="text-sm text-gray-700">{f.category}</span>
                                <span className="text-xs text-gray-400">{new Date(f.created_at).toLocaleDateString()}</span>
                            </div>
                        ))}
                    </div>
                </div>
            )}
            {!!data?.support_feedback?.length && (
                <div>
                    <h3 className="mb-3 text-sm font-semibold text-gray-900">Support Experience</h3>
                    <div className="space-y-2">
                        {data.support_feedback.map((f: any) => (
                            <div key={f.id} className="flex items-center justify-between rounded-xl border border-gray-100 bg-white px-4 py-3 shadow-sm">
                                <div className="flex items-center gap-2">
                                    <Star className="h-4 w-4 text-amber-400" />
                                    <span className="text-sm text-gray-700">{f.rating != null ? `${f.rating}/5` : "—"}</span>
                                </div>
                                <span className="text-xs text-gray-400">{new Date(f.created_at).toLocaleDateString()}</span>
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
    if (isLoading) return <div className="py-12 text-center text-gray-400"><Loader2 className="inline h-5 w-5 animate-spin" /></div>;
    if (!data?.results?.length) return <SectionEmpty text="No audit events found." />;
    return (
        <div className="space-y-2">
            {data.results.map((log: any) => (
                <div key={log.id} className="flex items-start justify-between rounded-xl border border-gray-100 bg-white px-4 py-3 shadow-sm">
                    <div>
                        <p className="text-sm font-medium text-gray-900">{log.event_type}</p>
                        <p className="mt-0.5 text-xs text-gray-400">
                            {log.actor_email && <span>by {log.actor_email} · </span>}
                            {log.triggered_by && <span>{log.triggered_by}</span>}
                            {log.before_state && log.after_state && (
                                <span className="ml-2 text-gray-300">{log.before_state} → {log.after_state}</span>
                            )}
                        </p>
                    </div>
                    <span className="ml-4 shrink-0 text-xs text-gray-400">{new Date(log.created_at).toLocaleString()}</span>
                </div>
            ))}
        </div>
    );
}

// ─── Reset Password Modal ─────────────────────────────────────────────────────

function ResetPasswordModal({ userId, onClose, onSuccess }: {
    userId: string;
    onClose: () => void;
    onSuccess: (msg: string) => void;
}) {
    const [mode, setMode] = useState<"random" | "manual">("random");
    const [manualPassword, setManualPassword] = useState("");
    const [error, setError] = useState<string | null>(null);

    const mutation = useMutation({
        mutationFn: async () => {
            const payload = mode === "random"
                ? { action: "reset-password-random" }
                : { action: "reset-password-manual", new_password: manualPassword };
            return (await api.post(`/api/v1/admin/customers/${userId}/actions`, payload)).data;
        },
        onSuccess: (data) => { onSuccess(data.detail); onClose(); },
        onError: (err: any) => { setError(err?.response?.data?.detail ?? "Something went wrong."); },
    });

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
            <div className="w-full max-w-md rounded-xl border border-gray-200 bg-white shadow-xl">
                <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
                    <div className="flex items-center gap-2">
                        <KeyRound className="h-4 w-4 text-indigo-600" />
                        <span className="text-sm font-semibold text-gray-900">Reset Customer Password</span>
                    </div>
                    <button onClick={onClose} className="text-gray-400 hover:text-gray-600 transition-colors"><X className="h-4 w-4" /></button>
                </div>
                <div className="space-y-4 p-5">
                    <p className="text-sm text-gray-500">The customer will be emailed their new password. Their active sessions will be invalidated.</p>
                    <div className="flex overflow-hidden rounded-lg border border-gray-200">
                        <button onClick={() => setMode("random")} className={`flex flex-1 items-center justify-center gap-2 py-2.5 text-sm font-medium transition-colors ${mode === "random" ? "bg-indigo-50 text-indigo-600" : "bg-white text-gray-500 hover:bg-gray-50"}`}>
                            <Shuffle className="h-3.5 w-3.5" /> Generate Random
                        </button>
                        <button onClick={() => setMode("manual")} className={`flex flex-1 items-center justify-center gap-2 border-l border-gray-200 py-2.5 text-sm font-medium transition-colors ${mode === "manual" ? "bg-indigo-50 text-indigo-600" : "bg-white text-gray-500 hover:bg-gray-50"}`}>
                            <Lock className="h-3.5 w-3.5" /> Set Manually
                        </button>
                    </div>
                    {mode === "random" && (
                        <div className="rounded-lg border border-gray-100 bg-gray-50 px-4 py-3 text-sm text-gray-500">
                            A secure random password will be generated and sent to the customer by email.
                        </div>
                    )}
                    {mode === "manual" && (
                        <div>
                            <label className="mb-1.5 block text-xs font-medium text-gray-600">New Password <span className="text-gray-400">(min 8 characters)</span></label>
                            <input
                                type="password"
                                value={manualPassword}
                                onChange={(e) => setManualPassword(e.target.value)}
                                placeholder="Enter new password…"
                                className="w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                                autoFocus
                            />
                            {manualPassword.length > 0 && manualPassword.length < 8 && (
                                <p className="mt-1 text-xs text-red-500">Must be at least 8 characters.</p>
                            )}
                        </div>
                    )}
                    {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">{error}</div>}
                </div>
                <div className="flex items-center justify-end gap-2 border-t border-gray-100 px-5 py-4">
                    <button onClick={onClose} className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50 transition-colors">Cancel</button>
                    <button
                        onClick={() => mutation.mutate()}
                        disabled={(mode === "manual" && manualPassword.length < 8) || mutation.isPending}
                        className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50 transition-colors"
                    >
                        {mutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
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
                <div className="flex min-h-screen items-center justify-center">
                    <Loader2 className="h-8 w-8 animate-spin text-indigo-400" />
                </div>
            </DashboardLayout>
        );
    }

    if (!overview) {
        return (
            <DashboardLayout>
                <div className="flex min-h-screen flex-col items-center justify-center gap-4">
                    <p className="text-gray-400">Customer not found.</p>
                    <button onClick={() => router.back()} className="text-sm font-medium text-indigo-600 hover:underline">Go back</button>
                </div>
            </DashboardLayout>
        );
    }

    const { profile, kpis } = overview;
    const initials = getInitials(profile.full_name, profile.email);
    const color = avatarColor(profile.id);

    return (
        <DashboardLayout hideBreadcrumbs>
            <div className="space-y-5">
                {/* Breadcrumb + back */}
                <div>
                    <nav className="mb-2 flex items-center gap-1.5 text-xs text-gray-400">
                        <button onClick={() => router.push("/admin")} className="hover:text-gray-600 transition-colors">Admin</button>
                        <span>›</span>
                        <button onClick={() => router.push("/admin/customers")} className="hover:text-gray-600 transition-colors">Customers 360</button>
                        <span>›</span>
                        <span className="font-medium text-gray-700">{profile.full_name || profile.email}</span>
                    </nav>
                    <button onClick={() => router.push("/admin/customers")} className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700 transition-colors">
                        <ArrowLeft className="h-3.5 w-3.5" /> Back to Customers 360
                    </button>
                </div>

                {/* Profile header card */}
                <div className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
                    <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                        <div className="flex items-center gap-4">
                            <div className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-xl ${color}`}>
                                <span className="text-lg font-bold text-white">{initials}</span>
                            </div>
                            <div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <h1 className="text-xl font-semibold text-gray-900">{profile.full_name || profile.email}</h1>
                                    <StatusBadge status={profile.is_active ? "ACTIVE" : "SUSPENDED"} />
                                    {kpis.flags.map((flag) => {
                                        const style = FLAG_STYLES[flag];
                                        return style ? <StatusBadge key={flag} status={style.label} variant={style.variant} /> : null;
                                    })}
                                </div>
                                <p className="mt-1 text-sm text-gray-500">
                                    {profile.email} · <span className="font-medium text-gray-700">{profile.role}</span> · {profile.timezone} · Joined {new Date(profile.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                                </p>
                            </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                            {profile.is_active ? (
                                <button
                                    onClick={() => actionMutation.mutate("suspend")}
                                    disabled={actionMutation.isPending}
                                    className="flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-sm font-medium text-red-600 hover:bg-red-100 disabled:opacity-50 transition-colors"
                                >
                                    <Ban className="h-3.5 w-3.5" /> Suspend
                                </button>
                            ) : (
                                <button
                                    onClick={() => actionMutation.mutate("reactivate")}
                                    disabled={actionMutation.isPending}
                                    className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-sm font-medium text-emerald-600 hover:bg-emerald-100 disabled:opacity-50 transition-colors"
                                >
                                    <RotateCcw className="h-3.5 w-3.5" /> Reactivate
                                </button>
                            )}
                            <button
                                onClick={() => setShowResetModal(true)}
                                className="flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
                            >
                                <KeyRound className="h-3.5 w-3.5" /> Reset Password
                            </button>
                        </div>
                    </div>

                    {actionMsg && (
                        <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-medium text-emerald-700">
                            {actionMsg}
                        </div>
                    )}
                </div>

                {/* Tabs */}
                <div className="flex overflow-x-auto border-b border-gray-200">
                    {TABS.map((tab) => (
                        <button
                            key={tab}
                            onClick={() => setActiveTab(tab)}
                            className={`whitespace-nowrap border-b-2 px-5 py-3 text-sm font-medium transition-colors ${
                                activeTab === tab
                                    ? "border-indigo-600 text-indigo-600"
                                    : "border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700"
                            }`}
                        >
                            {TAB_LABELS[tab]}
                        </button>
                    ))}
                </div>

                {/* Tab content */}
                <div>
                    {activeTab === "overview"  && <OverviewTab overview={overview} />}
                    {activeTab === "orders"    && <OrdersTab userId={userId} />}
                    {activeTab === "billing"   && <BillingTab userId={userId} />}
                    {activeTab === "labs"      && <LabsTab userId={userId} />}
                    {activeTab === "support"   && <SupportTab userId={userId} />}
                    {activeTab === "feedback"  && <FeedbackTab userId={userId} />}
                    {activeTab === "audit"     && <AuditTab userId={userId} />}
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
