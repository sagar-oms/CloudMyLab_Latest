"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
    Activity,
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
    X,
} from "lucide-react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import api from "@/lib/api";
import { AuthUser, isStaffRole } from "@/lib/types";
import { cn } from "@/lib/utils";

type ShiftKey = "MORNING" | "AFTERNOON" | "NIGHT";
type CellState = "CONFIRMED" | "ACTIVE" | "PENDING" | "GAP";
type ViewMode = "DAILY" | "WEEKLY";
type TimelineMode = "BY_ENGINEER" | "BY_SHIFT";
type SwapAction = "REVIEW" | "APPROVE" | "DECLINE" | "CANCEL";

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
    assignmentId: string | null;
    engineerId: string | null;
    state: CellState;
}

interface TimelineSegment {
    id: string;
    row_key: string;
    start_day: number;
    end_day: number;
    label: string;
    tone: "blue" | "teal" | "amber" | "violet";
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
    online_count: number;
    active_shift_covered_live: boolean;
    on_shift_now: RosterMemberApi | null;
    standby_engineers: RosterMemberApi[];
    pending_swap_requests: number;
    alerts: AlertCard[];
}

interface RosterAssignmentApi {
    id: string;
    week_start: string;
    day_index: number;
    shift_key: ShiftKey;
    status: CellState;
    notes: string;
    engineer_id: string | null;
    engineer_name: string | null;
    engineer_role: string | null;
    engineer_hours_per_week: number | null;
    is_online: boolean;
    last_check_in_at: string | null;
    last_check_out_at: string | null;
}

interface RosterScheduleApi {
    week_start: string;
    week_end: string;
    shift_rows: Array<{ key: ShiftKey; label: string; time_range: string }>;
    engineer_rows: Array<{ id: string; name: string; role: string; hours_per_week: number }>;
    assignments: RosterAssignmentApi[];
    timeline_by_engineer: TimelineSegment[];
    timeline_by_shift: TimelineSegment[];
    coverage_percent: number;
    team_load: string;
    pending_gap_slots: number;
}

interface SwapRequestApi {
    id: string;
    assignment_id: string;
    assignment_week_start: string;
    assignment_day_index: number;
    assignment_shift_key: ShiftKey;
    requested_by_id: string;
    requested_by_name: string;
    target_engineer_id: string | null;
    target_engineer_name: string | null;
    target_day_index: number | null;
    target_shift_key: ShiftKey | "";
    reason: string;
    status: "NEW" | "REVIEW" | "APPROVED" | "DECLINED" | "CANCELLED";
    reviewed_by_id: string | null;
    reviewed_by_name: string | null;
    reviewed_at: string | null;
    review_notes: string;
    created_at: string;
    updated_at: string;
}

interface SwapListResponse {
    results: SwapRequestApi[];
}

interface RosterPresenceRowApi {
    id: string;
    assignment_id: string;
    week_start: string;
    day_index: number;
    shift_key: ShiftKey;
    engineer_id: string | null;
    engineer_name: string | null;
    is_online: boolean;
    last_check_in_at: string | null;
    last_check_out_at: string | null;
    note: string;
    updated_at: string;
}

interface RosterPresenceApi {
    week_start: string;
    week_end: string;
    online_count: number;
    active_shift_covered_live: boolean;
    online_now: RosterPresenceRowApi[];
}

interface SupportEngineerProfileApi {
    title: string;
    location: string;
    timezone: string;
    hours_per_week: number;
    can_manage_roster: boolean;
    is_roster_active: boolean;
}

interface SupportEngineerApi {
    id: string;
    email: string;
    first_name: string;
    last_name: string;
    role: "L1_SUPPORT" | "L2_SUPPORT" | "ADMIN";
    is_active: boolean;
    profile: SupportEngineerProfileApi | null;
}

interface SupportEngineerListResponse {
    results: SupportEngineerApi[];
}

interface SupportShiftConfigApi {
    shift_key: ShiftKey;
    label: string;
    start_time: string;
    end_time: string;
    sort_order: number;
    is_active: boolean;
    tone: "blue" | "teal" | "amber" | "violet";
}

interface SupportShiftConfigResponse {
    results: SupportShiftConfigApi[];
}

const SHIFT_FALLBACK: ShiftDefinition[] = [
    { key: "MORNING", label: "Morning", timeRange: "06:00 - 14:00" },
    { key: "AFTERNOON", label: "Afternoon", timeRange: "14:00 - 22:00" },
    { key: "NIGHT", label: "Night", timeRange: "22:00 - 06:00" },
];

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const ACCENT_CLASSES = [
    "from-[#2c7dff] to-[#39c5ff]",
    "from-[#00c2a8] to-[#00e5d4]",
    "from-[#8d63ff] to-[#b68cff]",
    "from-[#f59e0b] to-[#fcd34d]",
    "from-[#00c2ff] to-[#4f9bff]",
    "from-[#f43f5e] to-[#fb7185]",
    "from-[#14b8a6] to-[#2dd4bf]",
];

const FALLBACK_ALERTS: AlertCard[] = [
    {
        id: "fallback-alert-1",
        title: "Coverage Alert: Sunday Night",
        message: "Shift starting 00:00 (UTC) is currently unassigned. Immediate attention required.",
        level: "CRITICAL",
    },
    {
        id: "fallback-alert-2",
        title: "Holiday Schedule Notice",
        message: "Confirm upcoming availability and handoff plans before week close.",
        level: "NOTICE",
    },
];

const INITIAL_TEAM = [
    "Sanskar Sanjwani",
    "Gurpreet Kochar",
    "Shubham Sharma",
    "Jordan Potter",
    "Abhishek Sharma",
    "Yogesh Anand",
];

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

function accentFor(value: string): string {
    let hash = 0;
    for (let index = 0; index < value.length; index += 1) {
        hash = (hash << 5) - hash + value.charCodeAt(index);
        hash |= 0;
    }
    return ACCENT_CLASSES[Math.abs(hash) % ACCENT_CLASSES.length];
}

