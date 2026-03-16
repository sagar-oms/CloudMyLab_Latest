"use client";

import { useEffect, useMemo, useState, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
    Activity,
    CheckCircle2,
    Loader2,
    MessageSquare,
    Search,
    Send,
    Ticket,
    UserRound,
    Wrench,
} from "lucide-react";
import api from "@/lib/api";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SLATimer } from "@/components/support/SLATimer";
import { AuthUser, isStaffRole } from "@/lib/types";
import { cn } from "@/lib/utils";

interface SupportMessage {
    id: string;
    sender_id: string;
    sender_name: string;
    sender_role: "CUSTOMER" | "L1_SUPPORT" | "L2_SUPPORT" | "ADMIN";
    body: string;
    is_internal: boolean;
    created_at: string;
}

interface SupportTicket {
    id: string;
    customer_id: string;
    customer_name: string;
    order_id: string | null;
    subject: string;
    category: string;
    priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
    status: "OPEN" | "IN_PROGRESS" | "SUPPORT_PENDING" | "PENDING_CUSTOMER" | "RESOLVED" | "CLOSED";
    assigned_to_id: string | null;
    assigned_to_name: string | null;
    problem_description: string;
    troubleshooting_done: string;
    resolution_summary: string;
    latest_message_preview: string;
    message_count: number;
    sla_status: "ok" | "warning" | "breached";
    first_response_sla: string | null;
    created_at: string;
    updated_at: string;
}

interface SupportTicketDetail extends SupportTicket {
    messages: SupportMessage[];
}

interface CannedResponse {
    id: string;
    title: string;
    body: string;
}

interface SupportTicketListResponse {
    results: SupportTicket[];
}

type StatusFilter =
    | "ACTIVE"
    | "ALL"
    | "OPEN"
    | "IN_PROGRESS"
    | "SUPPORT_PENDING"
    | "PENDING_CUSTOMER"
    | "RESOLVED"
    | "CLOSED";

type EngineerStatusAction = "PENDING_CUSTOMER" | "SUPPORT_PENDING" | "CLOSED";

const ACTIVE_STATUSES: SupportTicket["status"][] = ["OPEN", "IN_PROGRESS", "SUPPORT_PENDING", "PENDING_CUSTOMER"];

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

function formatDateTime(isoDate: string | null | undefined): string {
    if (!isoDate) {
        return "-";
    }
    const parsed = new Date(isoDate);
    if (Number.isNaN(parsed.getTime())) {
        return "-";
    }
    return parsed.toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
}

function ticketRef(id: string): string {
    return `#${id.replace(/-/g, "").slice(0, 4).toUpperCase()}`;
}

function statusVariant(status: SupportTicket["status"]): "primary" | "success" | "warning" | "error" | "default" {
    if (status === "OPEN") {
        return "primary";
    }
    if (status === "IN_PROGRESS" || status === "SUPPORT_PENDING") {
        return "warning";
    }
    if (status === "PENDING_CUSTOMER") {
        return "default";
    }
    if (status === "RESOLVED" || status === "CLOSED") {
        return "success";
    }
    return "default";
}

function priorityClass(priority: SupportTicket["priority"]): string {
    if (priority === "URGENT") {
        return "text-red-600";
    }
    if (priority === "HIGH") {
        return "text-amber-600";
    }
    if (priority === "MEDIUM") {
        return "text-sky-600";
    }
    return "text-gray-400";
}

function errorMessageFrom(error: unknown): string {
    if (typeof error === "object" && error !== null) {
        const maybeResponse = (error as { response?: { data?: { detail?: string; message?: string } } }).response;
        return maybeResponse?.data?.detail || maybeResponse?.data?.message || "Request failed.";
    }
    return "Request failed.";
}

