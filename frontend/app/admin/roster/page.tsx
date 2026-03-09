"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
    CalendarDays,
    ChevronLeft,
    ChevronRight,
    Clock3,
    Download,
    Info,
    Mail,
    MessageSquare,
    Moon,
    Sun,
    Sunrise,
    UserCheck,
    UserCog,
    Users,
} from "lucide-react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import api from "@/lib/api";
import { AuthUser, isStaffRole } from "@/lib/types";
import { cn } from "@/lib/utils";

type ShiftKey = "morning" | "afternoon" | "night";
type CellState = "CONFIRMED" | "ACTIVE" | "PENDING" | "GAP";
type ViewMode = "DAILY" | "WEEKLY";
type TimelineMode = "BY_ENGINEER" | "BY_SHIFT";

interface ShiftDefinition {
    key: ShiftKey;
    label: string;
    timeRange: string;
}

interface Engineer {
    id: string;
    name: string;
    title: string;
    level: string;
    location: string;
    timezone: string;
    hoursPerWeek: number;
    accentClass: string;
}

interface ShiftCell {
    engineerId: string | null;
    state: CellState;
}

interface TimelineSegment {
    id: string;
    rowKey: string;
    startDay: number;
    endDay: number;
    label: string;
    tone: "blue" | "teal" | "amber" | "violet";
}

interface SwapRequest {
    id: string;
    from: string;
    to: string;
    detail: string;
    dayLabel: string;
    shiftLabel: string;
    status: "NEW" | "REVIEW";
}

interface AlertCard {
    id: string;
    title: string;
    message: string;
    level: "CRITICAL" | "NOTICE";
}

interface RosterMemberApi {
    id: string;
    name: string;
    role: string;
    location: string;
    timezone: string;
    hours_per_week: number;
}

interface RosterSummaryApi {
    week_label: string;
    coverage_percent: number;
    team_load: string;
    pending_gap_slots: number;
    on_shift_now: RosterMemberApi | null;
    standby_engineers: RosterMemberApi[];
    pending_swap_requests: number;
    alerts: AlertCard[];
}

const SHIFT_DEFS: ShiftDefinition[] = [
    { key: "morning", label: "Morning", timeRange: "06:00 - 14:00" },
    { key: "afternoon", label: "Afternoon", timeRange: "14:00 - 22:00" },
    { key: "night", label: "Night", timeRange: "22:00 - 06:00" },
];

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const ENGINEERS: Engineer[] = [
    {
        id: "alex",
        name: "Alex Rivera",
        title: "Lead Network Support Engineer",
        level: "L3",
        location: "Austin, TX",
        timezone: "UTC",
        hoursPerWeek: 40,
        accentClass: "from-[#2c7dff] to-[#39c5ff]",
    },
    {
        id: "jordan",
        name: "Jordan Vance",
        title: "Senior Network Engineer",
        level: "L2",
        location: "Austin, TX",
        timezone: "UTC",
        hoursPerWeek: 40,
        accentClass: "from-[#00c2a8] to-[#00e5d4]",
    },
    {
        id: "sarah",
        name: "Sarah Khan",
        title: "Cloud Support Specialist",
        level: "L2",
        location: "Denver, CO",
        timezone: "UTC",
        hoursPerWeek: 36,
        accentClass: "from-[#8d63ff] to-[#b68cff]",
    },
    {
        id: "marcus",
        name: "Marcus Lee",
        title: "Systems Engineer",
        level: "L1",
        location: "Boston, MA",
        timezone: "UTC",
        hoursPerWeek: 32,
        accentClass: "from-[#f59e0b] to-[#fcd34d]",
    },
    {
        id: "chen",
        name: "Sofia Chen",
        title: "Infra Operations Engineer",
        level: "L2",
        location: "Seattle, WA",
        timezone: "UTC",
        hoursPerWeek: 40,
        accentClass: "from-[#00c2ff] to-[#4f9bff]",
    },
    {
        id: "elena",
        name: "Elena Grayson",
        title: "Security On-Call Engineer",
        level: "L2",
        location: "Chicago, IL",
        timezone: "UTC",
        hoursPerWeek: 40,
        accentClass: "from-[#f43f5e] to-[#fb7185]",
    },
    {
        id: "dimitri",
        name: "Dimitri Solov",
        title: "Automation Specialist",
        level: "L2",
        location: "Remote, EU",
        timezone: "UTC",
        hoursPerWeek: 34,
        accentClass: "from-[#14b8a6] to-[#2dd4bf]",
    },
    {
        id: "amara",
        name: "Amara Okafor",
        title: "Security Specialist",
        level: "L2",
        location: "Remote, UK",
        timezone: "UTC",
        hoursPerWeek: 30,
        accentClass: "from-[#1d4ed8] to-[#2563eb]",
    },
];