function initials(name: string): string {
    const parts = name.trim().split(/\s+/);
    const first = parts[0]?.[0] ?? "";
    const second = parts[1]?.[0] ?? "";
    return `${first}${second}`.toUpperCase();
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

function toEngineer(member: RosterMemberApi): Engineer {
    return {
        id: member.id,
        name: member.name,
        title: member.role.replace(/_/g, " "),
        level: member.role.includes("ADMIN") ? "L3" : "L2",
        location: member.location,
        timezone: member.timezone,
        hoursPerWeek: member.hours_per_week,
        accentClass: accentFor(member.id),
    };
}

function normalizeApiError(error: unknown): string {
    if (typeof error === "object" && error !== null) {
        const payload = (error as { response?: { data?: { detail?: string; message?: string } } }).response?.data;
        if (payload?.detail) {
            return payload.detail;
        }
        if (payload?.message) {
            return payload.message;
        }
    }
    return "Action failed. Please retry.";
}

function swapStatusClass(status: SwapRequestApi["status"]): string {
    if (status === "NEW") {
        return "border-amber-500/40 bg-amber-500/10 text-amber-300";
    }
    if (status === "REVIEW") {
        return "border-blue-500/40 bg-blue-500/10 text-blue-300";
    }
    if (status === "APPROVED") {
        return "border-emerald-500/40 bg-emerald-500/10 text-emerald-300";
    }
    if (status === "DECLINED") {
        return "border-rose-500/40 bg-rose-500/10 text-rose-300";
    }
    return "border-slate-500/40 bg-slate-500/10 text-slate-300";
}

export default function SupportRosterPage() {
    const queryClient = useQueryClient();
    const [authReady, setAuthReady] = useState(false);
    const [hasToken, setHasToken] = useState(false);
    const [isStaff, setIsStaff] = useState(false);
    const [sessionUser, setSessionUser] = useState<AuthUser | null>(null);
    const [viewMode, setViewMode] = useState<ViewMode>("WEEKLY");
    const [timelineMode, setTimelineMode] = useState<TimelineMode>("BY_ENGINEER");
    const [weekOffset, setWeekOffset] = useState(0);

    const [swapModalOpen, setSwapModalOpen] = useState(false);
    const [swapAssignmentId, setSwapAssignmentId] = useState<string>("");
    const [swapTargetEngineerId, setSwapTargetEngineerId] = useState<string>("");
    const [swapTargetDayIndex, setSwapTargetDayIndex] = useState<number | "">("");
    const [swapTargetShiftKey, setSwapTargetShiftKey] = useState<ShiftKey | "">("");
    const [swapReason, setSwapReason] = useState("");
    const [actionFeedback, setActionFeedback] = useState<string | null>(null);
    const [plannerDayIndex, setPlannerDayIndex] = useState(0);
    const [plannerShiftKey, setPlannerShiftKey] = useState<ShiftKey>("MORNING");
    const [plannerEngineerId, setPlannerEngineerId] = useState("");
    const [newEngineerEmail, setNewEngineerEmail] = useState("");
    const [newEngineerFirstName, setNewEngineerFirstName] = useState("");
    const [newEngineerLastName, setNewEngineerLastName] = useState("");
    const [newEngineerRole, setNewEngineerRole] = useState<SupportEngineerApi["role"]>("L1_SUPPORT");
    const [newEngineerTitle, setNewEngineerTitle] = useState("Support Engineer");
    const [newEngineerHours, setNewEngineerHours] = useState(40);
    const [shiftDraft, setShiftDraft] = useState<Record<ShiftKey, { label: string; start: string; end: string }>>({
        MORNING: { label: "Morning", start: "06:00", end: "14:00" },
        AFTERNOON: { label: "Afternoon", start: "14:00", end: "22:00" },
        NIGHT: { label: "Night", start: "22:00", end: "06:00" },
    });
    const setupSectionRef = useRef<HTMLElement | null>(null);
    const shiftSettingsRef = useRef<HTMLElement | null>(null);
    const presenceSectionRef = useRef<HTMLElement | null>(null);

    useEffect(() => {
        const { token, user } = loadAuthSnapshot();
        setHasToken(Boolean(token));
        setSessionUser(user);
        setIsStaff(Boolean(user && isStaffRole(user.role)));
        setAuthReady(true);
    }, []);

    const today = useMemo(() => new Date(), []);
    const baseWeekStart = useMemo(() => startOfWeek(today), [today]);
    const activeWeekStart = useMemo(() => addDays(baseWeekStart, weekOffset * 7), [baseWeekStart, weekOffset]);
    const activeWeekEnd = useMemo(() => addDays(activeWeekStart, 6), [activeWeekStart]);
    const weekStartIso = activeWeekStart.toISOString().slice(0, 10);

    const rosterSummaryQuery = useQuery({
        queryKey: ["admin", "support", "roster", "summary"],
        queryFn: async () => {
            const response = await api.get<RosterSummaryApi>("/api/v1/admin/support/roster");
            return response.data;
        },
        enabled: authReady && hasToken && isStaff,
        refetchInterval: 20_000,
    });

    const scheduleQuery = useQuery({
        queryKey: ["admin", "support", "roster", "schedule", weekStartIso],
        queryFn: async () => {
            const response = await api.get<RosterScheduleApi>("/api/v1/admin/support/roster/schedule", {
                params: { week_start: weekStartIso },
            });
            return response.data;
        },
        enabled: authReady && hasToken && isStaff,
        refetchInterval: 20_000,
    });

    const swapRequestsQuery = useQuery({
        queryKey: ["admin", "support", "roster", "swap-requests", weekStartIso],
        queryFn: async () => {
            const response = await api.get<SwapListResponse>("/api/v1/admin/support/roster/swap-requests", {
                params: { week_start: weekStartIso },
            });
            return response.data;
        },
        enabled: authReady && hasToken && isStaff,
        refetchInterval: 20_000,
    });

    const engineersQuery = useQuery({
        queryKey: ["admin", "support", "roster", "engineers"],
        queryFn: async () => {
            const response = await api.get<SupportEngineerListResponse>("/api/v1/admin/support/roster/engineers");
            return response.data;
        },
        enabled: authReady && hasToken && isStaff,
        refetchInterval: 30_000,
    });

    const shiftConfigQuery = useQuery({
        queryKey: ["admin", "support", "roster", "shifts"],
        queryFn: async () => {
            const response = await api.get<SupportShiftConfigResponse>("/api/v1/admin/support/roster/shifts");
            return response.data;
        },
        enabled: authReady && hasToken && isStaff,
        refetchInterval: 60_000,
    });

    const presenceQuery = useQuery({
        queryKey: ["admin", "support", "roster", "presence", weekStartIso],
        queryFn: async () => {
            const response = await api.get<RosterPresenceApi>("/api/v1/admin/support/roster/presence", {
                params: { week_start: weekStartIso },
            });
            return response.data;
        },
        enabled: authReady && hasToken && isStaff,
        refetchInterval: 10_000,
    });

    useEffect(() => {
        const rows = shiftConfigQuery.data?.results;
        if (!rows || rows.length === 0) {
            return;
        }
        const next: Record<ShiftKey, { label: string; start: string; end: string }> = {
            MORNING: { label: "Morning", start: "06:00", end: "14:00" },
            AFTERNOON: { label: "Afternoon", start: "14:00", end: "22:00" },
            NIGHT: { label: "Night", start: "22:00", end: "06:00" },
        };
        rows.forEach((row) => {
            next[row.shift_key] = {
                label: row.label,
                start: row.start_time.slice(0, 5),
                end: row.end_time.slice(0, 5),
            };
        });
        setShiftDraft(next);
    }, [shiftConfigQuery.data?.results]);

    async function invalidateRosterQueries(): Promise<void> {
        await Promise.all([
            queryClient.invalidateQueries({ queryKey: ["admin", "support", "roster", "summary"] }),
            queryClient.invalidateQueries({ queryKey: ["admin", "support", "roster", "schedule"] }),
            queryClient.invalidateQueries({ queryKey: ["admin", "support", "roster", "swap-requests"] }),
            queryClient.invalidateQueries({ queryKey: ["admin", "support", "roster", "engineers"] }),
            queryClient.invalidateQueries({ queryKey: ["admin", "support", "roster", "shifts"] }),
            queryClient.invalidateQueries({ queryKey: ["admin", "support", "roster", "presence"] }),
        ]);
    }

    const createSwapMutation = useMutation({
        mutationFn: async () => {
            const payload: Record<string, string | number> = {
                assignment_id: swapAssignmentId,
                reason: swapReason,
            };
            if (swapTargetEngineerId) {
                payload.target_engineer_id = swapTargetEngineerId;
            }
            if (swapTargetDayIndex !== "") {
                payload.target_day_index = swapTargetDayIndex;
            }
            if (swapTargetShiftKey) {
                payload.target_shift_key = swapTargetShiftKey;
            }
            const response = await api.post<SwapRequestApi>("/api/v1/admin/support/roster/swap-requests", payload);
            return response.data;
        },
        onSuccess: () => {
            setActionFeedback("Swap request submitted for review.");
            setSwapModalOpen(false);
            setSwapAssignmentId("");
            setSwapTargetEngineerId("");
            setSwapTargetDayIndex("");
            setSwapTargetShiftKey("");
            setSwapReason("");
            void invalidateRosterQueries();
        },
        onError: (error) => {
            setActionFeedback(normalizeApiError(error));
        },
    });

    const swapDecisionMutation = useMutation({
        mutationFn: async ({ requestId, action }: { requestId: string; action: SwapAction }) => {
            const response = await api.patch<SwapRequestApi>(`/api/v1/admin/support/roster/swap-requests/${requestId}`, {
                action,
            });
            return response.data;
        },
        onSuccess: (_data, variables) => {
            setActionFeedback(`Swap request ${variables.action.toLowerCase()} completed.`);
            void invalidateRosterQueries();
        },
        onError: (error) => {
            setActionFeedback(normalizeApiError(error));
        },
    });

    const transferMutation = useMutation({
        mutationFn: async ({ assignmentId, toEngineerId }: { assignmentId: string; toEngineerId: string }) => {
            const response = await api.post("/api/v1/admin/support/roster/transfer", {
                assignment_id: assignmentId,
                to_engineer_id: toEngineerId,
                set_pending: true,
            });
            return response.data;
        },
        onSuccess: () => {
            setActionFeedback("Assignment transferred and marked pending confirmation.");
            void invalidateRosterQueries();
        },
        onError: (error) => {
            setActionFeedback(normalizeApiError(error));
        },
    });

    const createEngineerMutation = useMutation({
        mutationFn: async () => {
            const response = await api.post<SupportEngineerApi>("/api/v1/admin/support/roster/engineers", {
                email: newEngineerEmail.trim(),
                first_name: newEngineerFirstName.trim(),
                last_name: newEngineerLastName.trim(),
                role: newEngineerRole,
                title: newEngineerTitle.trim() || "Support Engineer",
                timezone: "UTC",
                location: "Remote",
                hours_per_week: newEngineerHours,
                can_manage_roster: false,
                is_roster_active: true,
                is_active: true,
            });
            return response.data;
        },
        onSuccess: () => {
            setActionFeedback("Support engineer profile created.");
            setNewEngineerEmail("");
            setNewEngineerFirstName("");
            setNewEngineerLastName("");
            setNewEngineerTitle("Support Engineer");
            setNewEngineerHours(40);
            void invalidateRosterQueries();
        },
        onError: (error) => {
            setActionFeedback(normalizeApiError(error));
        },
    });

    const updateEngineerMutation = useMutation({
        mutationFn: async ({ engineerId, payload }: { engineerId: string; payload: Record<string, unknown> }) => {
            const response = await api.patch<SupportEngineerApi>(`/api/v1/admin/support/roster/engineers/${engineerId}`, payload);
            return response.data;
        },
        onSuccess: () => {
            setActionFeedback("Engineer profile updated.");
            void invalidateRosterQueries();
        },
        onError: (error) => {
            setActionFeedback(normalizeApiError(error));
        },
    });

    const saveShiftConfigMutation = useMutation({
        mutationFn: async () => {
            const response = await api.put<SupportShiftConfigResponse>("/api/v1/admin/support/roster/shifts", {
                shifts: (Object.keys(shiftDraft) as ShiftKey[]).map((key, index) => ({
                    shift_key: key,
                    label: shiftDraft[key].label,
                    start_time: shiftDraft[key].start,
                    end_time: shiftDraft[key].end,
                    sort_order: index,
                    is_active: true,
                })),
            });
            return response.data;
        },
        onSuccess: () => {
            setActionFeedback("Shift timings updated.");
            void invalidateRosterQueries();
        },
        onError: (error) => {
            setActionFeedback(normalizeApiError(error));
        },
    });

    const bootstrapTeamMutation = useMutation({
        mutationFn: async () => {
            const response = await api.post<{ created_or_updated_count: number }>("/api/v1/admin/support/roster/plans/bootstrap", {
                engineers: INITIAL_TEAM,
            });
            return response.data;
        },
        onSuccess: (data) => {
            setActionFeedback(`Bootstrapped ${data.created_or_updated_count} engineers.`);
            void invalidateRosterQueries();
        },
        onError: (error) => {
            setActionFeedback(normalizeApiError(error));
        },
    });

    const generatePlanMutation = useMutation({
        mutationFn: async () => {
            const response = await api.post<RosterScheduleApi>("/api/v1/admin/support/roster/plans/generate", {
                week_start: weekStartIso,
            });
            return response.data;
        },
        onSuccess: () => {
            setActionFeedback("Week plan generated with full coverage.");
            void invalidateRosterQueries();
        },
        onError: (error) => {
            setActionFeedback(normalizeApiError(error));
        },
    });

    const assignSlotMutation = useMutation({
        mutationFn: async () => {
            if (!plannerEngineerId) {
                throw new Error("Select an engineer to assign.");
            }
            const response = await api.post<RosterScheduleApi>("/api/v1/admin/support/roster/plans/bulk-assignments", {
                week_start: weekStartIso,
                assignments: [
                    {
                        day_index: plannerDayIndex,
                        shift_key: plannerShiftKey,
                        engineer_id: plannerEngineerId,
                        status: "CONFIRMED",
                    },
                ],
            });
            return response.data;
        },
        onSuccess: () => {
            setActionFeedback("Shift slot assignment saved.");
            void invalidateRosterQueries();
        },
        onError: (error) => {
            setActionFeedback(normalizeApiError(error));
        },
    });

    const checkInMutation = useMutation({
        mutationFn: async (assignmentId: string) => {
            const response = await api.post<RosterPresenceRowApi>("/api/v1/admin/support/roster/presence/check-in", {
                assignment_id: assignmentId,
            });
            return response.data;
        },
        onSuccess: () => {
            setActionFeedback("Engineer marked online for shift.");
            void invalidateRosterQueries();
        },
        onError: (error) => {
            setActionFeedback(normalizeApiError(error));
        },
    });

    const checkOutMutation = useMutation({
        mutationFn: async (assignmentId: string) => {
            const response = await api.post<RosterPresenceRowApi>("/api/v1/admin/support/roster/presence/check-out", {
                assignment_id: assignmentId,
            });
            return response.data;
        },
        onSuccess: () => {
            setActionFeedback("Engineer marked offline for shift.");
            void invalidateRosterQueries();
        },
        onError: (error) => {
            setActionFeedback(normalizeApiError(error));
        },
    });

    const engineerLookup = useMemo(() => {
        const map = new Map<string, Engineer>();
        const engineerMeta = new Map<string, SupportEngineerApi>();
        (engineersQuery.data?.results ?? []).forEach((row) => {
            engineerMeta.set(row.id, row);
        });
        (scheduleQuery.data?.engineer_rows ?? []).forEach((row) => {
            const profile = engineerMeta.get(row.id)?.profile;
            map.set(row.id, {
                id: row.id,
                name: row.name,
                title: profile?.title ?? row.role.replace(/_/g, " "),
                level: row.role.includes("ADMIN") ? "L3" : "L2",
                location: profile?.location ?? "Remote",
                timezone: profile?.timezone ?? "UTC",
                hoursPerWeek: profile?.hours_per_week ?? row.hours_per_week,
                accentClass: accentFor(row.id),
            });
        });
        (rosterSummaryQuery.data?.standby_engineers ?? []).forEach((member) => {
            if (!map.has(member.id)) {
                map.set(member.id, toEngineer(member));
            }
        });
        if (rosterSummaryQuery.data?.on_shift_now && !map.has(rosterSummaryQuery.data.on_shift_now.id)) {
            map.set(rosterSummaryQuery.data.on_shift_now.id, toEngineer(rosterSummaryQuery.data.on_shift_now));
        }
        return map;
    }, [scheduleQuery.data?.engineer_rows, rosterSummaryQuery.data?.standby_engineers, rosterSummaryQuery.data?.on_shift_now, engineersQuery.data?.results]);

    const assignments = useMemo(
        () => scheduleQuery.data?.assignments ?? [],
        [scheduleQuery.data?.assignments]
    );

    const shiftDefinitions = useMemo((): ShiftDefinition[] => {
        const scheduleRows = scheduleQuery.data?.shift_rows;
        if (scheduleRows && scheduleRows.length > 0) {
            return scheduleRows.map((row) => ({ key: row.key, label: row.label, timeRange: row.time_range }));
        }
        return SHIFT_FALLBACK;
    }, [scheduleQuery.data?.shift_rows]);

    const rosterEngineers = engineersQuery.data?.results ?? [];
    const selfEngineer = rosterEngineers.find((entry) => entry.id === sessionUser?.id);
    const isRosterManager = Boolean(sessionUser && (sessionUser.role === "ADMIN" || selfEngineer?.profile?.can_manage_roster));

    const scheduleMatrix = useMemo(() => {
        const matrix: Record<ShiftKey, ShiftCell[]> = {
            MORNING: Array.from({ length: 7 }, () => ({ assignmentId: null, engineerId: null, state: "GAP" })),
            AFTERNOON: Array.from({ length: 7 }, () => ({ assignmentId: null, engineerId: null, state: "GAP" })),
            NIGHT: Array.from({ length: 7 }, () => ({ assignmentId: null, engineerId: null, state: "GAP" }),
            ),
        };
        assignments.forEach((assignment) => {
            if (assignment.day_index < 0 || assignment.day_index > 6) {
                return;
            }
            matrix[assignment.shift_key][assignment.day_index] = {
                assignmentId: assignment.id,
                engineerId: assignment.engineer_id,
                state: assignment.status,
            };
        });
        return matrix;
    }, [assignments]);

    const coveragePct = scheduleQuery.data?.coverage_percent ?? rosterSummaryQuery.data?.coverage_percent ?? 0;
    const pendingGaps = scheduleQuery.data?.pending_gap_slots ?? rosterSummaryQuery.data?.pending_gap_slots ?? 0;
    const alerts = rosterSummaryQuery.data?.alerts?.length ? rosterSummaryQuery.data.alerts : FALLBACK_ALERTS;
    const timelineSegments = timelineMode === "BY_ENGINEER"
        ? (scheduleQuery.data?.timeline_by_engineer ?? [])
        : (scheduleQuery.data?.timeline_by_shift ?? []);
    const timelineRows = timelineMode === "BY_ENGINEER"
        ? (scheduleQuery.data?.engineer_rows.map((row) => row.id) ?? [])
        : shiftDefinitions.map((shift) => shift.key);
    const swapRequests = swapRequestsQuery.data?.results ?? [];

    const onShift = useMemo(() => {
        if (!rosterSummaryQuery.data?.on_shift_now) {
            return null;
        }
        return toEngineer(rosterSummaryQuery.data.on_shift_now);
    }, [rosterSummaryQuery.data?.on_shift_now]);

    const standbyEngineers = useMemo(() => {
        return (rosterSummaryQuery.data?.standby_engineers ?? []).map(toEngineer);
    }, [rosterSummaryQuery.data?.standby_engineers]);

    const myAssignments = useMemo(() => {
        if (!sessionUser) {
            return [];
        }
        return assignments.filter((assignment) => assignment.engineer_id === sessionUser.id);
    }, [assignments, sessionUser]);

    const activeAssignment = useMemo(() => {
        return assignments.find((entry) => entry.status === "ACTIVE" && entry.engineer_id) ?? null;
    }, [assignments]);

    const activeAssignmentOnline = Boolean(activeAssignment?.is_online);
    const canUpdateActivePresence = Boolean(
        sessionUser
        && activeAssignment
        && (
            sessionUser.role === "ADMIN"
            || sessionUser.id === activeAssignment.engineer_id
            || isRosterManager
        )
    );
    const onlineNowRows = presenceQuery.data?.online_now ?? [];

    const selectedAssignment = useMemo(
        () => assignments.find((entry) => entry.id === swapAssignmentId) ?? null,
        [assignments, swapAssignmentId]
    );

    const quickActions = isRosterManager
        ? [
            {
                label: "Edit Availability",
                onClick: () => {
                    setupSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                    setActionFeedback("Opened roster setup to edit day/date assignments.");
                },
            },
            {
                label: "View Shift Logs",
                onClick: () => {
                    presenceSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                    setActionFeedback("Jumped to live shift presence log.");
                },
            },
            {
                label: "Roster Settings",
                onClick: () => {
                    shiftSettingsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                    setActionFeedback("Opened shift timing settings.");
                },
            },
        ]
        : [
            {
                label: "Request Swap",
                onClick: () => {
                    openSwapModal();
                    setActionFeedback("Opened shift swap request modal.");
                },
            },
            {
                label: "View Shift Logs",
                onClick: () => {
                    presenceSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                    setActionFeedback("Jumped to live shift presence log.");
                },
            },
            {
                label: "Weekly Timeline",
                onClick: () => {
                    setViewMode("WEEKLY");
                    setActionFeedback("Switched to weekly roster timeline.");
                },
            },
        ];

    function openSwapModal(defaultAssignmentId?: string): void {
        const fallbackAssignment = defaultAssignmentId || myAssignments[0]?.id || assignments.find((entry) => entry.engineer_id)?.id || "";
        setSwapAssignmentId(fallbackAssignment);
        setSwapModalOpen(true);
    }

    function exportSchedule(): void {
        const rows: string[] = ["shift,day,date,engineer,state,time_range"];
        shiftDefinitions.forEach((shift) => {
            scheduleMatrix[shift.key].forEach((cell, dayIndex) => {
                const date = addDays(activeWeekStart, dayIndex).toISOString().slice(0, 10);
                const engineer = cell.engineerId ? engineerLookup.get(cell.engineerId)?.name ?? "Unknown" : "Unassigned";
                rows.push([shift.label, DAY_NAMES[dayIndex], date, engineer, stateLabel(cell.state), shift.timeRange].join(","));
            });
        });
        const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `support-roster-${weekStartIso}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    }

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
            <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 pb-8">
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
                                        viewMode === mode ? "bg-[#2f7dff] text-white" : "text-slate-300"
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

                {actionFeedback && (
                    <section className="rounded-xl border border-[#2f5b95] bg-[#0f2449] px-4 py-3 text-sm text-[#9cc2ff]">
                        {actionFeedback}
                    </section>
                )}

                {isRosterManager && (
                    <section ref={setupSectionRef} className="rounded-2xl border border-[#1e335a] bg-[#081430] p-5">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <h2 className="text-3xl font-semibold text-white">Roster Setup</h2>
                                <p className="text-sm text-slate-400">Manage engineers, shift timings, and advance day/date assignments.</p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                                <button
                                    type="button"
                                    onClick={() => bootstrapTeamMutation.mutate()}
                                    disabled={bootstrapTeamMutation.isPending}
                                    className="rounded-lg border border-[#2c4f87] bg-[#112a52] px-3 py-2 text-xs font-semibold text-slate-200 disabled:opacity-60"
                                >
                                    {bootstrapTeamMutation.isPending ? "Bootstrapping..." : "Bootstrap Initial Team"}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => generatePlanMutation.mutate()}
                                    disabled={generatePlanMutation.isPending}
                                    className="rounded-lg bg-[#2f7dff] px-3 py-2 text-xs font-semibold text-white disabled:opacity-60"
                                >
                                    {generatePlanMutation.isPending ? "Generating..." : "Generate 24x7 Plan"}
                                </button>
                            </div>
                        </div>

                        <div className="mt-4 grid gap-4 xl:grid-cols-3">
                            <article ref={shiftSettingsRef} className="rounded-xl border border-[#29466f] bg-[#102347] p-4">
                                <h3 className="text-base font-semibold text-white">Support Engineer Profiles</h3>
                                <div className="mt-3 max-h-52 space-y-2 overflow-y-auto pr-1">
                                    {rosterEngineers.map((engineer) => (
                                        <div key={engineer.id} className="rounded-lg border border-[#2e4a79] bg-[#0d2042] p-2">
                                            <p className="text-sm font-semibold text-slate-100">
                                                {engineer.first_name} {engineer.last_name}
                                            </p>
                                            <p className="text-[11px] text-slate-400">{engineer.email}</p>
                                            <div className="mt-2 flex flex-wrap gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => updateEngineerMutation.mutate({
                                                        engineerId: engineer.id,
                                                        payload: { can_manage_roster: !(engineer.profile?.can_manage_roster ?? false) },
                                                    })}
                                                    className={cn(
                                                        "rounded-md px-2 py-1 text-[11px] font-semibold",
                                                        engineer.profile?.can_manage_roster ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-600/25 text-slate-300"
                                                    )}
                                                >
                                                    {engineer.profile?.can_manage_roster ? "Manager: ON" : "Manager: OFF"}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => updateEngineerMutation.mutate({
                                                        engineerId: engineer.id,
                                                        payload: { is_roster_active: !(engineer.profile?.is_roster_active ?? true) },
                                                    })}
                                                    className={cn(
                                                        "rounded-md px-2 py-1 text-[11px] font-semibold",
                                                        engineer.profile?.is_roster_active !== false ? "bg-blue-500/20 text-blue-300" : "bg-slate-600/25 text-slate-300"
                                                    )}
                                                >
                                                    {engineer.profile?.is_roster_active !== false ? "Roster: Active" : "Roster: Paused"}
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                                <div className="mt-3 grid gap-2">
                                    <input
                                        value={newEngineerEmail}
                                        onChange={(event) => setNewEngineerEmail(event.target.value)}
                                        className="h-10 rounded-lg border border-[#2e4a79] bg-[#0d2042] px-3 text-sm text-slate-100"
                                        placeholder="engineer@company.com"
                                    />
                                    <div className="grid grid-cols-2 gap-2">
                                        <input
                                            value={newEngineerFirstName}
                                            onChange={(event) => setNewEngineerFirstName(event.target.value)}
                                            className="h-10 rounded-lg border border-[#2e4a79] bg-[#0d2042] px-3 text-sm text-slate-100"
                                            placeholder="First name"
                                        />
                                        <input
                                            value={newEngineerLastName}
                                            onChange={(event) => setNewEngineerLastName(event.target.value)}
                                            className="h-10 rounded-lg border border-[#2e4a79] bg-[#0d2042] px-3 text-sm text-slate-100"
                                            placeholder="Last name"
                                        />
                                    </div>
                                    <div className="grid grid-cols-3 gap-2">
                                        <select
                                            value={newEngineerRole}
                                            onChange={(event) => setNewEngineerRole(event.target.value as SupportEngineerApi["role"])}
                                            className="h-10 rounded-lg border border-[#2e4a79] bg-[#0d2042] px-2 text-xs text-slate-100"
                                        >
                                            <option value="L1_SUPPORT">L1</option>
                                            <option value="L2_SUPPORT">L2</option>
                                            <option value="ADMIN">Admin</option>
                                        </select>
                                        <input
                                            value={newEngineerTitle}
                                            onChange={(event) => setNewEngineerTitle(event.target.value)}
                                            className="h-10 rounded-lg border border-[#2e4a79] bg-[#0d2042] px-2 text-xs text-slate-100"
                                            placeholder="Title"
                                        />
                                        <input
                                            type="number"
                                            min={1}
                                            max={168}
                                            value={newEngineerHours}
                                            onChange={(event) => setNewEngineerHours(Number.parseInt(event.target.value || "40", 10))}
                                            className="h-10 rounded-lg border border-[#2e4a79] bg-[#0d2042] px-2 text-xs text-slate-100"
                                            placeholder="Hours/wk"
                                        />
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => createEngineerMutation.mutate()}
                                        disabled={
                                            createEngineerMutation.isPending
                                            || newEngineerEmail.trim().length === 0
                                            || newEngineerFirstName.trim().length === 0
                                            || newEngineerLastName.trim().length === 0
                                        }
                                        className="rounded-lg bg-[#2f7dff] py-2 text-xs font-semibold text-white disabled:opacity-60"
                                    >
                                        {createEngineerMutation.isPending ? "Creating..." : "Add Engineer"}
                                    </button>
                                </div>
                            </article>

                            <article className="rounded-xl border border-[#29466f] bg-[#102347] p-4">
                                <h3 className="text-base font-semibold text-white">Shift Timings</h3>
                                <div className="mt-3 space-y-3">
                                    {(Object.keys(shiftDraft) as ShiftKey[]).map((key) => (
                                        <div key={key} className="rounded-lg border border-[#2e4a79] bg-[#0d2042] p-2">
                                            <p className="text-xs font-semibold text-slate-200">{shiftDraft[key].label}</p>
                                            <div className="mt-2 grid grid-cols-2 gap-2">
                                                <input
                                                    type="time"
                                                    value={shiftDraft[key].start}
                                                    onChange={(event) => setShiftDraft((prev) => ({ ...prev, [key]: { ...prev[key], start: event.target.value } }))}
                                                    className="h-9 rounded-md border border-[#385989] bg-[#0b1c3d] px-2 text-xs text-slate-100"
                                                />
                                                <input
                                                    type="time"
                                                    value={shiftDraft[key].end}
                                                    onChange={(event) => setShiftDraft((prev) => ({ ...prev, [key]: { ...prev[key], end: event.target.value } }))}
                                                    className="h-9 rounded-md border border-[#385989] bg-[#0b1c3d] px-2 text-xs text-slate-100"
                                                />
                                            </div>
                                        </div>
                                    ))}
                                    <button
                                        type="button"
                                        onClick={() => saveShiftConfigMutation.mutate()}
                                        disabled={saveShiftConfigMutation.isPending}
                                        className="w-full rounded-lg border border-[#2d5ca2] bg-[#123666] py-2 text-xs font-semibold text-slate-100 disabled:opacity-60"
                                    >
                                        {saveShiftConfigMutation.isPending ? "Saving..." : "Save Shift Timings"}
                                    </button>
                                </div>
                            </article>

                            <article className="rounded-xl border border-[#29466f] bg-[#102347] p-4">
                                <h3 className="text-base font-semibold text-white">Weekly Day/Date Planner</h3>
                                <p className="mt-1 text-xs text-slate-400">
                                    Week: {formatRange(activeWeekStart, activeWeekEnd)}
                                </p>
                                <div className="mt-3 space-y-2">
                                    <select
                                        value={plannerDayIndex}
                                        onChange={(event) => setPlannerDayIndex(Number.parseInt(event.target.value, 10))}
                                        className="h-10 w-full rounded-lg border border-[#2e4a79] bg-[#0d2042] px-3 text-sm text-slate-100"
                                    >
                                        {DAY_NAMES.map((day, index) => (
                                            <option key={day} value={index}>{day}</option>
                                        ))}
                                    </select>
                                    <select
                                        value={plannerShiftKey}
                                        onChange={(event) => setPlannerShiftKey(event.target.value as ShiftKey)}
                                        className="h-10 w-full rounded-lg border border-[#2e4a79] bg-[#0d2042] px-3 text-sm text-slate-100"
                                    >
                                        {shiftDefinitions.map((shift) => (
                                            <option key={shift.key} value={shift.key}>{shift.label}</option>
                                        ))}
                                    </select>
                                    <select
                                        value={plannerEngineerId}
                                        onChange={(event) => setPlannerEngineerId(event.target.value)}
                                        className="h-10 w-full rounded-lg border border-[#2e4a79] bg-[#0d2042] px-3 text-sm text-slate-100"
                                    >
                                        <option value="">Select engineer</option>
                                        {rosterEngineers
                                            .filter((entry) => entry.profile?.is_roster_active !== false)
                                            .map((entry) => (
                                                <option key={entry.id} value={entry.id}>
                                                    {entry.first_name} {entry.last_name}
                                                </option>
                                            ))}
                                    </select>
                                    <button
                                        type="button"
                                        onClick={() => assignSlotMutation.mutate()}
                                        disabled={assignSlotMutation.isPending || plannerEngineerId.length === 0}
                                        className="w-full rounded-lg border border-[#2d5ca2] bg-[#123666] py-2 text-xs font-semibold text-slate-100 disabled:opacity-60"
                                    >
                                        {assignSlotMutation.isPending ? "Assigning..." : "Assign Selected Slot"}
                                    </button>
                                </div>
                            </article>
                        </div>
                    </section>
                )}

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
                                        <p className="text-xl text-slate-300">{onShift.title}</p>
                                        <div className="mt-2 flex flex-wrap items-center gap-4 text-sm text-slate-400">
                                            <span className="inline-flex items-center gap-1"><Clock3 size={14} />Live shift coverage</span>
                                            <span className="inline-flex items-center gap-1"><CalendarDays size={14} />{onShift.location}</span>
                                            <span className={cn(
                                                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold",
                                                activeAssignmentOnline
                                                    ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300"
                                                    : "border-rose-500/50 bg-rose-500/10 text-rose-300"
                                            )}>
                                                <Activity size={12} />
                                                {activeAssignmentOnline ? "Online" : "Not Checked In"}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                                <div className="flex flex-wrap gap-2">
                                    <button className="rounded-xl border border-[#304c7c] bg-[#132a54] p-3 text-slate-200" type="button">
                                        <MessageSquare size={18} />
                                    </button>
                                    <button
                                        type="button"
                                        disabled={!activeAssignment || !canUpdateActivePresence || checkInMutation.isPending}
                                        onClick={() => {
                                            if (!activeAssignment) {
                                                return;
                                            }
                                            checkInMutation.mutate(activeAssignment.id);
                                        }}
                                        className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-3 text-sm font-semibold text-emerald-200 disabled:opacity-50"
                                    >
                                        {checkInMutation.isPending ? "Checking In..." : "Check In"}
                                    </button>
                                    <button
                                        type="button"
                                        disabled={!activeAssignment || !canUpdateActivePresence || checkOutMutation.isPending}
                                        onClick={() => {
                                            if (!activeAssignment) {
                                                return;
                                            }
                                            checkOutMutation.mutate(activeAssignment.id);
                                        }}
                                        className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-3 text-sm font-semibold text-rose-200 disabled:opacity-50"
                                    >
                                        {checkOutMutation.isPending ? "Checking Out..." : "Check Out"}
                                    </button>
                                    <button
                                        className="rounded-xl border border-[#304c7c] bg-[#132a54] px-5 py-3 text-sm font-semibold text-slate-100"
                                        type="button"
                                        onClick={() => {
                                            const activeAssignment = assignments.find((entry) => entry.status === "ACTIVE" && entry.engineer_id === sessionUser?.id);
                                            openSwapModal(activeAssignment?.id);
                                        }}
                                    >
                                        Transfer Shift
                                    </button>
                                    <button
                                        className="rounded-xl border border-[#2f7dff] bg-[#19458a] px-5 py-3 text-sm font-semibold text-white"
                                        type="button"
                                        onClick={() => openSwapModal()}
                                    >
                                        Request Swap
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
                                    {pendingGaps > 0
                                        ? `${pendingGaps} slot(s) remain unassigned this week.`
                                        : "All current slots are covered."}
                                </p>
                                <button
                                    type="button"
                                    className="mt-4 w-full rounded-xl border border-[#2f5da0] bg-[#0f2f5a] py-2.5 text-sm font-semibold text-[#82b3ff]"
                                >
                                    Rebalance Schedule
                                </button>
                            </div>
                        </article>

                        <article className="rounded-2xl border border-[#1e335a] bg-[#081430] p-5">
                            <h3 className="text-sm font-semibold uppercase tracking-[0.12em] text-slate-300">Quick Actions</h3>
                            <div className="mt-3 space-y-2">
                                {quickActions.map((action) => (
                                    <button
                                        key={action.label}
                                        type="button"
                                        onClick={action.onClick}
                                        className="flex w-full items-center gap-2 rounded-xl border border-[#29466f] bg-[#102347] px-3 py-2.5 text-sm text-slate-200 hover:border-[#3d6398]"
                                    >
                                        <UserCog size={14} className="text-slate-400" />
                                        {action.label}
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
                                    {shiftDefinitions.map((shift) => (
                                        <tr key={shift.key} className="border-b border-[#1e335a] align-top">
                                            <td className="px-4 py-4">
                                                <p className="text-xl font-semibold text-slate-100">{shift.label}</p>
                                                <p className="mt-1 text-sm text-slate-400">{shift.timeRange}</p>
                                            </td>
                                            {scheduleMatrix[shift.key].map((cell, idx) => {
                                                const engineer = cell.engineerId ? engineerLookup.get(cell.engineerId) : null;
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
                            {shiftDefinitions.map((shift) => {
                                const todayIndex = Math.max(0, Math.min(6, (today.getDay() + 6) % 7));
                                const cell = scheduleMatrix[shift.key][todayIndex];
                                const engineer = cell.engineerId ? engineerLookup.get(cell.engineerId) : null;
                                return (
                                    <article key={shift.key} className={cn("rounded-2xl border p-4", cellTone(cell.state))}>
                                        <p className="inline-flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.1em] text-slate-300">
                                            {shift.key === "MORNING" ? <Sunrise size={14} /> : shift.key === "AFTERNOON" ? <Sun size={14} /> : <Moon size={14} />}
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
                                            timelineMode === entry.key ? "bg-[#2f7dff] text-white" : "text-slate-300"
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
                                    const engineer = engineerLookup.get(rowKey);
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
                                                            {shiftDefinitions.find((shift) => shift.key === rowKey)?.label ?? rowKey}
                                                        </p>
                                                        <p className="text-sm text-slate-400">
                                                            {shiftDefinitions.find((shift) => shift.key === rowKey)?.timeRange}
                                                        </p>
                                                    </div>
                                                )}
                                            </td>
                                            <td colSpan={7} className="px-2 py-3">
                                                <div className="relative h-16 rounded-xl border border-[#243f67] bg-[#0d1f44]">
                                                    {timelineSegments
                                                        .filter((segment) => segment.row_key === rowKey)
                                                        .map((segment) => {
                                                            const left = (segment.start_day / 7) * 100;
                                                            const width = ((segment.end_day - segment.start_day + 1) / 7) * 100;
                                                            return (
                                                                <div
                                                                    key={segment.id}
                                                                    className={cn(
                                                                        "absolute top-2 flex h-12 items-center overflow-hidden rounded-xl border px-2 py-1 text-xs font-semibold leading-tight",
                                                                        timelineToneClass(segment.tone)
                                                                    )}
                                                                    style={{ left: `calc(${left}% + 4px)`, width: `calc(${width}% - 8px)` }}
                                                                >
                                                                    <span className="inline-flex min-w-0 items-center gap-1">
                                                                        <span className="h-1.5 w-1.5 rounded-full bg-current" />
                                                                        <span className="block truncate whitespace-nowrap">{segment.label}</span>
                                                                    </span>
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

                <section ref={presenceSectionRef} className="rounded-2xl border border-[#1e335a] bg-[#081430] p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <h3 className="inline-flex items-center gap-2 text-3xl font-semibold text-white">
                            <Activity size={18} className="text-[#6fa9ff]" />
                            Live Shift Presence
                        </h3>
                        <div className="flex items-center gap-2">
                            <span className="rounded-full border border-[#2f5da0] bg-[#10305b] px-3 py-1 text-xs font-semibold text-[#8fb8ff]">
                                Online: {presenceQuery.data?.online_count ?? 0}
                            </span>
                            <span
                                className={cn(
                                    "rounded-full border px-3 py-1 text-xs font-semibold",
                                    rosterSummaryQuery.data?.active_shift_covered_live
                                        ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                                        : "border-rose-500/50 bg-rose-500/15 text-rose-300"
                                )}
                            >
                                {rosterSummaryQuery.data?.active_shift_covered_live ? "Active Shift Live" : "Active Shift Not Confirmed"}
                            </span>
                        </div>
                    </div>
                    <p className="mt-2 text-sm text-slate-400">
                        Use check-in/check-out to confirm who is actually online versus who is only scheduled.
                    </p>

                    <div className="mt-4 grid gap-3 md:grid-cols-2">
                        {onlineNowRows.length === 0 && (
                            <div className="rounded-xl border border-[#2a466f] bg-[#102347] p-4 text-sm text-slate-400">
                                No engineers are currently marked online.
                            </div>
                        )}
                        {onlineNowRows.map((row) => (
                            <div key={row.id} className="rounded-xl border border-[#2a466f] bg-[#102347] p-4">
                                <p className="text-sm font-semibold text-slate-100">{row.engineer_name ?? "Unassigned"}</p>
                                <p className="mt-1 text-xs text-slate-400">
                                    {DAY_NAMES[row.day_index]} · {shiftDefinitions.find((entry) => entry.key === row.shift_key)?.label ?? row.shift_key}
                                </p>
                                <p className="mt-1 text-xs text-emerald-300">
                                    Checked in {row.last_check_in_at ? new Date(row.last_check_in_at).toLocaleString() : "just now"}
                                </p>
                            </div>
                        ))}
                    </div>
                </section>

                <section className="grid gap-6 lg:grid-cols-2">
                    <article className="rounded-2xl border border-[#1e335a] bg-[#081430] p-5">
                        <div className="flex items-center justify-between">
                            <h3 className="text-3xl font-semibold text-white">Pending Swap Requests</h3>
                            <span className="rounded-full border border-[#6a4f15] bg-[#4d3a12] px-3 py-1 text-xs font-semibold text-amber-300">
                                {rosterSummaryQuery.data?.pending_swap_requests ?? swapRequests.length} New
                            </span>
                        </div>
                        <div className="mt-4 space-y-3">
                            {swapRequests.length === 0 && (
                                <div className="rounded-xl border border-[#2a466f] bg-[#102347] p-3 text-sm text-slate-400">
                                    No swap requests for this week.
                                </div>
                            )}
                            {swapRequests.map((swap) => (
                                <div key={swap.id} className="rounded-xl border border-[#2a466f] bg-[#102347] p-3">
                                    <div className="flex items-center justify-between gap-2">
                                        <p className="text-sm font-semibold text-slate-100">
                                            {swap.requested_by_name} ⇄ {swap.target_engineer_name ?? "Open Pool"}
                                        </p>
                                        <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-semibold", swapStatusClass(swap.status))}>
                                            {swap.status}
                                        </span>
                                    </div>
                                    <p className="mt-1 text-xs text-slate-400">
                                        {DAY_NAMES[swap.assignment_day_index]} · {swap.assignment_shift_key} · {swap.reason}
                                    </p>
                                    <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
                                        {(swap.status === "NEW" || swap.status === "REVIEW") && (
                                            <>
                                                <button
                                                    type="button"
                                                    onClick={() => swapDecisionMutation.mutate({ requestId: swap.id, action: "APPROVE" })}
                                                    className="rounded-lg bg-emerald-600/25 px-3 py-1.5 text-xs font-semibold text-emerald-300"
                                                >
                                                    Approve
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => swapDecisionMutation.mutate({ requestId: swap.id, action: "DECLINE" })}
                                                    className="rounded-lg bg-slate-600/25 px-3 py-1.5 text-xs font-semibold text-slate-300"
                                                >
                                                    Decline
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => swapDecisionMutation.mutate({ requestId: swap.id, action: "REVIEW" })}
                                                    className="rounded-lg bg-[#2f7dff] px-3 py-1.5 text-xs font-semibold text-white"
                                                >
                                                    Review
                                                </button>
                                            </>
                                        )}
                                        {swap.requested_by_id === sessionUser?.id && swap.status === "NEW" && (
                                            <button
                                                type="button"
                                                onClick={() => swapDecisionMutation.mutate({ requestId: swap.id, action: "CANCEL" })}
                                                className="rounded-lg bg-rose-600/25 px-3 py-1.5 text-xs font-semibold text-rose-300"
                                            >
                                                Cancel
                                            </button>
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
                                        alert.level === "CRITICAL" ? "border-rose-500/40 bg-rose-500/10" : "border-[#2f456e] bg-[#102347]"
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
                        <p className="mt-1 text-xs text-emerald-300">Live roster fill rate</p>
                    </div>
                    <div className="rounded-2xl border border-[#1e335a] bg-[#081430] p-4">
                        <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Team Load</p>
                        <p className="mt-2 text-5xl font-bold text-white">{scheduleQuery.data?.team_load ?? rosterSummaryQuery.data?.team_load ?? "--"}</p>
                        <p className="mt-1 text-xs text-slate-400">Engineers scheduled</p>
                    </div>
                    <div className="rounded-2xl border border-[#1e335a] bg-[#081430] p-4">
                        <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Pending Gaps</p>
                        <p className="mt-2 text-5xl font-bold text-amber-300">{pendingGaps}</p>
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

            {swapModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#010718]/85 p-4">
                    <div className="w-full max-w-[760px] rounded-3xl border border-[#27457b] bg-[#06142c] shadow-[0_30px_120px_-45px_rgba(42,113,255,0.8)]">
                        <div className="flex items-start justify-between border-b border-[#1e335a] px-6 py-5">
                            <div>
                                <p className="text-sm font-semibold uppercase tracking-[0.15em] text-[#7baeff]">Request a Shift Swap</p>
                                <h3 className="mt-1 text-3xl font-semibold text-white">CloudMyLab Support Shift Exchange</h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setSwapModalOpen(false)}
                                className="rounded-full border border-[#35598f] bg-[#112448] p-2 text-slate-300"
                            >
                                <X size={16} />
                            </button>
                        </div>

                        <div className="space-y-5 px-6 py-5">
                            <div>
                                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#7baeff]">Your Assigned Shift</p>
                                <div className="mt-2 grid gap-3 rounded-2xl border border-[#2a466f] bg-[#102347] p-4 sm:grid-cols-2">
                                    <div>
                                        <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Date</p>
                                        <p className="mt-1 text-2xl font-semibold text-slate-100">
                                            {selectedAssignment ? DAY_NAMES[selectedAssignment.day_index] : "--"}
                                        </p>
                                    </div>
                                    <div>
                                        <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Time Slot</p>
                                        <p className="mt-1 text-2xl font-semibold text-slate-100">
                                            {selectedAssignment ? shiftDefinitions.find((shift) => shift.key === selectedAssignment.shift_key)?.timeRange ?? "--" : "--"}
                                        </p>
                                    </div>
                                </div>
                            </div>

                            <div className="space-y-2">
                                <label className="text-sm font-semibold text-slate-200">Assigned Shift</label>
                                <select
                                    value={swapAssignmentId}
                                    onChange={(event) => setSwapAssignmentId(event.target.value)}
                                    className="h-12 w-full rounded-xl border border-[#2d4674] bg-[#102347] px-4 text-slate-100"
                                >
                                    <option value="">Select assignment</option>
                                    {(myAssignments.length > 0 ? myAssignments : assignments).map((assignment) => (
                                        <option key={assignment.id} value={assignment.id}>
                                            {DAY_NAMES[assignment.day_index]} - {assignment.shift_key} ({assignment.engineer_name ?? "Unassigned"})
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="space-y-2">
                                <label className="text-sm font-semibold text-slate-200">Swap With Engineer</label>
                                <select
                                    value={swapTargetEngineerId}
                                    onChange={(event) => setSwapTargetEngineerId(event.target.value)}
                                    className="h-12 w-full rounded-xl border border-[#2d4674] bg-[#102347] px-4 text-slate-100"
                                >
                                    <option value="">Open Pool (No specific engineer)</option>
                                    {Array.from(engineerLookup.values()).map((engineer) => (
                                        <option key={engineer.id} value={engineer.id}>{engineer.name}</option>
                                    ))}
                                </select>
                            </div>

                            <div className="grid gap-3 sm:grid-cols-2">
                                <div className="space-y-2">
                                    <label className="text-sm font-semibold text-slate-200">Target Day</label>
                                    <select
                                        value={swapTargetDayIndex}
                                        onChange={(event) => {
                                            const raw = event.target.value;
                                            setSwapTargetDayIndex(raw ? Number.parseInt(raw, 10) : "");
                                        }}
                                        className="h-12 w-full rounded-xl border border-[#2d4674] bg-[#102347] px-4 text-slate-100"
                                    >
                                        <option value="">Keep same day</option>
                                        {DAY_NAMES.map((day, index) => (
                                            <option key={day} value={index}>{day}</option>
                                        ))}
                                    </select>
                                </div>
                                <div className="space-y-2">
                                    <label className="text-sm font-semibold text-slate-200">Target Shift</label>
                                    <select
                                        value={swapTargetShiftKey}
                                        onChange={(event) => setSwapTargetShiftKey(event.target.value as ShiftKey | "")}
                                        className="h-12 w-full rounded-xl border border-[#2d4674] bg-[#102347] px-4 text-slate-100"
                                    >
                                        <option value="">Keep same shift</option>
                                        {shiftDefinitions.map((shift) => (
                                            <option key={shift.key} value={shift.key}>{shift.label}</option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            <div className="space-y-2">
                                <label className="text-sm font-semibold text-slate-200">Reason for Request</label>
                                <textarea
                                    value={swapReason}
                                    onChange={(event) => setSwapReason(event.target.value)}
                                    placeholder="Please provide a brief explanation for this shift swap request."
                                    className="min-h-28 w-full rounded-xl border border-[#2d4674] bg-[#102347] px-4 py-3 text-slate-100 placeholder:text-slate-500"
                                />
                            </div>

                            <div className="rounded-2xl border border-[#2a466f] bg-[#0b1d3f] p-4">
                                <p className="text-sm font-semibold text-[#8fb8ff]">Swap Preview</p>
                                <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto_1fr]">
                                    <div className="rounded-xl border border-[#2d4674] bg-[#102347] p-3 text-center">
                                        <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Current</p>
                                        <p className="mt-1 text-lg font-semibold text-slate-100">
                                            {selectedAssignment ? `${DAY_NAMES[selectedAssignment.day_index]} · ${selectedAssignment.shift_key}` : "--"}
                                        </p>
                                    </div>
                                    <div className="flex items-center justify-center text-[#80adff]">→</div>
                                    <div className="rounded-xl border border-[#2d4674] bg-[#102347] p-3 text-center">
                                        <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Proposed</p>
                                        <p className="mt-1 text-lg font-semibold text-slate-100">
                                            {(swapTargetDayIndex !== "" ? DAY_NAMES[swapTargetDayIndex] : selectedAssignment ? DAY_NAMES[selectedAssignment.day_index] : "--")}
                                            {" · "}
                                            {(swapTargetShiftKey || selectedAssignment?.shift_key || "--")}
                                        </p>
                                    </div>
                                </div>
                                <p className="mt-3 text-xs text-slate-400">
                                    Request is submitted to support operations for approval before final roster update.
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center justify-end gap-3 border-t border-[#1e335a] px-6 py-4">
                            {swapTargetEngineerId && swapAssignmentId && (
                                <button
                                    type="button"
                                    disabled={transferMutation.isPending}
                                    onClick={() => transferMutation.mutate({ assignmentId: swapAssignmentId, toEngineerId: swapTargetEngineerId })}
                                    className="rounded-xl border border-[#2f5da0] bg-[#103262] px-4 py-2.5 text-sm font-semibold text-[#9ec4ff]"
                                >
                                    Quick Transfer
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => setSwapModalOpen(false)}
                                className="rounded-xl border border-[#2e4a79] bg-[#112448] px-4 py-2.5 text-sm font-semibold text-slate-300"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={!swapAssignmentId || swapReason.trim().length === 0 || createSwapMutation.isPending}
                                onClick={() => createSwapMutation.mutate()}
                                className="rounded-xl bg-gradient-to-r from-[#4a62ff] to-[#6e59ff] px-5 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                {createSwapMutation.isPending ? "Submitting..." : "Send Swap Request"}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </DashboardLayout>
    );
}