export default function AdminSupportInboxPage() {
    const queryClient = useQueryClient();
    const [authReady, setAuthReady] = useState(false);
    const [hasToken, setHasToken] = useState(false);
    const [sessionUser, setSessionUser] = useState<AuthUser | null>(null);
    const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
    const [search, setSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState<StatusFilter>("ACTIVE");
    const [assignedFilter, setAssignedFilter] = useState<"all" | "me" | "unassigned">("all");
    const [replyMessage, setReplyMessage] = useState("");
    const [isInternalNote, setIsInternalNote] = useState(false);
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const [replyStatus, setReplyStatus] = useState<EngineerStatusAction>("PENDING_CUSTOMER");
    const [updateStatus, setUpdateStatus] = useState<EngineerStatusAction>("SUPPORT_PENDING");
    const [updatePriority, setUpdatePriority] = useState<SupportTicket["priority"]>("MEDIUM");
    const [updateCategory, setUpdateCategory] = useState("");
    const [problemDescription, setProblemDescription] = useState("");
    const [troubleshootingDone, setTroubleshootingDone] = useState("");
    const [resolutionSummary, setResolutionSummary] = useState("");
    const [actionError, setActionError] = useState<string | null>(null);

    useEffect(() => {
        const { token, user } = loadAuthSnapshot();
        setHasToken(Boolean(token));
        setSessionUser(user);
        setAuthReady(true);
    }, []);

    const isStaff = Boolean(sessionUser && isStaffRole(sessionUser.role));

    const ticketsQuery = useQuery({
        queryKey: ["admin", "support", "tickets", statusFilter, assignedFilter],
        queryFn: async () => {
            const response = await api.get<SupportTicketListResponse>("/api/v1/admin/support/tickets", {
                params: {
                    status: statusFilter === "ALL" || statusFilter === "ACTIVE" ? undefined : statusFilter,
                    assigned: assignedFilter === "all" ? undefined : assignedFilter,
                },
            });
            return response.data;
        },
        enabled: authReady && hasToken && isStaff,
        staleTime: 0,
        refetchInterval: 4_000,
        refetchIntervalInBackground: true,
    });

    const detailQuery = useQuery({
        queryKey: ["admin", "support", "ticket-detail", selectedTicketId],
        queryFn: async () => {
            const response = await api.get<SupportTicketDetail>(`/api/v1/admin/support/tickets/${selectedTicketId}`);
            return response.data;
        },
        enabled: authReady && hasToken && isStaff && Boolean(selectedTicketId),
        staleTime: 0,
        refetchInterval: selectedTicketId ? 4_000 : false,
        refetchIntervalInBackground: true,
    });

    const cannedResponsesQuery = useQuery({
        queryKey: ["admin", "support", "canned-responses"],
        queryFn: async () => {
            const response = await api.get<{ results: CannedResponse[] }>("/api/v1/admin/support/canned-responses");
            return response.data.results;
        },
        enabled: authReady && hasToken && isStaff,
    });

    useEffect(() => {
        const items = ticketsQuery.data?.results ?? [];
        if (!selectedTicketId && items.length > 0) {
            setSelectedTicketId(items[0].id);
        }
        if (selectedTicketId && items.length > 0 && !items.find((item) => item.id === selectedTicketId)) {
            setSelectedTicketId(items[0].id);
        }
    }, [ticketsQuery.data?.results, selectedTicketId]);

    useEffect(() => {
        const ticket = detailQuery.data;
        if (!ticket) {
            return;
        }
        setUpdateStatus(ticket.status === "PENDING_CUSTOMER" || ticket.status === "SUPPORT_PENDING" || ticket.status === "CLOSED" ? ticket.status : "SUPPORT_PENDING");
        setUpdatePriority(ticket.priority);
        setUpdateCategory(ticket.category || "");
        setReplyStatus(ticket.status === "CLOSED" ? "CLOSED" : "PENDING_CUSTOMER");
        setProblemDescription(ticket.problem_description || "");
        setTroubleshootingDone(ticket.troubleshooting_done || "");
        setResolutionSummary(ticket.resolution_summary || "");
    }, [detailQuery.data]);

    // Auto-scroll to bottom when messages change
    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [detailQuery.data?.messages]);

    const closureRequiredForReply = replyStatus === "CLOSED";
    const closureRequiredForUpdate = updateStatus === "CLOSED";

    const validateClosureFields = (): string | null => {
        if (!problemDescription.trim() || !troubleshootingDone.trim() || !resolutionSummary.trim()) {
            return "Closing a ticket requires problem description, troubleshooting done, and resolution summary.";
        }
        return null;
    };

    const filteredTickets = useMemo(() => {
        const rows = ticketsQuery.data?.results ?? [];
        const statusFiltered = rows.filter((row) => {
            if (statusFilter === "ALL") {
                return true;
            }
            if (statusFilter === "ACTIVE") {
                return ACTIVE_STATUSES.includes(row.status);
            }
            return row.status === statusFilter;
        });
        const keyword = search.trim().toLowerCase();
        if (!keyword) {
            return statusFiltered;
        }
        return statusFiltered.filter((row) => (
            row.subject.toLowerCase().includes(keyword)
            || row.customer_name.toLowerCase().includes(keyword)
            || row.latest_message_preview.toLowerCase().includes(keyword)
            || ticketRef(row.id).toLowerCase().includes(keyword)
        ));
    }, [ticketsQuery.data?.results, search, statusFilter]);

    const sendReply = async () => {
        setActionError(null);
        if (detailQuery.data?.status === "CLOSED" || detailQuery.data?.status === "RESOLVED") {
            setActionError("This ticket is closed. Reopen it from ticket updates before sending a new reply.");
            return;
        }
        if (!selectedTicketId || !replyMessage.trim()) {
            setActionError("Reply message cannot be empty.");
            return;
        }
        if (closureRequiredForReply) {
            const closureError = validateClosureFields();
            if (closureError) {
                setActionError(closureError);
                return;
            }
        }
        try {
            await api.post<SupportMessage>(`/api/v1/admin/support/tickets/${selectedTicketId}/messages`, {
                message: replyMessage,
                status: replyStatus,
                is_internal: isInternalNote,
                problem_description: problemDescription,
                troubleshooting_done: troubleshootingDone,
                resolution_summary: resolutionSummary,
            });
            setReplyMessage("");
            setIsInternalNote(false);
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: ["admin", "support", "tickets"] }),
                queryClient.invalidateQueries({ queryKey: ["admin", "support", "ticket-detail", selectedTicketId] }),
                queryClient.invalidateQueries({ queryKey: ["support", "summary"] }),
            ]);
        } catch (error) {
            setActionError(errorMessageFrom(error));
        }
    };

    const applyUpdates = async () => {
        setActionError(null);
        if (!selectedTicketId) {
            return;
        }
        if (closureRequiredForUpdate) {
            const closureError = validateClosureFields();
            if (closureError) {
                setActionError(closureError);
                return;
            }
        }
        try {
            await api.patch<SupportTicketDetail>(`/api/v1/admin/support/tickets/${selectedTicketId}/update`, {
                status: updateStatus,
                priority: updatePriority,
                category: updateCategory,
                problem_description: problemDescription,
                troubleshooting_done: troubleshootingDone,
                resolution_summary: resolutionSummary,
                assigned_to_self: true,
            });
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: ["admin", "support", "tickets"] }),
                queryClient.invalidateQueries({ queryKey: ["admin", "support", "ticket-detail", selectedTicketId] }),
                queryClient.invalidateQueries({ queryKey: ["support", "summary"] }),
            ]);
        } catch (error) {
            setActionError(errorMessageFrom(error));
        }
    };

    if (!authReady) {
        return (
            <DashboardLayout role="L1_SUPPORT">
                <div className="mx-auto max-w-7xl rounded-xl border border-gray-200 bg-white px-6 py-8 text-center text-sm text-gray-500">
                    Initializing support inbox...
                </div>
            </DashboardLayout>
        );
    }

    if (!hasToken) {
        return (
            <DashboardLayout role="L1_SUPPORT">
                <div className="mx-auto max-w-7xl rounded-xl border border-gray-200 bg-white px-6 py-8 text-center text-sm text-gray-500">
                    Staff login required to access support inbox.
                </div>
            </DashboardLayout>
        );
    }

    if (!isStaff) {
        return (
            <DashboardLayout role="L1_SUPPORT">
                <div className="mx-auto max-w-7xl rounded-xl border border-red-200 bg-red-50 px-6 py-8 text-center text-sm text-red-700">
                    This account cannot access support inbox.
                </div>
            </DashboardLayout>
        );
    }

    return (
        <DashboardLayout role="L1_SUPPORT">
            <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6">
                {/* Page header */}
                <div className="space-y-1">
                    <h1 className="text-2xl font-semibold text-gray-900">Support Ticket Operations</h1>
                    <p className="text-sm text-gray-500">
                        Unified customer support inbox for triage, assignment, response, and resolution.
                    </p>
                </div>

                {/* Toolbar */}
                <div className="rounded-xl border border-gray-100 bg-white px-5 py-4 shadow-sm">
                    <div className="flex flex-wrap items-center gap-3">
                        <div className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2">
                            <Search size={14} className="text-gray-400" />
                            <input
                                type="text"
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                                placeholder="Search customer, subject, or ticket ID..."
                                className="w-64 bg-transparent text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none"
                            />
                        </div>
                        <select
                            value={statusFilter}
                            onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
                            className="h-10 rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                        >
                            <option value="ACTIVE">Active (Open/In Progress/Pending)</option>
                            <option value="ALL">All Statuses</option>
                            <option value="OPEN">Open</option>
                            <option value="IN_PROGRESS">In Progress</option>
                            <option value="SUPPORT_PENDING">Support Pending</option>
                            <option value="PENDING_CUSTOMER">Pending Customer</option>
                            <option value="RESOLVED">Resolved</option>
                            <option value="CLOSED">Closed</option>
                        </select>
                        <select
                            value={assignedFilter}
                            onChange={(event) => setAssignedFilter(event.target.value as "all" | "me" | "unassigned")}
                            className="h-10 rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                        >
                            <option value="all">All Assignments</option>
                            <option value="me">Assigned To Me</option>
                            <option value="unassigned">Unassigned</option>
                        </select>
                        <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                            {filteredTickets.length} tickets
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                            <Activity size={12} />
                            Live sync every 4s
                        </span>
                    </div>
                </div>

                {actionError && (
                    <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                        {actionError}
                    </p>
                )}

                <div className="grid gap-6 lg:grid-cols-[380px_1fr] xl:grid-cols-[420px_1fr]">
                    {/* Ticket list panel */}
                    <section className="rounded-2xl border border-gray-100 bg-white shadow-sm p-0">
                        <div className="border-b border-gray-100 px-5 py-4">
                            <h2 className="inline-flex items-center gap-2 text-base font-semibold text-gray-900">
                                <Ticket size={16} className="text-indigo-600" />
                                Incoming Tickets
                            </h2>
                        </div>
                        <div className="max-h-[calc(100vh-280px)] overflow-y-auto">
                            {ticketsQuery.isLoading && (
                                <p className="px-5 py-5 text-sm text-gray-500">
                                    <Loader2 size={14} className="mr-2 inline animate-spin" />
                                    Loading support tickets...
                                </p>
                            )}
                            {!ticketsQuery.isLoading && filteredTickets.length === 0 && (
                                <p className="px-5 py-5 text-sm text-gray-500">No tickets found for selected filters.</p>
                            )}
                            {filteredTickets.map((ticket) => (
                                <button
                                    key={ticket.id}
                                    type="button"
                                    onClick={() => setSelectedTicketId(ticket.id)}
                                    className={cn(
                                        "w-full border-b border-gray-100 px-5 py-4 text-left transition hover:bg-gray-50",
                                        selectedTicketId === ticket.id && "bg-indigo-50 border-l-2 border-indigo-500"
                                    )}
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div>
                                            <p className="text-sm text-gray-500">{ticketRef(ticket.id)} • {ticket.customer_name}</p>
                                            <p className="mt-1 font-semibold text-gray-900">{ticket.subject}</p>
                                            <p className="mt-1 text-xs text-gray-500">{ticket.latest_message_preview || "No messages yet"}</p>
                                        </div>
                                        <div className="text-right">
                                            <StatusBadge status={ticket.status} variant={statusVariant(ticket.status)} />
                                            <p className={cn("mt-1 text-xs font-semibold", priorityClass(ticket.priority))}>{ticket.priority}</p>
                                            {ticket.first_response_sla && (
                                                <p className="mt-1 text-xs">
                                                    <SLATimer
                                                        slaDeadline={new Date(ticket.first_response_sla)}
                                                        slaStatus={ticket.sla_status}
                                                    />
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                    <div className="mt-2 flex items-center justify-between text-xs text-gray-400">
                                        <span>Assigned: {ticket.assigned_to_name || "unassigned"}</span>
                                        <span>{formatDateTime(ticket.updated_at)}</span>
                                    </div>
                                </button>
                            ))}
                        </div>
                    </section>

                    {/* Conversation panel */}
                    <section className="rounded-2xl border border-gray-100 bg-white shadow-sm p-0">
                        <div className="border-b border-gray-100 px-5 py-4">
                            <h2 className="inline-flex items-center gap-2 text-base font-semibold text-gray-900">
                                <MessageSquare size={16} className="text-indigo-600" />
                                Ticket Conversation
                            </h2>
                            {detailQuery.data && (
                                <p className="mt-1 text-sm text-gray-500">
                                    {detailQuery.data.subject} • {detailQuery.data.customer_name}
                                </p>
                            )}
                        </div>

                        <div className="border-b border-gray-100 px-5 py-4">
                            <div className="grid gap-3 md:grid-cols-2">
                                <select
                                    value={updateStatus}
                                    onChange={(event) => setUpdateStatus(event.target.value as EngineerStatusAction)}
                                    className="h-10 rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                >
                                    <option value="PENDING_CUSTOMER">Customer Pending</option>
                                    <option value="SUPPORT_PENDING">Support Pending</option>
                                    <option value="CLOSED">Closed</option>
                                </select>
                                <select
                                    value={updatePriority}
                                    onChange={(event) => setUpdatePriority(event.target.value as SupportTicket["priority"])}
                                    className="h-10 rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                >
                                    <option value="LOW">Low</option>
                                    <option value="MEDIUM">Medium</option>
                                    <option value="HIGH">High</option>
                                    <option value="URGENT">Urgent</option>
                                </select>
                            </div>
                            <div className="mt-3 flex gap-2">
                                <input
                                    type="text"
                                    value={updateCategory}
                                    onChange={(event) => setUpdateCategory(event.target.value)}
                                    placeholder="Category"
                                    className="h-10 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                />
                                <button
                                    type="button"
                                    onClick={() => {
                                        void applyUpdates();
                                    }}
                                    disabled={!selectedTicketId}
                                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-3 py-2 text-sm font-medium text-white disabled:opacity-60 transition"
                                >
                                    <Wrench size={14} />
                                    Update
                                </button>
                            </div>
                            {(closureRequiredForUpdate || closureRequiredForReply || detailQuery.data?.status === "CLOSED") && (
                                <div className="mt-3 grid gap-2">
                                    <textarea
                                        value={problemDescription}
                                        onChange={(event) => setProblemDescription(event.target.value)}
                                        placeholder="Problem description (required for closure)"
                                        className="min-h-[70px] w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                    />
                                    <textarea
                                        value={troubleshootingDone}
                                        onChange={(event) => setTroubleshootingDone(event.target.value)}
                                        placeholder="Troubleshooting done (required for closure)"
                                        className="min-h-[70px] w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                    />
                                    <textarea
                                        value={resolutionSummary}
                                        onChange={(event) => setResolutionSummary(event.target.value)}
                                        placeholder="Resolution summary (required for closure)"
                                        className="min-h-[70px] w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                    />
                                </div>
                            )}
                        </div>

                        <div className="max-h-[calc(100vh-420px)] min-h-[300px] space-y-3 overflow-y-auto px-5 py-4">
                            {detailQuery.isLoading && (
                                <p className="text-sm text-gray-500">
                                    <Loader2 size={14} className="mr-2 inline animate-spin" />
                                    Loading conversation...
                                </p>
                            )}
                            {!detailQuery.isLoading && !detailQuery.data && (
                                <p className="text-sm text-gray-500">Select a ticket to inspect thread.</p>
                            )}
                            {detailQuery.data?.messages.map((message) => {
                                const isCustomer = message.sender_role === "CUSTOMER";
                                const isInternal = message.is_internal;
                                return (
                                    <div key={message.id} className={cn("flex", isCustomer ? "justify-start" : "justify-end")}>
                                        <div
                                            className={cn(
                                                "max-w-[82%]",
                                                isInternal
                                                    ? "bg-amber-50 border-l-4 border-amber-400 text-amber-900 rounded-lg px-3 py-2"
                                                    : isCustomer
                                                        ? "bg-gray-100 border border-gray-200 text-gray-800 rounded-lg px-3 py-2"
                                                        : "bg-indigo-50 border border-indigo-200 text-indigo-900 rounded-lg px-3 py-2"
                                            )}
                                        >
                                            <p className="text-xs font-semibold text-gray-500">
                                                {message.sender_name} • {message.sender_role.replace("_", " ")}
                                                {isInternal && <span className="ml-2 text-amber-600 font-bold">INTERNAL</span>}
                                            </p>
                                            <p className="mt-1 text-sm">{message.body}</p>
                                            <p className="mt-1 text-[11px] text-gray-400">{formatDateTime(message.created_at)}</p>
                                        </div>
                                    </div>
                                );
                            })}
                            <div ref={messagesEndRef} />
                        </div>

                        <div className="border-t border-gray-100 px-5 py-4">
                            <div className="mb-2 flex items-center gap-2">
                                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-gray-500">After Reply</p>
                                <select
                                    value={replyStatus}
                                    onChange={(event) => setReplyStatus(event.target.value as EngineerStatusAction)}
                                    className="h-8 rounded-xl border border-gray-200 bg-gray-50 px-2 text-xs text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                >
                                    <option value="PENDING_CUSTOMER">Customer Pending</option>
                                    <option value="SUPPORT_PENDING">Support Pending</option>
                                    <option value="CLOSED">Closed</option>
                                </select>
                            </div>
                            <div className="mb-2 flex items-center gap-2">
                                <label className="flex items-center gap-2">
                                    <input
                                        type="checkbox"
                                        checked={isInternalNote}
                                        onChange={(e) => setIsInternalNote(e.target.checked)}
                                        className="h-4 w-4 rounded border-gray-300 text-amber-500 focus:ring-amber-500"
                                    />
                                    <span className="text-sm text-amber-600 font-medium">Internal Note (not visible to customer)</span>
                                </label>
                            </div>
                            <div className="mb-2">
                                <select
                                    onChange={(e) => {
                                        const template = cannedResponsesQuery.data?.find(t => String(t.id) === e.target.value);
                                        if (template) setReplyMessage(template.body);
                                    }}
                                    className="h-8 rounded-xl border border-gray-200 bg-gray-50 px-2 text-xs text-gray-900 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 transition"
                                >
                                    <option value="">Select template...</option>
                                    {cannedResponsesQuery.data?.map(t => (
                                        <option key={t.id} value={String(t.id)}>{t.title}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="mb-2 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2">
                                <textarea
                                    rows={4}
                                    value={replyMessage}
                                    onChange={(event) => setReplyMessage(event.target.value)}
                                    placeholder={detailQuery.data?.status === "CLOSED" ? "Reopen ticket first to reply..." : "Reply to customer..."}
                                    disabled={detailQuery.data?.status === "CLOSED" || detailQuery.data?.status === "RESOLVED"}
                                    className="w-full resize-none bg-transparent text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none"
                                />
                            </div>
                            <div className="flex items-center justify-between">
                                <button
                                    type="button"
                                    disabled={!selectedTicketId || detailQuery.data?.status === "CLOSED" || detailQuery.data?.status === "RESOLVED" || !replyMessage.trim()}
                                    onClick={() => {
                                        void sendReply();
                                    }}
                                    className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-60 transition"
                                >
                                    <Send size={13} />
                                    Send Reply
                                </button>
                            </div>
                            {detailQuery.data?.status === "PENDING_CUSTOMER" && (
                                <p className="mt-2 inline-flex items-center gap-1 text-xs text-emerald-700">
                                    <CheckCircle2 size={12} />
                                    Waiting on customer response.
                                </p>
                            )}
                            {(detailQuery.data?.status === "CLOSED" || detailQuery.data?.status === "RESOLVED") && (
                                <p className="mt-2 inline-flex items-center gap-1 text-xs text-amber-600">
                                    <CheckCircle2 size={12} />
                                    Ticket is closed. Change status to Support Pending and click Update to reopen.
                                </p>
                            )}
                            {detailQuery.data?.assigned_to_name && (
                                <p className="mt-1 inline-flex items-center gap-1 text-xs text-gray-400">
                                    <UserRound size={12} />
                                    Assigned to {detailQuery.data.assigned_to_name}
                                </p>
                            )}
                        </div>
                    </section>
                </div>
            </div>
        </DashboardLayout>
    );
}
