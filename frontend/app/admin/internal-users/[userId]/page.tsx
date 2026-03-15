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
    Pencil,
    Trash2,
    ChevronDown,
    ChevronUp,
} from "lucide-react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { RoleAvatar } from "@/components/ui/Avatar";
import api from "@/lib/api";

// ─── Types ────────────────────────────────────────────────────────────────────

interface InternalUserProfile {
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

interface InternalUserKPIs {
    open_tickets: number;
    resolved_this_month: number;
    sla_breaches: number;
    csat_average: number | null;
    total_assigned: number;
    flags: string[];
}

interface Overview {
    profile: InternalUserProfile;
    kpis: InternalUserKPIs;
}

interface PaginatedResponse<T> {
    count: number;
    results: T[];
}

interface ScheduleData {
    engineer_profile: {
        job_title: string | null;
        location: string | null;
        timezone: string | null;
        hours_per_week: number | null;
    } | null;
    upcoming_assignments: Array<{
        id: string;
        week_start: string;
        day_index: number;
        shift_key: string;
        status: string;
        notes: string;
    }>;
    past_assignments: Array<{
        id: string;
        week_start: string;
        day_index: number;
        shift_key: string;
        status: string;
        notes: string;
    }>;
    swap_history: Array<{
        id: string;
        status: string;
        reason: string;
        requested_by_email: string;
        target_engineer_email: string | null;
        reviewed_by_email: string | null;
        review_notes: string;
        created_at: string;
        reviewed_at: string | null;
    }>;
    online_status: {
        is_on_duty: boolean;
        checked_in_at?: string;
        assignment_id?: string;
    };
}

// ─── Constants ────────────────────────────────────────────────────────────────

const ALL_TABS = ["overview", "tickets", "feedback", "audit", "access", "schedule"] as const;
type Tab = (typeof ALL_TABS)[number];

const TAB_LABELS: Record<Tab, string> = {
    overview: "Overview",
    tickets: "Tickets",
    feedback: "Feedback",
    audit: "Audit",
    access: "Access",
    schedule: "Schedule",
};

const ROLE_STYLES: Record<string, string> = {
    L1_SUPPORT: "bg-blue-900/40 text-blue-300 border-blue-800",
    L2_SUPPORT: "bg-violet-900/40 text-violet-300 border-violet-800",
    ADMIN: "bg-rose-900/40 text-rose-300 border-rose-800",
};

const ROLE_LABELS: Record<string, string> = {
    L1_SUPPORT: "L1 Support",
    L2_SUPPORT: "L2 Support",
    ADMIN: "Admin",
};

const FLAG_STYLES: Record<string, { label: string; color: string }> = {
    high_workload: { label: "High Workload", color: "bg-orange-900/40 text-orange-300 border-orange-700" },
    low_csat: { label: "Low CSAT", color: "bg-yellow-900/40 text-yellow-300 border-yellow-700" },
    inactive_30d: { label: "Inactive 30d+", color: "bg-slate-700/40 text-slate-400 border-slate-600" },
    never_logged_in: { label: "Never Logged In", color: "bg-red-900/40 text-red-300 border-red-700" },
};

const TICKET_STATUS_COLORS: Record<string, string> = {
    OPEN: "text-red-400",
    IN_PROGRESS: "text-blue-400",
    SUPPORT_PENDING: "text-yellow-400",
    PENDING_CUSTOMER: "text-orange-400",
    RESOLVED: "text-emerald-400",
    CLOSED: "text-slate-400",
};

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const SHIFT_STATUS_STYLES: Record<string, string> = {
    CONFIRMED: "bg-emerald-900/40 text-emerald-300 border-emerald-800",
    ACTIVE: "bg-blue-900/40 text-blue-300 border-blue-800",
    PENDING: "bg-yellow-900/40 text-yellow-300 border-yellow-800",
    GAP: "bg-red-900/40 text-red-300 border-red-800",
};

const SWAP_STATUS_STYLES: Record<string, string> = {
    PENDING: "bg-yellow-900/40 text-yellow-300 border-yellow-800",
    APPROVED: "bg-emerald-900/40 text-emerald-300 border-emerald-800",
    REJECTED: "bg-red-900/40 text-red-300 border-red-800",
    CANCELLED: "bg-slate-700/40 text-slate-400 border-slate-600",
};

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

// ─── Tab content ──────────────────────────────────────────────────────────────

function OverviewTab({ overview }: { overview: Overview }) {
    const { kpis, profile } = overview;
    return (
        <div className="space-y-5">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <KpiCard
                    label="Open Tickets"
                    value={kpis.open_tickets}
                    valueColor={kpis.open_tickets > 0 ? "text-amber-400" : "text-slate-100"}
                />
                <KpiCard label="Resolved This Month" value={kpis.resolved_this_month} valueColor="text-emerald-400" />
                <KpiCard
                    label="SLA Breaches"
                    value={kpis.sla_breaches}
                    valueColor={kpis.sla_breaches > 0 ? "text-red-400" : "text-slate-100"}
                />
                <KpiCard
                    label="CSAT Average"
                    value={kpis.csat_average !== null ? `${kpis.csat_average} / 5` : "—"}
                    valueColor={kpis.csat_average !== null && kpis.csat_average < 3 ? "text-red-400" : undefined}
                />
                <KpiCard label="Total Assigned" value={kpis.total_assigned} />
                <KpiCard label="—" value="—" />
                <KpiCard label="—" value="—" />
                <KpiCard label="—" value="—" />
            </div>

            <div className="rounded-xl border border-[#1e3a5f] bg-[#0a1628] p-5">
                <h3 className="text-sm font-semibold text-slate-200 mb-4">Profile Details</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-0 divide-y divide-[#1e3a5f] md:divide-y-0">
                    {[
                        { icon: Mail, label: "Email", value: profile.email, type: "text" },
                        { icon: Phone, label: "Phone", value: profile.phone || "—", type: "text" },
                        { icon: Briefcase, label: "Role", value: ROLE_LABELS[profile.role] ?? profile.role, type: "badge" },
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
                                    <span className={`px-2.5 py-0.5 rounded-md text-xs font-semibold border ${ROLE_STYLES[profile.role] ?? "bg-slate-800 text-slate-300 border-slate-700"}`}>{value}</span>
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

function TicketsTab({ userId }: { userId: string }) {
    const router = useRouter();
    const { data, isLoading } = useQuery<PaginatedResponse<any>>({
        queryKey: ["admin", "internal-user-tickets", userId],
        queryFn: async () => (await api.get(`/api/v1/admin/internal-users/${userId}/tickets`)).data,
    });
    if (isLoading) return <div className="py-12 text-center text-slate-400"><Loader2 className="inline w-5 h-5 animate-spin" /></div>;
    if (!data?.results?.length) return <SectionEmpty text="No tickets assigned." />;
    return (
        <div className="rounded-xl border border-[#1e3a5f] overflow-hidden">
            <table className="w-full text-sm">
                <thead className="bg-[#0a1628] border-b border-[#1e3a5f]">
                    <tr>
                        {["Subject", "Priority", "Status", "Customer", "SLA", "CSAT", "Created", ""].map((h) => (
                            <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">{h}</th>
                        ))}
                    </tr>
                </thead>
                <tbody className="divide-y divide-[#1e3a5f] bg-[#060f1e]">
                    {data.results.map((t: any) => (
                        <tr key={t.id} className="hover:bg-[#0a1628] cursor-pointer transition-colors" onClick={() => router.push(`/admin/support`)}>
                            <td className="px-4 py-3.5 text-slate-200 max-w-xs truncate">{t.subject}</td>
                            <td className="px-4 py-3.5">
                                <span className={`text-xs font-semibold ${t.priority === "URGENT" ? "text-red-400" : t.priority === "HIGH" ? "text-orange-400" : "text-slate-400"}`}>{t.priority}</span>
                            </td>
                            <td className={`px-4 py-3.5 text-xs font-semibold ${TICKET_STATUS_COLORS[t.status] ?? "text-slate-300"}`}>{t.status}</td>
                            <td className="px-4 py-3.5 text-slate-400 text-xs">{t.customer_email || "—"}</td>
                            <td className="px-4 py-3.5">
                                {t.sla_breached
                                    ? <span className="text-red-400 text-xs font-semibold">Breached</span>
                                    : <span className="text-emerald-400 text-xs font-semibold">OK</span>}
                            </td>
                            <td className="px-4 py-3.5 text-slate-300 text-xs">{t.csat != null ? `${t.csat}/5` : "—"}</td>
                            <td className="px-4 py-3.5 text-slate-500 text-xs">{new Date(t.created_at).toLocaleDateString()}</td>
                            <td className="px-4 py-3.5"><ChevronRight className="w-4 h-4 text-slate-600" /></td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function FeedbackTab({ userId }: { userId: string }) {
    const { data, isLoading } = useQuery<{ avg_rating: number | null; total_ratings: number; negative_count: number; recent: any[] }>({
        queryKey: ["admin", "internal-user-feedback", userId],
        queryFn: async () => (await api.get(`/api/v1/admin/internal-users/${userId}/feedback`)).data,
    });
    if (isLoading) return <div className="py-12 text-center text-slate-400"><Loader2 className="inline w-5 h-5 animate-spin" /></div>;
    if (!data) return <SectionEmpty text="No feedback data." />;
    return (
        <div className="space-y-5">
            {/* Summary cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="rounded-xl border border-[#1e3a5f] bg-[#0d1f3c] p-4">
                    <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-2">Avg CSAT</div>
                    <div className={`text-2xl font-bold flex items-center gap-1 ${data.avg_rating !== null && data.avg_rating < 3 ? "text-red-400" : "text-slate-100"}`}>
                        {data.avg_rating !== null ? (
                            <><Star className="w-5 h-5 text-yellow-400 fill-yellow-400" /> {data.avg_rating} / 5</>
                        ) : "—"}
                    </div>
                </div>
                <div className="rounded-xl border border-[#1e3a5f] bg-[#0d1f3c] p-4">
                    <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-2">Total Ratings</div>
                    <div className="text-2xl font-bold text-slate-100">{data.total_ratings}</div>
                </div>
                <div className="rounded-xl border border-[#1e3a5f] bg-[#0d1f3c] p-4">
                    <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-2">Negative Ratings</div>
                    <div className={`text-2xl font-bold ${data.negative_count > 0 ? "text-red-400" : "text-slate-100"}`}>{data.negative_count}</div>
                </div>
            </div>

            {/* Recent feedback list */}
            {data.recent.length > 0 && (
                <div>
                    <h3 className="text-sm font-semibold text-slate-300 mb-3">Recent Feedback</h3>
                    <div className="space-y-2">
                        {data.recent.map((f: any) => (
                            <div key={f.id} className="flex items-center justify-between rounded-xl border border-[#1e3a5f] bg-[#0a1628] px-4 py-3">
                                <div className="flex items-center gap-3">
                                    <div className="flex items-center gap-1">
                                        {[1, 2, 3, 4, 5].map((s) => (
                                            <Star key={s} className={`w-3.5 h-3.5 ${s <= (f.rating ?? 0) ? "text-yellow-400 fill-yellow-400" : "text-slate-600"}`} />
                                        ))}
                                    </div>
                                    <span className="text-slate-400 text-xs truncate max-w-xs">{f.ticket_subject || "—"}</span>
                                </div>
                                <span className="text-xs text-slate-600 flex-shrink-0 ml-4">{new Date(f.created_at).toLocaleDateString()}</span>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {data.recent.length === 0 && <SectionEmpty text="No feedback received yet." />}
        </div>
    );
}

function AuditTab({ userId }: { userId: string }) {
    const { data, isLoading } = useQuery<PaginatedResponse<any>>({
        queryKey: ["admin", "internal-user-audit", userId],
        queryFn: async () => (await api.get(`/api/v1/admin/internal-users/${userId}/audit`)).data,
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
                            {log.triggered_by && <span>{log.triggered_by}</span>}
                            {log.before_state && log.after_state && (
                                <span className="ml-2 text-slate-600">{JSON.stringify(log.before_state)} → {JSON.stringify(log.after_state)}</span>
                            )}
                        </div>
                    </div>
                    <span className="text-xs text-slate-600 flex-shrink-0 ml-4">{new Date(log.created_at).toLocaleString()}</span>
                </div>
            ))}
        </div>
    );
}

function AccessTab({ profile }: { profile: InternalUserProfile }) {
    return (
        <div className="rounded-xl border border-[#1e3a5f] bg-[#0a1628] p-5">
            <h3 className="text-sm font-semibold text-slate-200 mb-4">Access & Identity</h3>
            <div className="space-y-0 divide-y divide-[#1e3a5f]">
                {[
                    { label: "Primary Role", value: ROLE_LABELS[profile.role] ?? profile.role, type: "role" },
                    { label: "Account Status", value: profile.is_active ? "Active" : "Suspended", type: profile.is_active ? "active" : "suspended" },
                    { label: "Email Verified", value: profile.email_verified ? "Yes" : "No", type: profile.email_verified ? "verified" : "text" },
                    { label: "Last Login", value: profile.last_login ? new Date(profile.last_login).toLocaleString() : "Never", type: "text" },
                    { label: "Account Created", value: new Date(profile.created_at).toLocaleString(), type: "text" },
                    { label: "Last Updated", value: new Date(profile.updated_at).toLocaleString(), type: "text" },
                ].map(({ label, value, type }) => (
                    <div key={label} className="flex items-center justify-between py-3.5">
                        <span className="text-sm text-slate-400">{label}</span>
                        <span className="text-sm font-medium ml-4">
                            {type === "role" && (
                                <span className={`px-2.5 py-0.5 rounded-md text-xs font-semibold border ${ROLE_STYLES[profile.role] ?? "bg-slate-800 text-slate-300 border-slate-700"}`}>{value}</span>
                            )}
                            {type === "active" && <span className="text-emerald-400">{value}</span>}
                            {type === "suspended" && <span className="text-red-400">{value}</span>}
                            {type === "verified" && <span className="flex items-center gap-1 text-emerald-400"><CheckCircle2 className="w-3.5 h-3.5" />{value}</span>}
                            {type === "text" && <span className="text-slate-200">{value}</span>}
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
}

// ─── Assignment Table ──────────────────────────────────────────────────────────

const SHIFT_CELL_STYLES: Record<string, string> = {
    MORNING: "border-amber-500/40 bg-amber-500/10 text-amber-200",
    AFTERNOON: "border-blue-500/40 bg-blue-500/10 text-blue-200",
    NIGHT: "border-violet-500/40 bg-violet-500/10 text-violet-200",
};

function WeekCalendarGrid({ assignments }: { assignments: ScheduleData["upcoming_assignments"] }) {
    // Group by week_start
    const weeks = Array.from(new Set(assignments.map((a) => a.week_start))).sort();
    if (weeks.length === 0) return <SectionEmpty text="No shifts scheduled." />;
    return (
        <div className="space-y-4">
            {weeks.map((weekStart) => {
                const weekAssignments = assignments.filter((a) => a.week_start === weekStart);
                const weekDate = new Date(weekStart);
                const weekLabel = weekDate.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
                return (
                    <div key={weekStart} className="rounded-xl border border-[#1e3a5f] overflow-hidden">
                        <div className="bg-[#0a1628] border-b border-[#1e3a5f] px-4 py-2.5">
                            <span className="text-xs font-semibold text-slate-400">Week of {weekLabel}</span>
                        </div>
                        <div className="grid grid-cols-7 divide-x divide-[#1e3a5f] bg-[#060f1e]">
                            {DAY_NAMES.map((day, idx) => {
                                const cell = weekAssignments.find((a) => a.day_index === idx);
                                return (
                                    <div key={day} className="flex flex-col min-h-[80px]">
                                        <div className="px-2 py-1.5 border-b border-[#1e3a5f] bg-[#0a1628]">
                                            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{day}</span>
                                        </div>
                                        <div className="flex-1 p-1.5">
                                            {cell ? (
                                                <div className={`rounded-lg border px-2 py-1.5 text-center ${SHIFT_CELL_STYLES[cell.shift_key] ?? "border-slate-600 bg-slate-700/20 text-slate-300"}`}>
                                                    <p className="text-[10px] font-bold uppercase tracking-wider">{cell.shift_key.slice(0, 3)}</p>
                                                    <p className="mt-0.5 text-[10px] opacity-70">{cell.status}</p>
                                                </div>
                                            ) : (
                                                <div className="h-full rounded-lg border border-dashed border-[#1e3a5f] opacity-30" />
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

function AssignmentTable({ assignments }: { assignments: ScheduleData["upcoming_assignments"] }) {
    return (
        <div className="rounded-xl border border-[#1e3a5f] overflow-hidden">
            <table className="w-full text-sm">
                <thead className="bg-[#0a1628] border-b border-[#1e3a5f]">
                    <tr>
                        {["Week Start", "Day", "Shift", "Status", "Notes"].map((h) => (
                            <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">{h}</th>
                        ))}
                    </tr>
                </thead>
                <tbody className="divide-y divide-[#1e3a5f] bg-[#060f1e]">
                    {assignments.map((a) => (
                        <tr key={a.id} className="hover:bg-[#0a1628] transition-colors">
                            <td className="px-4 py-3.5 text-slate-300 text-xs">{new Date(a.week_start).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</td>
                            <td className="px-4 py-3.5 text-slate-200 text-sm font-medium">{DAY_NAMES[a.day_index] ?? a.day_index}</td>
                            <td className="px-4 py-3.5 text-slate-300 text-xs font-semibold">{a.shift_key}</td>
                            <td className="px-4 py-3.5">
                                <span className={`px-2 py-0.5 rounded-md text-xs font-semibold border ${SHIFT_STATUS_STYLES[a.status] ?? "bg-slate-700/40 text-slate-400 border-slate-600"}`}>
                                    {a.status}
                                </span>
                            </td>
                            <td className="px-4 py-3.5 text-slate-500 text-xs max-w-xs truncate">{a.notes || "—"}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

// ─── Schedule Tab ──────────────────────────────────────────────────────────────

function ScheduleTab({ userId }: { userId: string }) {
    const [pastExpanded, setPastExpanded] = useState(false);

    const { data, isLoading } = useQuery<ScheduleData>({
        queryKey: ["admin", "internal-user-schedule", userId],
        queryFn: async () => (await api.get(`/api/v1/admin/internal-users/${userId}/schedule`)).data,
    });

    if (isLoading) return <div className="py-12 text-center text-slate-400"><Loader2 className="inline w-5 h-5 animate-spin" /></div>;
    if (!data) return <SectionEmpty text="No schedule data available." />;

    const { online_status, engineer_profile, upcoming_assignments, past_assignments, swap_history } = data;

    return (
        <div className="space-y-5">

            {/* On Duty Banner */}
            {online_status.is_on_duty && (
                <div className="flex items-center gap-3 rounded-xl border border-emerald-800 bg-emerald-900/20 px-5 py-3.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse flex-shrink-0" />
                    <span className="text-sm font-semibold text-emerald-300">
                        Currently On Duty
                        {online_status.checked_in_at && (
                            <span className="font-normal text-emerald-400/80">
                                {" "}— checked in at {new Date(online_status.checked_in_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                            </span>
                        )}
                    </span>
                </div>
            )}

            {/* Engineer Profile Card */}
            {engineer_profile && (
                <div className="rounded-xl border border-[#1e3a5f] bg-[#0a1628] p-5">
                    <div className="flex items-center justify-between mb-4">
                        <h3 className="text-sm font-semibold text-slate-200">Engineer Profile</h3>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-0 divide-y divide-[#1e3a5f] md:divide-y-0">
                        {[
                            { label: "Job Title", value: engineer_profile.job_title || "—" },
                            { label: "Location", value: engineer_profile.location || "—" },
                            { label: "Timezone", value: engineer_profile.timezone || "—" },
                            { label: "Hours / Week", value: engineer_profile.hours_per_week != null ? `${engineer_profile.hours_per_week}h` : "—" },
                        ].map(({ label, value }) => (
                            <div key={label} className="flex items-center justify-between py-3 border-b border-[#1e3a5f] last:border-0 px-1 md:odd:pr-8">
                                <span className="text-sm text-slate-400">{label}</span>
                                <span className="text-sm text-slate-200 font-medium ml-4">{value}</span>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Upcoming Shifts — calendar week grid */}
            <div>
                <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-semibold text-slate-300">Upcoming Shifts</h3>
                    <div className="flex items-center gap-3 text-[10px] text-slate-500">
                        <span className="flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-sm bg-amber-500/60" />Morning</span>
                        <span className="flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-sm bg-blue-500/60" />Afternoon</span>
                        <span className="flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-sm bg-violet-500/60" />Night</span>
                    </div>
                </div>
                {upcoming_assignments.length > 0
                    ? <WeekCalendarGrid assignments={upcoming_assignments} />
                    : <SectionEmpty text="No upcoming shifts scheduled." />
                }
            </div>

            {/* Past Shifts — collapsible */}
            <div>
                <button
                    onClick={() => setPastExpanded((v) => !v)}
                    className="flex items-center gap-2 w-full text-left group"
                >
                    <h3 className="text-sm font-semibold text-slate-300 group-hover:text-slate-100 transition-colors">
                        Past Shifts ({past_assignments.length})
                    </h3>
                    {pastExpanded
                        ? <ChevronUp className="w-4 h-4 text-slate-500 group-hover:text-slate-300 transition-colors" />
                        : <ChevronDown className="w-4 h-4 text-slate-500 group-hover:text-slate-300 transition-colors" />
                    }
                </button>

                {pastExpanded && (
                    <div className="mt-3">
                        {past_assignments.length > 0
                            ? <AssignmentTable assignments={past_assignments} />
                            : <SectionEmpty text="No past shifts found." />
                        }
                    </div>
                )}
            </div>

            {/* Swap History */}
            <div>
                <h3 className="text-sm font-semibold text-slate-300 mb-3">Swap History</h3>
                {swap_history.length === 0 ? (
                    <SectionEmpty text="No swap history." />
                ) : (
                    <div className="rounded-xl border border-[#1e3a5f] overflow-hidden">
                        <table className="w-full text-sm">
                            <thead className="bg-[#0a1628] border-b border-[#1e3a5f]">
                                <tr>
                                    {["Date", "With", "Reason", "Status", "Review Notes"].map((h) => (
                                        <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">{h}</th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[#1e3a5f] bg-[#060f1e]">
                                {swap_history.map((sw) => {
                                    const otherEmail = sw.target_engineer_email ?? sw.requested_by_email;
                                    return (
                                        <tr key={sw.id} className="hover:bg-[#0a1628] transition-colors">
                                            <td className="px-4 py-3.5 text-slate-400 text-xs whitespace-nowrap">{new Date(sw.created_at).toLocaleDateString()}</td>
                                            <td className="px-4 py-3.5 text-slate-300 text-xs">{otherEmail}</td>
                                            <td className="px-4 py-3.5 text-slate-400 text-xs max-w-xs truncate">{sw.reason || "—"}</td>
                                            <td className="px-4 py-3.5">
                                                <span className={`px-2 py-0.5 rounded-md text-xs font-semibold border ${SWAP_STATUS_STYLES[sw.status] ?? "bg-slate-700/40 text-slate-400 border-slate-600"}`}>
                                                    {sw.status}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3.5 text-slate-500 text-xs max-w-xs truncate">{sw.review_notes || "—"}</td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
}

// ─── Edit Profile Modal ────────────────────────────────────────────────────────

function EditProfileModal({ profile, onClose, onSuccess }: { profile: InternalUserProfile; onClose: () => void; onSuccess: (msg: string) => void }) {
    const queryClient = useQueryClient();
    const [form, setForm] = useState({
        first_name: profile.first_name,
        last_name: profile.last_name,
        phone: profile.phone ?? "",
        timezone: profile.timezone ?? "",
        role: profile.role,
    });
    const [error, setError] = useState<string | null>(null);

    const mutation = useMutation({
        mutationFn: async () =>
            (await api.patch(`/api/v1/admin/internal-users/${profile.id}/overview`, form)).data,
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["admin", "internal-user-overview", profile.id] });
            onSuccess("Profile updated successfully.");
            onClose();
        },
        onError: (err: any) => setError(err?.response?.data?.detail ?? "Something went wrong."),
    });

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
            <div className="w-full max-w-md rounded-xl border border-[#1e3a5f] bg-[#0a1628] shadow-2xl">
                <div className="flex items-center justify-between px-5 py-4 border-b border-[#1e3a5f]">
                    <div className="flex items-center gap-2">
                        <Pencil className="w-4 h-4 text-blue-400" />
                        <span className="text-sm font-semibold text-slate-100">Edit Profile</span>
                    </div>
                    <button onClick={onClose} className="text-slate-500 hover:text-slate-200 transition-colors"><X className="w-4 h-4" /></button>
                </div>
                <div className="p-5 space-y-3">
                    {[
                        { label: "First Name", key: "first_name" as const, type: "text" },
                        { label: "Last Name", key: "last_name" as const, type: "text" },
                        { label: "Phone", key: "phone" as const, type: "text" },
                        { label: "Timezone", key: "timezone" as const, type: "text", placeholder: "e.g. America/New_York" },
                    ].map(({ label, key, type, placeholder }) => (
                        <div key={key}>
                            <label className="block text-xs text-slate-400 mb-1">{label}</label>
                            <input
                                type={type}
                                value={form[key]}
                                onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                                placeholder={placeholder}
                                className="w-full px-3 py-2.5 rounded-lg border border-[#325180] bg-[#060f1e] text-slate-100 text-sm placeholder-slate-600 focus:outline-none focus:border-blue-500"
                            />
                        </div>
                    ))}
                    <div>
                        <label className="block text-xs text-slate-400 mb-1">Role</label>
                        <select
                            value={form.role}
                            onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
                            className="w-full px-3 py-2.5 rounded-lg border border-[#325180] bg-[#060f1e] text-slate-100 text-sm focus:outline-none focus:border-blue-500"
                        >
                            <option value="L1_SUPPORT">L1 Support</option>
                            <option value="L2_SUPPORT">L2 Support</option>
                            <option value="ADMIN">Admin</option>
                        </select>
                    </div>
                    {error && <div className="text-xs text-red-400 bg-red-900/20 border border-red-800 rounded px-3 py-2">{error}</div>}
                </div>
                <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-[#1e3a5f]">
                    <button onClick={onClose} className="px-4 py-2 rounded-lg border border-[#1e3a5f] text-slate-300 text-sm hover:bg-[#0f2247] transition-colors">Cancel</button>
                    <button
                        onClick={() => mutation.mutate()}
                        disabled={mutation.isPending}
                        className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium disabled:opacity-50 transition-colors"
                    >
                        {mutation.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        Save Changes
                    </button>
                </div>
            </div>
        </div>
    );
}

// ─── Delete Confirm Modal ──────────────────────────────────────────────────────

function DeleteConfirmModal({ profile, onClose, onDeleted }: { profile: InternalUserProfile; onClose: () => void; onDeleted: () => void }) {
    const [error, setError] = useState<string | null>(null);

    const mutation = useMutation({
        mutationFn: async () => api.delete(`/api/v1/admin/internal-users/${profile.id}/delete`),
        onSuccess: onDeleted,
        onError: (err: any) => setError(err?.response?.data?.detail ?? "Something went wrong."),
    });

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-xl border border-red-900 bg-[#0a1628] shadow-2xl">
                <div className="flex items-center justify-between px-5 py-4 border-b border-[#1e3a5f]">
                    <div className="flex items-center gap-2">
                        <Trash2 className="w-4 h-4 text-red-400" />
                        <span className="text-sm font-semibold text-slate-100">Delete Account</span>
                    </div>
                    <button onClick={onClose} className="text-slate-500 hover:text-slate-200 transition-colors"><X className="w-4 h-4" /></button>
                </div>
                <div className="p-5 space-y-3">
                    <p className="text-sm text-slate-300">
                        Are you sure you want to permanently delete <span className="font-semibold text-white">{profile.full_name || profile.email}</span>?
                    </p>
                    <p className="text-xs text-red-400">This action cannot be undone.</p>
                    {error && <div className="text-xs text-red-400 bg-red-900/20 border border-red-800 rounded px-3 py-2">{error}</div>}
                </div>
                <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-[#1e3a5f]">
                    <button onClick={onClose} className="px-4 py-2 rounded-lg border border-[#1e3a5f] text-slate-300 text-sm hover:bg-[#0f2247] transition-colors">Cancel</button>
                    <button
                        onClick={() => mutation.mutate()}
                        disabled={mutation.isPending}
                        className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-700 hover:bg-red-800 text-white text-sm font-medium disabled:opacity-50 transition-colors"
                    >
                        {mutation.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        Delete Account
                    </button>
                </div>
            </div>
        </div>
    );
}

// ─── Reset Password Modal (reused from customer pattern) ──────────────────────

function ResetPasswordModal({ userId, onClose, onSuccess }: { userId: string; onClose: () => void; onSuccess: (msg: string) => void }) {
    const [mode, setMode] = useState<"random" | "manual">("random");
    const [manualPassword, setManualPassword] = useState("");
    const [error, setError] = useState<string | null>(null);

    const mutation = useMutation({
        mutationFn: async () => {
            const payload =
                mode === "random"
                    ? { action: "reset-password-random" }
                    : { action: "reset-password-manual", new_password: manualPassword };
            return (await api.post(`/api/v1/admin/internal-users/${userId}/actions`, payload)).data;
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
                        <span className="text-sm font-semibold text-slate-100">Reset Password</span>
                    </div>
                    <button onClick={onClose} className="text-slate-500 hover:text-slate-200 transition-colors"><X className="w-4 h-4" /></button>
                </div>
                <div className="p-5 space-y-4">
                    <p className="text-sm text-slate-400">The user will be emailed their new password. Their active sessions will be invalidated.</p>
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
                            A secure random password will be generated and sent by email.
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

export default function InternalUserDetailPage() {
    const params = useParams();
    const router = useRouter();
    const queryClient = useQueryClient();
    const userId = params.userId as string;
    const [activeTab, setActiveTab] = useState<Tab>("overview");
    const [actionMsg, setActionMsg] = useState<string | null>(null);
    const [showResetModal, setShowResetModal] = useState(false);
    const [showEditModal, setShowEditModal] = useState(false);
    const [showDeleteModal, setShowDeleteModal] = useState(false);

    const { data: overview, isLoading } = useQuery<Overview>({
        queryKey: ["admin", "internal-user-overview", userId],
        queryFn: async () => (await api.get(`/api/v1/admin/internal-users/${userId}/overview`)).data,
    });

    const actionMutation = useMutation({
        mutationFn: async (action: string) =>
            (await api.post(`/api/v1/admin/internal-users/${userId}/actions`, { action })).data,
        onSuccess: (data) => {
            setActionMsg(data.detail);
            queryClient.invalidateQueries({ queryKey: ["admin", "internal-user-overview", userId] });
        },
    });

    if (isLoading) {
        return (
            <DashboardLayout hideBreadcrumbs>
                <div className="flex items-center justify-center min-h-screen">
                    <Loader2 className="w-8 h-8 animate-spin text-blue-400" />
                </div>
            </DashboardLayout>
        );
    }

    if (!overview) {
        return (
            <DashboardLayout hideBreadcrumbs>
                <div className="flex flex-col items-center justify-center min-h-screen gap-4">
                    <p className="text-slate-400">User not found.</p>
                    <button onClick={() => router.back()} className="text-blue-400 hover:underline text-sm">Go back</button>
                </div>
            </DashboardLayout>
        );
    }

    const { profile, kpis } = overview;

    const isSupport = profile.role === "L1_SUPPORT" || profile.role === "L2_SUPPORT";
    const visibleTabs = ALL_TABS.filter((tab) => tab !== "schedule" || isSupport);

    return (
        <DashboardLayout hideBreadcrumbs>
            <div className="min-h-screen bg-[#060f1e] p-6">
                {/* Breadcrumb */}
                <nav className="flex items-center gap-1.5 text-xs text-slate-500 mb-4">
                    <button onClick={() => router.push("/admin")} className="hover:text-slate-300 transition-colors">Admin</button>
                    <span>›</span>
                    <button onClick={() => router.push("/admin/internal-users")} className="hover:text-slate-300 transition-colors">Internal Users</button>
                    <span>›</span>
                    <span className="text-slate-300 font-medium">{profile.full_name || profile.email}</span>
                </nav>

                {/* Back */}
                <button onClick={() => router.push("/admin/internal-users")} className="flex items-center gap-1.5 text-slate-400 hover:text-slate-200 text-sm mb-5 transition-colors">
                    <ArrowLeft className="w-3.5 h-3.5" /> Back to Internal Users
                </button>

                {/* Header card */}
                <div className="rounded-xl border border-[#1e3a5f] bg-[#0a1628] p-5 mb-5">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div className="flex items-center gap-4">
                            <RoleAvatar role={profile.role as any} seed={profile.full_name || profile.email} size="lg" />
                            <div>
                                <div className="flex items-center gap-2.5 flex-wrap">
                                    <h1 className="text-xl font-bold text-slate-100">{profile.full_name || profile.email}</h1>
                                    <span className={`text-[11px] font-semibold border px-2 py-0.5 rounded-full ${ROLE_STYLES[profile.role] ?? "bg-slate-700/40 text-slate-400 border-slate-600"}`}>
                                        {ROLE_LABELS[profile.role] ?? profile.role}
                                    </span>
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
                                    {profile.email} · Joined {new Date(profile.created_at).toLocaleDateString("en-US", { month: "numeric", day: "numeric", year: "numeric" })}
                                    {profile.last_login && ` · Last login ${new Date(profile.last_login).toLocaleDateString()}`}
                                </div>
                            </div>
                        </div>

                        <div className="flex items-center gap-2 flex-shrink-0 flex-wrap">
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
                            <button
                                onClick={() => setShowEditModal(true)}
                                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-blue-800 bg-blue-900/20 text-blue-300 text-sm font-medium hover:bg-blue-900/40 transition-colors"
                            >
                                <Pencil className="w-3.5 h-3.5" /> Edit Profile
                            </button>
                            <button
                                onClick={() => setShowDeleteModal(true)}
                                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-900 bg-red-950/30 text-red-400 text-sm font-medium hover:bg-red-900/30 transition-colors"
                            >
                                <Trash2 className="w-3.5 h-3.5" /> Delete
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
                    {visibleTabs.map((tab) => (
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
                    {activeTab === "tickets" && <TicketsTab userId={userId} />}
                    {activeTab === "feedback" && <FeedbackTab userId={userId} />}
                    {activeTab === "audit" && <AuditTab userId={userId} />}
                    {activeTab === "access" && <AccessTab profile={profile} />}
                    {activeTab === "schedule" && isSupport && <ScheduleTab userId={userId} />}
                </div>
            </div>

            {showResetModal && (
                <ResetPasswordModal
                    userId={userId}
                    onClose={() => setShowResetModal(false)}
                    onSuccess={(msg) => setActionMsg(msg)}
                />
            )}
            {showEditModal && (
                <EditProfileModal
                    profile={profile}
                    onClose={() => setShowEditModal(false)}
                    onSuccess={(msg) => setActionMsg(msg)}
                />
            )}
            {showDeleteModal && (
                <DeleteConfirmModal
                    profile={profile}
                    onClose={() => setShowDeleteModal(false)}
                    onDeleted={() => router.push("/admin/internal-users")}
                />
            )}
        </DashboardLayout>
    );
}