const ENGINEER_MAP = new Map(ENGINEERS.map((engineer) => [engineer.id, engineer]));

const WEEKLY_SHIFT_ASSIGNMENTS: Record<ShiftKey, ShiftCell[]> = {
    morning: [
        { engineerId: "sarah", state: "CONFIRMED" },
        { engineerId: "sarah", state: "CONFIRMED" },
        { engineerId: "sarah", state: "CONFIRMED" },
        { engineerId: "marcus", state: "CONFIRMED" },
        { engineerId: "marcus", state: "CONFIRMED" },
        { engineerId: null, state: "GAP" },
        { engineerId: "chen", state: "CONFIRMED" },
    ],
    afternoon: [
        { engineerId: "jordan", state: "ACTIVE" },
        { engineerId: "jordan", state: "CONFIRMED" },
        { engineerId: "jordan", state: "CONFIRMED" },
        { engineerId: "jordan", state: "CONFIRMED" },
        { engineerId: "jordan", state: "CONFIRMED" },
        { engineerId: "chen", state: "CONFIRMED" },
        { engineerId: "chen", state: "CONFIRMED" },
    ],
    night: [
        { engineerId: "elena", state: "PENDING" },
        { engineerId: "elena", state: "CONFIRMED" },
        { engineerId: "elena", state: "CONFIRMED" },
        { engineerId: "elena", state: "CONFIRMED" },
        { engineerId: "dimitri", state: "CONFIRMED" },
        { engineerId: "dimitri", state: "CONFIRMED" },
        { engineerId: "elena", state: "CONFIRMED" },
    ],
};

const TIMELINE_BY_ENGINEER: TimelineSegment[] = [
    { id: "t1", rowKey: "alex", startDay: 0, endDay: 4, label: "Main Shift · 08:00 - 16:00", tone: "blue" },
    { id: "t2", rowKey: "jordan", startDay: 1, endDay: 4, label: "Cloud Ops · 16:00 - 00:00", tone: "teal" },
    { id: "t3", rowKey: "sarah", startDay: 2, endDay: 6, label: "Security On-Call · 00:00 - 08:00", tone: "amber" },
    { id: "t4", rowKey: "chen", startDay: 2, endDay: 4, label: "Lab Maintenance", tone: "violet" },
];

const TIMELINE_BY_SHIFT: TimelineSegment[] = [
    { id: "s1", rowKey: "morning", startDay: 0, endDay: 2, label: "Sarah K. · Confirmed", tone: "blue" },
    { id: "s2", rowKey: "morning", startDay: 3, endDay: 4, label: "Marcus L. · Confirmed", tone: "teal" },
    { id: "s3", rowKey: "afternoon", startDay: 0, endDay: 4, label: "Jordan V. · Active", tone: "amber" },
    { id: "s4", rowKey: "night", startDay: 0, endDay: 3, label: "Elena G. · Confirmed", tone: "violet" },
    { id: "s5", rowKey: "night", startDay: 4, endDay: 5, label: "Dimitri S. · Confirmed", tone: "teal" },
];

const SWAP_REQUESTS: SwapRequest[] = [
    {
        id: "swap-1",
        from: "Sarah K.",
        to: "Jordan V.",
        detail: "Thu, Oct 26 · Evening Shift",
        dayLabel: "Thursday",
        shiftLabel: "Evening",
        status: "NEW",
    },
    {
        id: "swap-2",
        from: "David M.",
        to: "Open Pool",
        detail: "Fri, Oct 27 · All Day (Leave)",
        dayLabel: "Friday",
        shiftLabel: "All Day",
        status: "REVIEW",
    },
];

const ALERTS: AlertCard[] = [
    {
        id: "alert-1",
        title: "Coverage Alert: Sunday Night",
        message: "Shift starting 00:00 (UTC) is currently unassigned. Immediate attention required.",
        level: "CRITICAL",
    },
    {
        id: "alert-2",
        title: "Holiday Schedule Notice",
        message: "Next week is a public holiday in some regions. Confirm availability by Thursday.",
        level: "NOTICE",
    },
];

const QUICK_ACTIONS = ["Edit Availability", "View Shift Logs", "Roster Settings"];

const STANDBY_ENGINEER_IDS = ["amara", "marcus", "chen", "dimitri"];

function loadAuthSnapshot(): { token: string | null; user: AuthUser | null } {
    if (typeof window === "undefined") {
        return { token: null, user: null };
    }

    const token = localStorage.getItem("access_token");
    const rawUser = localStorage.getItem("user");
    if (!rawUser) {
        return { token, user: null };
    }

    try {
        return { token, user: JSON.parse(rawUser) as AuthUser };
    } catch {
        return { token, user: null };
    }
}

function startOfWeek(input: Date): Date {
    const date = new Date(input);
    const day = date.getDay();
    const diffToMonday = (day + 6) % 7;
    date.setDate(date.getDate() - diffToMonday);
    date.setHours(0, 0, 0, 0);
    return date;
}

function addDays(input: Date, days: number): Date {
    const date = new Date(input);
    date.setDate(date.getDate() + days);
    return date;
}

function formatRange(start: Date, end: Date): string {
    const startLabel = start.toLocaleDateString([], { month: "short", day: "numeric" });
    const endLabel = end.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
    return `${startLabel} - ${endLabel}`;
}

function cellTone(state: CellState): string {
    if (state === "ACTIVE") {
        return "border-emerald-500/40 bg-emerald-500/10";
    }
    if (state === "PENDING") {
        return "border-amber-500/40 bg-amber-500/10";
    }
    if (state === "GAP") {
        return "border-sky-500/40 bg-sky-500/10";
    }
    return "border-[#2b476f] bg-[#14284f]";
}

function stateLabel(state: CellState): string {
    if (state === "ACTIVE") {
        return "Active Now";
    }
    if (state === "PENDING") {
        return "Pending Approval";
    }
    if (state === "GAP") {
        return "Critical Gap";
    }
    return "Confirmed";
}

function stateLabelClass(state: CellState): string {
    if (state === "ACTIVE") {
        return "text-emerald-300";
    }
    if (state === "PENDING") {
        return "text-amber-300";
    }
    if (state === "GAP") {
        return "text-sky-300";
    }
    return "text-cyan-300";
}

function timelineToneClass(tone: TimelineSegment["tone"]): string {
    if (tone === "blue") {
        return "border-[#2b7dff] bg-[#1d3f70] text-[#66acff]";
    }
    if (tone === "teal") {
        return "border-[#14b8a6] bg-[#11424b] text-[#31dfd1]";
    }
    if (tone === "amber") {
        return "border-[#f59e0b] bg-[#4c3615] text-[#ffbe4a]";
    }
    return "border-[#8b5cf6] bg-[#31235c] text-[#bc9dff]";
}

function initials(name: string): string {
    const parts = name.trim().split(/\s+/);
    const first = parts[0]?.[0] ?? "";
    const second = parts[1]?.[0] ?? "";
    return `${first}${second}`.toUpperCase();
}

function buildScheduleRowsCsv(weekStart: Date): string {
    const rows: string[] = ["shift,day,date,engineer,state,time_range"];

    SHIFT_DEFS.forEach((shift) => {
        WEEKLY_SHIFT_ASSIGNMENTS[shift.key].forEach((cell, dayIndex) => {
            const engineer = cell.engineerId ? ENGINEER_MAP.get(cell.engineerId)?.name ?? "" : "Unassigned";
            const date = addDays(weekStart, dayIndex).toISOString().slice(0, 10);
            rows.push([
                shift.label,
                DAY_NAMES[dayIndex],
                date,
                engineer,
                stateLabel(cell.state),
                shift.timeRange,
            ].join(","));
        });
    });

    return rows.join("\n");
}

export default function SupportRosterPage() {
    const [authReady, setAuthReady] = useState(false);
    const [hasToken, setHasToken] = useState(false);
    const [isStaff, setIsStaff] = useState(false);
    const [viewMode, setViewMode] = useState<ViewMode>("WEEKLY");
    const [timelineMode, setTimelineMode] = useState<TimelineMode>("BY_ENGINEER");
    const [weekOffset, setWeekOffset] = useState(0);

    useEffect(() => {
        const { token, user } = loadAuthSnapshot();
        setHasToken(Boolean(token));
        setIsStaff(Boolean(user && isStaffRole(user.role)));
        setAuthReady(true);
    }, []);

    const rosterSummaryQuery = useQuery({
        queryKey: ["admin", "support", "roster", "summary"],
        queryFn: async () => {
            const response = await api.get<RosterSummaryApi>("/api/v1/admin/support/roster");
            return response.data;
        },
        enabled: authReady && hasToken && isStaff,
        refetchInterval: 30_000,
    });

    const today = useMemo(() => new Date(), []);
    const baseWeekStart = useMemo(() => startOfWeek(today), [today]);
    const activeWeekStart = useMemo(() => addDays(baseWeekStart, weekOffset * 7), [baseWeekStart, weekOffset]);
    const activeWeekEnd = useMemo(() => addDays(activeWeekStart, 6), [activeWeekStart]);

    const onShift = useMemo(() => {
        if (rosterSummaryQuery.data?.on_shift_now) {
            const profile = rosterSummaryQuery.data.on_shift_now;
            return {
                id: profile.id,
                name: profile.name,
                title: profile.role,
                level: profile.role.includes("ADMIN") ? "L3" : "L2",
                location: profile.location,
                timezone: profile.timezone,
                hoursPerWeek: profile.hours_per_week,
                accentClass: "from-[#2c7dff] to-[#39c5ff]",
            } as Engineer;
        }
        return ENGINEER_MAP.get("jordan");
    }, [rosterSummaryQuery.data]);

    const standbyEngineers = useMemo(() => {
        if (rosterSummaryQuery.data?.standby_engineers?.length) {
            return rosterSummaryQuery.data.standby_engineers.map((member, index) => ({
                id: member.id,
                name: member.name,
                title: member.role,
                level: member.role.includes("ADMIN") ? "L3" : "L2",
                location: member.location,
                timezone: member.timezone,
                hoursPerWeek: member.hours_per_week,
                accentClass: index % 2 === 0 ? "from-[#00c2ff] to-[#4f9bff]" : "from-[#14b8a6] to-[#2dd4bf]",
            })) as Engineer[];
        }
        return STANDBY_ENGINEER_IDS.map((id) => ENGINEER_MAP.get(id)).filter(Boolean) as Engineer[];
    }, [rosterSummaryQuery.data]);

    const totalSlots = SHIFT_DEFS.length * 7;
    const filledSlots = SHIFT_DEFS.reduce((sum, shift) => {
        return sum + WEEKLY_SHIFT_ASSIGNMENTS[shift.key].filter((cell) => cell.engineerId !== null).length;
    }, 0);
    const staticCoveragePct = (filledSlots / totalSlots) * 100;
    const coveragePct = rosterSummaryQuery.data?.coverage_percent ?? staticCoveragePct;

    const alerts = rosterSummaryQuery.data?.alerts?.length ? rosterSummaryQuery.data.alerts : ALERTS;

    const timelineRows = timelineMode === "BY_ENGINEER"
        ? ["alex", "jordan", "sarah", "chen"]
        : SHIFT_DEFS.map((shift) => shift.key);

    const timelineSegments = timelineMode === "BY_ENGINEER" ? TIMELINE_BY_ENGINEER : TIMELINE_BY_SHIFT;

    const exportSchedule = () => {
        const csv = buildScheduleRowsCsv(activeWeekStart);
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `support-roster-${activeWeekStart.toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    if (!authReady) {
        return (
            <DashboardLayout role="L1_SUPPORT">
                <div className="mx-auto max-w-7xl rounded-2xl border border-[#2a3f6a] bg-[#0c1735] p-6 text-slate-300">
                    Initializing support roster...
                </div>
            </DashboardLayout>
        );
    }

    if (!hasToken || !isStaff) {
        return (
            <DashboardLayout role="L1_SUPPORT">
                <div className="mx-auto max-w-7xl rounded-2xl border border-rose-500/40 bg-rose-950/30 p-6 text-rose-200">
                    Staff login required to access support operations roster.
                </div>
            </DashboardLayout>
        );
    }

    return (
        <DashboardLayout role="L1_SUPPORT">
            <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 pb-6">
                <section className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-[#1e335a] bg-[#081430] px-6 py-5">
                    <div>
                        <h1 className="text-5xl font-bold tracking-tight text-white">Support Operations Roster</h1>
                        <p className="mt-1 text-lg text-slate-300">Manage real-time engineer availability and weekly shift distribution.</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                        <div className="inline-flex rounded-xl border border-[#314e7e] bg-[#102349] p-1">
                            {(["DAILY", "WEEKLY"] as const).map((mode) => (
                                <button
                                    key={mode}
                                    type="button"
                                    onClick={() => setViewMode(mode)}
                                    className={cn(
                                        "rounded-lg px-4 py-2 text-sm font-semibold",
                                        viewMode === mode
                                            ? "bg-[#2f7dff] text-white"
                                            : "text-slate-300"
                                    )}
                                >
                                    {mode === "DAILY" ? "Daily View" : "Weekly View"}
                                </button>
                            ))}
                        </div>
                        <button
                            type="button"
                            onClick={exportSchedule}
                            className="inline-flex items-center gap-2 rounded-xl bg-[#2f7dff] px-5 py-2.5 text-sm font-semibold text-white"
                        >
                            <Download size={14} />
                            Export Schedule
                        </button>
                    </div>
                </section>

                <section className="grid gap-6 xl:grid-cols-[1.35fr_0.65fr]">
                    <article className="rounded-2xl border border-[#1e335a] bg-[#081430] p-5">
                        <h2 className="inline-flex items-center gap-2 text-3xl font-semibold text-white">
                            <span className="inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
                            On-Shift Now
                        </h2>
                        {onShift && (
                            <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#2d456f] bg-[#102347] p-4">
                                <div className="flex items-center gap-4">
                                    <div className="relative">
                                        <div className={cn("flex h-20 w-20 items-center justify-center rounded-2xl bg-gradient-to-br text-xl font-bold text-white", onShift.accentClass)}>
                                            {initials(onShift.name)}
                                        </div>
                                        <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 rounded-full border border-emerald-500/70 bg-emerald-500/20 px-3 py-0.5 text-[11px] font-bold text-emerald-300">
                                            ACTIVE
                                        </span>
                                    </div>
                                    <div>
                                        <p className="text-4xl font-semibold text-white">{onShift.name}</p>
                                        <p className="text-xl text-slate-300">{onShift.title} · Afternoon Shift</p>
                                        <div className="mt-2 flex flex-wrap items-center gap-4 text-sm text-slate-400">
                                            <span className="inline-flex items-center gap-1"><Clock3 size={14} />14:00 - 22:00</span>
                                            <span className="inline-flex items-center gap-1"><CalendarDays size={14} />{onShift.location}</span>
                                        </div>
                                    </div>
                                </div>
                                <div className="flex flex-wrap gap-2">
                                    <button className="rounded-xl border border-[#304c7c] bg-[#132a54] p-3 text-slate-200" type="button">
                                        <MessageSquare size={18} />
                                    </button>
                                    <button className="rounded-xl border border-[#304c7c] bg-[#132a54] px-5 py-3 text-sm font-semibold text-slate-100" type="button">
                                        Transfer Shift
                                    </button>
                                </div>
                            </div>
                        )}
                    </article>

                    <div className="space-y-4">
                        <article className="rounded-2xl border border-[#1e335a] bg-[#081430] p-5">
                            <div className="flex items-center justify-between">
                                <h3 className="text-sm font-semibold uppercase tracking-[0.12em] text-slate-300">Available Standby</h3>
                                <span className="rounded-full border border-[#3563a8] bg-[#12386c] px-3 py-1 text-xs font-semibold text-[#8db7ff]">
                                    {standbyEngineers.length} Engineers
                                </span>
                            </div>
                            <div className="mt-4 space-y-3">
                                {standbyEngineers.map((engineer) => (
                                    <div key={engineer.id} className="flex items-center gap-3">
                                        <div className={cn("flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br text-sm font-bold text-white", engineer.accentClass)}>
                                            {initials(engineer.name)}
                                        </div>
                                        <div>
                                            <p className="text-sm font-semibold text-slate-100">{engineer.name}</p>
                                            <p className="text-xs text-slate-400">{engineer.title}</p>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </article>

                        <article className="rounded-2xl border border-[#1e335a] bg-[#081430] p-5">
                            <h3 className="inline-flex items-center gap-2 text-2xl font-semibold text-[#6fa9ff]">
                                <Info size={17} />
                                Roster Health
                            </h3>
                            <div className="mt-3">
                                <div className="flex items-center justify-between text-sm text-slate-300">
                                    <span>Shift Coverage</span>
                                    <span className="font-semibold text-white">{coveragePct.toFixed(1)}%</span>
                                </div>
                                <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#1a2d52]">
                                    <div className="h-full rounded-full bg-gradient-to-r from-[#2f7dff] to-[#34d3ff]" style={{ width: `${coveragePct}%` }} />
                                </div>
                                <p className="mt-3 text-sm text-slate-400">
                                    Saturday morning remains unassigned. Consider promoting a standby engineer.
                                </p>
                                <button type="button" className="mt-4 w-full rounded-xl border border-[#2f5da0] bg-[#0f2f5a] py-2.5 text-sm font-semibold text-[#82b3ff]">
                                    Rebalance Schedule
                                </button>
                            </div>
                        </article>

                        <article className="rounded-2xl border border-[#1e335a] bg-[#081430] p-5">
                            <h3 className="text-sm font-semibold uppercase tracking-[0.12em] text-slate-300">Quick Actions</h3>
                            <div className="mt-3 space-y-2">
                                {QUICK_ACTIONS.map((action) => (
                                    <button
                                        key={action}
                                        type="button"
                                        className="flex w-full items-center gap-2 rounded-xl border border-[#29466f] bg-[#102347] px-3 py-2.5 text-sm text-slate-200 hover:border-[#3d6398]"
                                    >
                                        <UserCog size={14} className="text-slate-400" />
                                        {action}
                                    </button>
                                ))}
                            </div>
                        </article>
                    </div>
                </section>

                {viewMode === "WEEKLY" && (
                    <section className="rounded-2xl border border-[#1e335a] bg-[#081430] p-0">
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1e335a] px-5 py-4">
                            <h2 className="text-4xl font-semibold text-white">Weekly Schedule</h2>
                            <div className="flex items-center gap-2 text-slate-300">
                                <button type="button" onClick={() => setWeekOffset((prev) => prev - 1)} className="rounded-lg border border-[#2e4a79] bg-[#112448] p-2">
                                    <ChevronLeft size={14} />
                                </button>
                                <span className="min-w-[180px] text-center text-sm font-semibold">{formatRange(activeWeekStart, activeWeekEnd)}</span>
                                <button type="button" onClick={() => setWeekOffset((prev) => prev + 1)} className="rounded-lg border border-[#2e4a79] bg-[#112448] p-2">
                                    <ChevronRight size={14} />
                                </button>
                            </div>
                        </div>

                        <div className="overflow-x-auto">
                            <table className="w-full min-w-[980px] text-left">
                                <thead>
                                    <tr className="border-b border-[#1e335a] text-xs uppercase tracking-[0.14em] text-slate-500">
                                        <th className="px-4 py-3">Shift</th>
                                        {DAY_NAMES.map((day, index) => {
                                            const date = addDays(activeWeekStart, index).getDate();
                                            return (
                                                <th key={day} className="px-3 py-3 text-center">{day}<span className="ml-2 text-slate-400">{date}</span></th>
                                            );
                                        })}
                                    </tr>
                                </thead>
                                <tbody>
                                    {SHIFT_DEFS.map((shift) => (
                                        <tr key={shift.key} className="border-b border-[#1e335a] align-top">
                                            <td className="px-4 py-4">
                                                <p className="text-xl font-semibold text-slate-100">{shift.label}</p>
                                                <p className="mt-1 text-sm text-slate-400">{shift.timeRange}</p>
                                            </td>
                                            {WEEKLY_SHIFT_ASSIGNMENTS[shift.key].map((cell, idx) => {
                                                const engineer = cell.engineerId ? ENGINEER_MAP.get(cell.engineerId) : null;
                                                return (
                                                    <td key={`${shift.key}-${idx}`} className="px-2 py-3">
                                                        <div className={cn("rounded-2xl border p-3", cellTone(cell.state))}>
                                                            <p className="text-sm font-semibold text-slate-100">{engineer?.name ?? "Unassigned"}</p>
                                                            <p className={cn("mt-1 text-xs font-semibold", stateLabelClass(cell.state))}>{stateLabel(cell.state)}</p>
                                                        </div>
                                                    </td>
                                                );
                                            })}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </section>
                )}

                {viewMode === "DAILY" && (
                    <section className="rounded-2xl border border-[#1e335a] bg-[#081430] p-5">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <h2 className="text-4xl font-semibold text-white">Daily Coverage</h2>
                            <span className="rounded-full border border-[#2f5f9e] bg-[#123466] px-3 py-1 text-xs font-semibold text-[#8fb8ff]">
                                {today.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" })}
                            </span>
                        </div>
                        <div className="mt-4 grid gap-3 md:grid-cols-3">
                            {SHIFT_DEFS.map((shift, idx) => {
                                const cell = WEEKLY_SHIFT_ASSIGNMENTS[shift.key][idx % 7];
                                const engineer = cell.engineerId ? ENGINEER_MAP.get(cell.engineerId) : null;
                                return (
                                    <article key={shift.key} className={cn("rounded-2xl border p-4", cellTone(cell.state))}>
                                        <p className="inline-flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.1em] text-slate-300">
                                            {shift.key === "morning" ? <Sunrise size={14} /> : shift.key === "afternoon" ? <Sun size={14} /> : <Moon size={14} />}
                                            {shift.label}
                                        </p>
                                        <p className="mt-2 text-2xl font-semibold text-white">{engineer?.name ?? "Unassigned"}</p>
                                        <p className="text-sm text-slate-300">{shift.timeRange}</p>
                                        <p className={cn("mt-2 text-xs font-semibold", stateLabelClass(cell.state))}>{stateLabel(cell.state)}</p>
                                    </article>
                                );
                            })}
                        </div>
                    </section>
                )}

                <section className="rounded-2xl border border-[#1e335a] bg-[#081430] p-0">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1e335a] px-5 py-4">
                        <div className="flex items-center gap-3">
                            <h2 className="text-4xl font-semibold text-white">Weekly Timeline</h2>
                            <div className="inline-flex rounded-lg border border-[#314f7f] bg-[#112448] p-1">
                                {([
                                    { key: "BY_ENGINEER", label: "By Engineer", icon: Users },
                                    { key: "BY_SHIFT", label: "By Shift", icon: UserCheck },
                                ] as const).map((entry) => (
                                    <button
                                        key={entry.key}
                                        type="button"
                                        onClick={() => setTimelineMode(entry.key)}
                                        className={cn(
                                            "inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold",
                                            timelineMode === entry.key
                                                ? "bg-[#2f7dff] text-white"
                                                : "text-slate-300"
                                        )}
                                    >
                                        <entry.icon size={12} />
                                        {entry.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div className="flex items-center gap-2 text-slate-300">
                            <button type="button" onClick={() => setWeekOffset((prev) => prev - 1)} className="rounded-lg border border-[#2e4a79] bg-[#112448] p-2">
                                <ChevronLeft size={14} />
                            </button>
                            <span className="min-w-[180px] text-center text-sm font-semibold">{formatRange(activeWeekStart, activeWeekEnd)}</span>
                            <button type="button" onClick={() => setWeekOffset((prev) => prev + 1)} className="rounded-lg border border-[#2e4a79] bg-[#112448] p-2">
                                <ChevronRight size={14} />
                            </button>
                        </div>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[980px] text-left">
                            <thead>
                                <tr className="border-b border-[#1e335a] text-xs uppercase tracking-[0.14em] text-slate-500">
                                    <th className="w-56 px-4 py-3">{timelineMode === "BY_ENGINEER" ? "Engineer" : "Shift"}</th>
                                    {DAY_NAMES.map((day, idx) => (
                                        <th key={day} className="px-3 py-3 text-center">{day}<span className="ml-2 text-slate-400">{addDays(activeWeekStart, idx).getDate()}</span></th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {timelineRows.map((rowKey) => {
                                    const engineer = ENGINEER_MAP.get(rowKey);
                                    return (
                                        <tr key={rowKey} className="border-b border-[#1e335a] align-top">
                                            <td className="px-4 py-4">
                                                {timelineMode === "BY_ENGINEER" && engineer ? (
                                                    <div>
                                                        <p className="text-xl font-semibold text-slate-100">{engineer.name}</p>
                                                        <p className="text-sm text-slate-400">{engineer.hoursPerWeek} hrs/wk</p>
                                                    </div>
                                                ) : (
                                                    <div>
                                                        <p className="text-xl font-semibold text-slate-100">
                                                            {SHIFT_DEFS.find((shift) => shift.key === rowKey)?.label ?? rowKey}
                                                        </p>
                                                        <p className="text-sm text-slate-400">
                                                            {SHIFT_DEFS.find((shift) => shift.key === rowKey)?.timeRange}
                                                        </p>
                                                    </div>
                                                )}
                                            </td>
                                            <td colSpan={7} className="px-2 py-3">
                                                <div className="relative h-14 rounded-xl border border-[#243f67] bg-[#0d1f44]">
                                                    {timelineSegments
                                                        .filter((segment) => segment.rowKey === rowKey)
                                                        .map((segment) => {
                                                            const left = (segment.startDay / 7) * 100;
                                                            const width = ((segment.endDay - segment.startDay + 1) / 7) * 100;
                                                            return (
                                                                <div
                                                                    key={segment.id}
                                                                    className={cn(
                                                                        "absolute top-2 h-10 rounded-xl border px-3 py-2 text-sm font-semibold",
                                                                        timelineToneClass(segment.tone)
                                                                    )}
                                                                    style={{ left: `calc(${left}% + 4px)`, width: `calc(${width}% - 8px)` }}
                                                                >
                                                                    <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-current" />{segment.label}</span>
                                                                </div>
                                                            );
                                                        })}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </section>

                <section className="grid gap-6 lg:grid-cols-2">
                    <article className="rounded-2xl border border-[#1e335a] bg-[#081430] p-5">
                        <div className="flex items-center justify-between">
                            <h3 className="text-3xl font-semibold text-white">Pending Swap Requests</h3>
                            <span className="rounded-full border border-[#6a4f15] bg-[#4d3a12] px-3 py-1 text-xs font-semibold text-amber-300">
                                {rosterSummaryQuery.data?.pending_swap_requests ?? SWAP_REQUESTS.length} New
                            </span>
                        </div>
                        <div className="mt-4 space-y-3">
                            {SWAP_REQUESTS.map((swap) => (
                                <div key={swap.id} className="rounded-xl border border-[#2a466f] bg-[#102347] p-3">
                                    <p className="text-sm font-semibold text-slate-100">{swap.from} ⇄ {swap.to}</p>
                                    <p className="text-xs text-slate-400">{swap.detail}</p>
                                    <div className="mt-2 flex items-center justify-end gap-2">
                                        {swap.status === "NEW" ? (
                                            <>
                                                <button type="button" className="rounded-lg bg-emerald-600/25 px-3 py-1.5 text-xs font-semibold text-emerald-300">Approve</button>
                                                <button type="button" className="rounded-lg bg-slate-600/25 px-3 py-1.5 text-xs font-semibold text-slate-300">Decline</button>
                                            </>
                                        ) : (
                                            <button type="button" className="rounded-lg bg-[#2f7dff] px-3 py-1.5 text-xs font-semibold text-white">Review</button>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </article>

                    <article className="rounded-2xl border border-[#1e335a] bg-[#081430] p-5">
                        <h3 className="text-3xl font-semibold text-white">System Health Notifications</h3>
                        <div className="mt-4 space-y-3">
                            {alerts.map((alert) => (
                                <div
                                    key={alert.id}
                                    className={cn(
                                        "rounded-xl border p-4",
                                        alert.level === "CRITICAL"
                                            ? "border-rose-500/40 bg-rose-500/10"
                                            : "border-[#2f456e] bg-[#102347]"
                                    )}
                                >
                                    <p className={cn("text-sm font-semibold", alert.level === "CRITICAL" ? "text-rose-300" : "text-slate-200")}>{alert.title}</p>
                                    <p className={cn("mt-1 text-xs", alert.level === "CRITICAL" ? "text-rose-200" : "text-slate-400")}>{alert.message}</p>
                                </div>
                            ))}
                        </div>
                    </article>
                </section>

                <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-2xl border border-[#1e335a] bg-[#081430] p-4">
                        <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Coverage</p>
                        <p className="mt-2 text-5xl font-bold text-white">{coveragePct.toFixed(1)}%</p>
                        <p className="mt-1 text-xs text-emerald-300">+2.1% this week</p>
                    </div>
                    <div className="rounded-2xl border border-[#1e335a] bg-[#081430] p-4">
                        <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Team Load</p>
                        <p className="mt-2 text-5xl font-bold text-white">{rosterSummaryQuery.data?.team_load ?? "12/14"}</p>
                        <p className="mt-1 text-xs text-slate-400">Engineers scheduled</p>
                    </div>
                    <div className="rounded-2xl border border-[#1e335a] bg-[#081430] p-4">
                        <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Pending Gaps</p>
                        <p className="mt-2 text-5xl font-bold text-amber-300">1</p>
                        <p className="mt-1 text-xs text-slate-400">Critical slots to fill</p>
                    </div>
                    <div className="rounded-2xl border border-[#1e335a] bg-[#081430] p-4">
                        <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Active Standby</p>
                        <p className="mt-2 text-5xl font-bold text-sky-300">{standbyEngineers.length}</p>
                        <p className="mt-1 text-xs text-slate-400">Ready for escalation</p>
                    </div>
                </section>

                <section className="rounded-2xl border border-[#1e335a] bg-[#081430] p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <h3 className="text-3xl font-semibold text-white">Current Shift Communication</h3>
                        <div className="flex gap-2">
                            <button type="button" className="inline-flex items-center gap-2 rounded-xl border border-[#385789] bg-[#132a53] px-4 py-2 text-sm font-semibold text-slate-100">
                                <MessageSquare size={14} /> Slack {onShift?.name.split(" ")[0] ?? "Engineer"}
                            </button>
                            <button type="button" className="inline-flex items-center gap-2 rounded-xl border border-[#385789] bg-[#132a53] px-4 py-2 text-sm font-semibold text-slate-100">
                                <Mail size={14} /> Send Email
                            </button>
                        </div>
                    </div>
                    <p className="mt-2 text-sm text-slate-400">
                        Keep handoff context centralized. Shift notes and action summaries should be posted before transfer.
                    </p>
                </section>
            </div>
        </DashboardLayout>
    );
}
