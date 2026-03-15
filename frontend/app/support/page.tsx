"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
    BookOpen,
    CircleAlert,
    Cloud,
    ExternalLink,
    FileText,
    KeyRound,
    Loader2,
    Lock,
    MessageSquare,
    PlayCircle,
    Plus,
    Search,
    Send,
    Server,
    Ticket,
    Unlock,
    Video,
} from "lucide-react";
import api from "@/lib/api";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SLATimer } from "@/components/support/SLATimer";
import { SurveyModal } from "@/components/support/SurveyModal";
import { AuthUser } from "@/lib/types";
import { cn } from "@/lib/utils";

interface SupportMessage {
    id: string;
    sender_id: string;
    sender_name: string;
    sender_role: "CUSTOMER" | "L1_SUPPORT" | "L2_SUPPORT" | "ADMIN";
    body: string;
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

interface SupportTicketListResponse {
    results: SupportTicket[];
}

interface OrderListItem {
    id: string;
    state: string;
    primary_product_name: string | null;
}

interface PaginatedOrders<T> {
    count: number;
    next: string | null;
    previous: string | null;
    results: T[];
}

interface HealthResponse {
    status: "operational" | "degraded";
}

type ContentVisibility = "PUBLIC" | "PRIVATE";

interface KnowledgeItem {
    id: string;
    title: string;
    description: string;
    href: string;
    visibility: ContentVisibility;
    icon: typeof Server;
}

interface VideoItem {
    id: string;
    title: string;
    caption: string;
    duration: string;
    href: string;
    visibility: ContentVisibility;
}

const KB_ITEMS: KnowledgeItem[] = [
    {
        id: "bare-metal",
        title: "Bare Metal Access",
        description: "Guides for console access, reboot steps, and IPMI operations.",
        href: "/orders/history",
        visibility: "PUBLIC",
        icon: Server,
    },
    {
        id: "eve-ng",
        title: "EVE-NG Setup",
        description: "End-to-end setup for topology import, image prep, and launch.",
        href: "/orders/history",
        visibility: "PUBLIC",
        icon: Cloud,
    },
    {
        id: "vpn-connectivity",
        title: "VPN & Connectivity",
        description: "Troubleshoot tunnel drops, ACL issues, and endpoint routing.",
        href: "/orders/history",
        visibility: "PRIVATE",
        icon: KeyRound,
    },
    {
        id: "billing-account",
        title: "Billing & Account",
        description: "Invoices, payment signals, and extension payment lifecycle.",
        href: "/orders/history",
        visibility: "PUBLIC",
        icon: FileText,
    },
];

const VIDEO_ITEMS: VideoItem[] = [
    {
        id: "first-lab",
        title: "Setting Up Your First Lab",
        caption: "Get from order to first successful lab login with checks that matter.",
        duration: "04:20",
        href: "/orders/history",
        visibility: "PUBLIC",
    },
    {
        id: "troubleshooting-connectivity",
        title: "Troubleshooting Connectivity",
        caption: "Fast triage for console, SSH, and VPN access failures.",
        duration: "02:45",
        href: "/orders/history",
        visibility: "PRIVATE",
    },
];

const PRIVATE_ACCESS_STATES = new Set([
    "ACTIVE",
    "EXTENDED",
    "PROVISIONING",
    "SUPPORT_QA",
    "READY_FOR_DELIVERY",
]);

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

function formatStatusLabel(status: SupportTicket["status"]): string {
    if (status === "PENDING_CUSTOMER") {
        return "PENDING USER";
    }
    if (status === "SUPPORT_PENDING") {
        return "SUPPORT PENDING";
    }
    return status.replace("_", " ");
}

function priorityTone(priority: SupportTicket["priority"]): string {
    if (priority === "URGENT" || priority === "HIGH") {
        return "text-rose-300";
    }
    if (priority === "MEDIUM") {
        return "text-amber-300";
    }
    return "text-slate-300";
}

function ticketRef(ticketId: string): string {
    return `#${ticketId.replace(/-/g, "").slice(0, 4).toUpperCase()}`;
}

function errorMessageFrom(error: unknown): string {
    if (typeof error === "object" && error !== null) {
        const maybeResponse = (error as { response?: { data?: { detail?: string; message?: string } } }).response;
        return maybeResponse?.data?.detail || maybeResponse?.data?.message || "Request failed.";
    }
    return "Request failed.";
}

function canAccessContent(visibility: ContentVisibility, hasPrivateAccess: boolean): boolean {
    if (visibility === "PUBLIC") {
        return true;
    }
    return hasPrivateAccess;
}

export default function CustomerSupportPage() {
    const queryClient = useQueryClient();
    const ticketsSectionRef = useRef<HTMLDivElement | null>(null);
    const conversationSectionRef = useRef<HTMLElement | null>(null);
    const [authReady, setAuthReady] = useState(false);
    const [hasToken, setHasToken] = useState(false);
    const [sessionUser, setSessionUser] = useState<AuthUser | null>(null);
    const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
    const [search, setSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState<"OPEN" | "CLOSED" | "ALL">("OPEN");
    const [showCreate, setShowCreate] = useState(false);
    const [newSubject, setNewSubject] = useState("");
    const [newCategory, setNewCategory] = useState("lab-access");
    const [newPriority, setNewPriority] = useState<SupportTicket["priority"]>("MEDIUM");
    const [newOrderId, setNewOrderId] = useState<string>("");
    const [newMessage, setNewMessage] = useState("");
    const [replyMessage, setReplyMessage] = useState("");
    const [actionError, setActionError] = useState<string | null>(null);
    const [surveyTicketId, setSurveyTicketId] = useState<string | null>(null);
    const [surveyShown, setSurveyShown] = useState<Set<string>>(new Set());

    useEffect(() => {
        const { token, user } = loadAuthSnapshot();
        setHasToken(Boolean(token));
        setSessionUser(user);
        setAuthReady(true);
    }, []);

    const profileQuery = useQuery({
        queryKey: ["auth", "profile", "support-page"],
        queryFn: async () => {
            const response = await api.get<AuthUser>("/api/v1/profile");
            return response.data;
        },
        enabled: authReady && hasToken,
        retry: false,
        staleTime: 30_000,
    });

    useEffect(() => {
        if (!profileQuery.data || typeof window === "undefined") {
            return;
        }
        setSessionUser(profileQuery.data);
        localStorage.setItem("user", JSON.stringify(profileQuery.data));
    }, [profileQuery.data]);

    const isCustomer = sessionUser?.role === "CUSTOMER";

    const healthQuery = useQuery({
        queryKey: ["health", "support-page"],
        queryFn: async () => {
            const response = await api.get<HealthResponse>("/api/v1/health");
            return response.data;
        },
        refetchInterval: 30_000,
    });

    const ordersQuery = useQuery({
        queryKey: ["orders", "support-page", "list"],
        queryFn: async () => {
            const response = await api.get<PaginatedOrders<OrderListItem>>("/api/v1/orders", {
                params: { per_page: 50 },
            });
            return response.data;
        },
        enabled: authReady && hasToken && isCustomer,
        staleTime: 60_000,
    });

    const ticketsQuery = useQuery({
        queryKey: ["support", "tickets", "customer"],
        queryFn: async () => {
            const response = await api.get<SupportTicketListResponse>("/api/v1/support/tickets");
            return response.data;
        },
        enabled: authReady && hasToken && isCustomer,
        staleTime: 0,
        refetchInterval: 4_000,
        refetchIntervalInBackground: true,
    });

    const detailQuery = useQuery({
        queryKey: ["support", "ticket-detail", selectedTicketId],
        queryFn: async () => {
            const response = await api.get<SupportTicketDetail>(`/api/v1/support/tickets/${selectedTicketId}`);
            return response.data;
        },
        enabled: authReady && hasToken && isCustomer && Boolean(selectedTicketId),
        staleTime: 0,
        refetchInterval: selectedTicketId ? 4_000 : false,
        refetchIntervalInBackground: true,
    });

    const createMutation = useMutation({
        mutationFn: async () => {
            const payload = {
                subject: newSubject,
                category: newCategory,
                priority: newPriority,
                message: newMessage,
                order_id: newOrderId || null,
            };
            const response = await api.post<SupportTicketDetail>("/api/v1/support/tickets", payload);
            return response.data;
        },
    });

    const replyMutation = useMutation({
        mutationFn: async () => {
            if (!selectedTicketId) {
                return null;
            }
            const response = await api.post<SupportMessage>(`/api/v1/support/tickets/${selectedTicketId}/messages`, {
                message: replyMessage,
            });
            return response.data;
        },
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
        if (detailQuery.data && (detailQuery.data.status === "RESOLVED" || detailQuery.data.status === "CLOSED")) {
            if (!surveyShown.has(detailQuery.data.id)) {
                setSurveyTicketId(detailQuery.data.id);
            }
        }
    }, [detailQuery.data?.id, detailQuery.data?.status, surveyShown]);

    const handleSurveyClose = () => {
        if (surveyTicketId) {
            setSurveyShown(prev => new Set(prev).add(surveyTicketId));
        }
        setSurveyTicketId(null);
    };

    const hasPrivateAccess = useMemo(() => {
        const orders = ordersQuery.data?.results ?? [];
        return orders.some((order) => PRIVATE_ACCESS_STATES.has(order.state));
    }, [ordersQuery.data?.results]);

    const filteredKnowledgeItems = useMemo(() => {
        const keyword = search.trim().toLowerCase();
        if (!keyword) {
            return KB_ITEMS;
        }
        return KB_ITEMS.filter((item) => (
            item.title.toLowerCase().includes(keyword)
            || item.description.toLowerCase().includes(keyword)
        ));
    }, [search]);

    const filteredVideoItems = useMemo(() => {
        const keyword = search.trim().toLowerCase();
        if (!keyword) {
            return VIDEO_ITEMS;
        }
        return VIDEO_ITEMS.filter((item) => (
            item.title.toLowerCase().includes(keyword)
            || item.caption.toLowerCase().includes(keyword)
        ));
    }, [search]);

    const filteredTickets = useMemo(() => {
        const rows = ticketsQuery.data?.results ?? [];
        return rows.filter((row) => {
            if (statusFilter === "OPEN" && ["RESOLVED", "CLOSED"].includes(row.status)) {
                return false;
            }
            if (statusFilter === "CLOSED" && !["RESOLVED", "CLOSED"].includes(row.status)) {
                return false;
            }
            const keyword = search.trim().toLowerCase();
            if (!keyword) {
                return true;
            }
            return row.subject.toLowerCase().includes(keyword)
                || row.category.toLowerCase().includes(keyword)
                || row.latest_message_preview.toLowerCase().includes(keyword)
                || ticketRef(row.id).toLowerCase().includes(keyword);
        });
    }, [ticketsQuery.data?.results, search, statusFilter]);

    const openTicketThread = (ticketId: string) => {
        setSelectedTicketId(ticketId);
        setTimeout(() => {
            conversationSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 60);
    };

    const submitNewTicket = async () => {
        setActionError(null);
        if (!isCustomer) {
            setActionError("Session mismatch detected. Please sign in again with a customer account.");
            return;
        }
        if (!newSubject.trim() || !newMessage.trim()) {
            setActionError("Subject and message are required.");
            return;
        }
        try {
            const created = await createMutation.mutateAsync();
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: ["support", "tickets", "customer"] }),
                queryClient.invalidateQueries({ queryKey: ["support", "summary"] }),
            ]);
            setSelectedTicketId(created.id);
            setNewSubject("");
            setNewCategory("lab-access");
            setNewPriority("MEDIUM");
            setNewOrderId("");
            setNewMessage("");
            setShowCreate(false);
            setStatusFilter("OPEN");
            ticketsSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        } catch (error) {
            setActionError(errorMessageFrom(error));
        }
    };

    const sendReply = async () => {
        setActionError(null);
        if (!isCustomer) {
            setActionError("Session mismatch detected. Please sign in again with a customer account.");
            return;
        }
        if (!selectedTicketId) {
            return;
        }
        if (detailQuery.data?.status === "CLOSED" || detailQuery.data?.status === "RESOLVED") {
            setActionError("This ticket is closed. Please request support to reopen it before sending new messages.");
            return;
        }
        if (!replyMessage.trim()) {
            setActionError("Reply message cannot be empty.");
            return;
        }
        try {
            await replyMutation.mutateAsync();
            setReplyMessage("");
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: ["support", "tickets", "customer"] }),
                queryClient.invalidateQueries({ queryKey: ["support", "ticket-detail", selectedTicketId] }),
                queryClient.invalidateQueries({ queryKey: ["support", "summary"] }),
            ]);
        } catch (error) {
            setActionError(errorMessageFrom(error));
        }
    };

    if (!authReady) {
        return (
            <DashboardLayout role="CUSTOMER">
                <div className="mx-auto max-w-7xl rounded-2xl border border-[#2a3f6a] bg-[#0c1735] p-6 text-slate-300">
                    Initializing support center...
                </div>
            </DashboardLayout>
        );
    }

    if (!hasToken) {
        return (
            <DashboardLayout role="CUSTOMER">
                <div className="mx-auto max-w-7xl rounded-2xl border border-[#2a3f6a] bg-[#0c1735] p-6 text-slate-300">
                    <p className="text-sm">Please sign in to access support center.</p>
                    <Link href="/auth/login" className="mt-3 inline-flex rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white">
                        Go To Login
                    </Link>
                </div>
            </DashboardLayout>
        );
    }

    if (profileQuery.isLoading && !profileQuery.data) {
        return (
            <DashboardLayout role="CUSTOMER">
                <div className="mx-auto max-w-7xl rounded-2xl border border-[#2a3f6a] bg-[#0c1735] p-6 text-slate-300">
                    Validating your session...
                </div>
            </DashboardLayout>
        );
    }

    if (profileQuery.isError && !profileQuery.data) {
        return (
            <DashboardLayout role="CUSTOMER">
                <div className="mx-auto max-w-7xl rounded-2xl border border-rose-500/40 bg-rose-950/30 p-6 text-rose-200">
                    Session expired or invalid. Please sign in again.
                </div>
            </DashboardLayout>
        );
    }

    if (!isCustomer) {
        return (
            <DashboardLayout role="CUSTOMER">
                <div className="mx-auto max-w-7xl rounded-2xl border border-rose-500/40 bg-rose-950/30 p-6 text-rose-200">
                    This page is only available for customer accounts. Please sign in again using customer login.
                </div>
            </DashboardLayout>
        );
    }

    return (
        <DashboardLayout role="CUSTOMER">
            <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
                <section className="rounded-2xl border border-[#1f3158] bg-[#071331] px-6 py-8">
                    <div className="mx-auto max-w-3xl text-center">
                        <h1 className="text-5xl font-bold tracking-tight text-white">How can we help you today?</h1>
                        <div className="mt-4 flex flex-wrap items-center justify-center gap-3 text-xs">
                            <span className={cn(
                                "inline-flex items-center rounded-full border px-3 py-1 font-semibold",
                                healthQuery.data?.status === "operational"
                                    ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300"
                                    : "border-amber-500/50 bg-amber-500/10 text-amber-200"
                            )}>
                                {healthQuery.data?.status === "operational" ? "All Systems Operational" : "System Degraded"}
                            </span>
                            <span className={cn(
                                "inline-flex items-center gap-1 rounded-full border px-3 py-1 font-semibold",
                                hasPrivateAccess
                                    ? "border-sky-500/50 bg-sky-500/10 text-sky-300"
                                    : "border-slate-500/40 bg-slate-500/10 text-slate-300"
                            )}>
                                {hasPrivateAccess ? <Unlock size={12} /> : <Lock size={12} />}
                                {hasPrivateAccess ? "Private KB Unlocked" : "Private KB Locked"}
                            </span>
                        </div>
                    </div>

                    <div className="mx-auto mt-6 max-w-4xl rounded-2xl border border-[#2d4f84] bg-[#0d1f45] px-4 py-3 shadow-[0_0_35px_-20px_rgba(55,124,255,0.85)]">
                        <div className="flex items-center gap-3">
                            <Search size={18} className="text-slate-400" />
                            <input
                                type="text"
                                placeholder="Search documentation, error codes, or articles..."
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                                className="w-full bg-transparent text-base text-slate-100 placeholder:text-slate-500 focus:outline-none"
                            />
                            <span className="rounded-md border border-[#335787] bg-[#132a53] px-2 py-1 text-[11px] font-semibold text-slate-300">/ K</span>
                        </div>
                    </div>

                    <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                        <button
                            type="button"
                            onClick={() => setShowCreate(true)}
                            className="inline-flex items-center gap-2 rounded-xl bg-[#2f7dff] px-6 py-3 text-sm font-semibold text-white shadow-[0_14px_30px_-18px_rgba(47,125,255,0.95)]"
                        >
                            <Plus size={16} />
                            Create New Ticket
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setStatusFilter("ALL");
                                ticketsSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                            }}
                            className="inline-flex items-center gap-2 rounded-xl border border-[#324e7f] bg-[#102349] px-6 py-3 text-sm font-semibold text-slate-200"
                        >
                            <Ticket size={16} />
                            View Ticket History
                        </button>
                    </div>
                </section>

                {actionError && (
                    <p className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-sm text-rose-200">
                        {actionError}
                    </p>
                )}

                <section className="rounded-2xl border border-[#1f3158] bg-[#091734] p-5">
                    <div className="flex items-center justify-between">
                        <h2 className="inline-flex items-center gap-2 text-3xl font-semibold tracking-tight text-white">
                            <BookOpen size={18} className="text-[#68a2ff]" />
                            Knowledge Base
                        </h2>
                        <Link href="/orders/history" className="text-sm font-medium text-[#79abff]">View all articles</Link>
                    </div>
                    <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                        {filteredKnowledgeItems.map((item) => {
                            const allowed = canAccessContent(item.visibility, hasPrivateAccess);
                            return (
                                <Link
                                    key={item.id}
                                    href={allowed ? item.href : "#"}
                                    onClick={(event) => {
                                        if (!allowed) {
                                            event.preventDefault();
                                        }
                                    }}
                                    className={cn(
                                        "group rounded-2xl border p-4 transition",
                                        allowed
                                            ? "border-[#28456f] bg-[#112347] hover:border-[#3f6db6]"
                                            : "border-[#33486b] bg-[#0f1d3b]/70"
                                    )}
                                >
                                    <div className="flex items-center justify-between">
                                        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#2f4f7f] bg-[#0f2248]">
                                            <item.icon size={18} className="text-[#72a8ff]" />
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className={cn(
                                                "rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                                                item.visibility === "PUBLIC"
                                                    ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300"
                                                    : "border-violet-500/50 bg-violet-500/10 text-violet-200"
                                            )}>
                                                {item.visibility}
                                            </span>
                                            <ExternalLink size={14} className="text-slate-500 group-hover:text-slate-300" />
                                        </div>
                                    </div>
                                    <h3 className="mt-4 text-2xl font-semibold text-slate-100">{item.title}</h3>
                                    <p className="mt-2 text-sm text-slate-400">{item.description}</p>
                                    {!allowed && (
                                        <p className="mt-3 inline-flex items-center gap-1 text-xs text-amber-200">
                                            <Lock size={12} />
                                            Active lab required for private access
                                        </p>
                                    )}
                                </Link>
                            );
                        })}
                    </div>
                </section>

                <section className="grid gap-6 xl:grid-cols-[0.95fr_1.35fr]" ref={ticketsSectionRef}>
                    <article className="rounded-2xl border border-[#1f3158] bg-[#091734] p-5">
                        <h2 className="inline-flex items-center gap-2 text-3xl font-semibold tracking-tight text-white">
                            <Video size={18} className="text-[#68a2ff]" />
                            Video Tutorials
                        </h2>
                        <div className="mt-4 space-y-4">
                            {filteredVideoItems.map((video) => {
                                const allowed = canAccessContent(video.visibility, hasPrivateAccess);
                                return (
                                    <Link
                                        key={video.id}
                                        href={allowed ? video.href : "#"}
                                        onClick={(event) => {
                                            if (!allowed) {
                                                event.preventDefault();
                                            }
                                        }}
                                        className={cn(
                                            "block overflow-hidden rounded-2xl border",
                                            allowed
                                                ? "border-[#28456f] bg-[#112347]"
                                                : "border-[#33486b] bg-[#0f1d3b]/70"
                                        )}
                                    >
                                        <div className="relative h-44 bg-gradient-to-br from-[#2a3d63] via-[#23365d] to-[#1b2d52]">
                                            <span className="absolute bottom-3 right-3 rounded bg-[#0a1733] px-2 py-0.5 text-xs text-slate-200">
                                                {video.duration}
                                            </span>
                                            <span className={cn(
                                                "absolute left-3 top-3 rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                                                video.visibility === "PUBLIC"
                                                    ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300"
                                                    : "border-violet-500/50 bg-violet-500/10 text-violet-200"
                                            )}>
                                                {video.visibility}
                                            </span>
                                            <div className="absolute bottom-3 left-3 flex h-9 w-9 items-center justify-center rounded-full border border-[#3b5c93] bg-[#0f2247]">
                                                <PlayCircle size={17} className="text-[#8ab4ff]" />
                                            </div>
                                        </div>
                                        <div className="p-4">
                                            <p className="text-2xl font-semibold text-slate-100">{video.title}</p>
                                            <p className="mt-2 text-sm text-slate-400">{video.caption}</p>
                                            {!allowed && (
                                                <p className="mt-2 inline-flex items-center gap-1 text-xs text-amber-200">
                                                    <Lock size={12} />
                                                    Private tutorial locked
                                                </p>
                                            )}
                                        </div>
                                    </Link>
                                );
                            })}
                        </div>
                    </article>

                    <article className="rounded-2xl border border-[#1f3158] bg-[#091734] p-0">
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1f3158] px-5 py-4">
                            <h2 className="inline-flex items-center gap-2 text-3xl font-semibold tracking-tight text-white">
                                <Ticket size={18} className="text-[#68a2ff]" />
                                Recent Tickets
                            </h2>
                            <div className="inline-flex rounded-lg border border-[#314d7c] bg-[#0f2248] p-1">
                                {(["OPEN", "CLOSED"] as const).map((value) => (
                                    <button
                                        key={value}
                                        type="button"
                                        onClick={() => setStatusFilter(value)}
                                        className={cn(
                                            "rounded-md px-3 py-1.5 text-xs font-semibold",
                                            statusFilter === value
                                                ? "bg-[#2f7dff] text-white"
                                                : "text-slate-300"
                                        )}
                                    >
                                        {value}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="overflow-x-auto">
                            <table className="w-full min-w-[780px] text-left">
                                <thead>
                                    <tr className="border-b border-[#1f3158] text-xs uppercase tracking-[0.14em] text-slate-500">
                                        <th className="px-5 py-3">ID</th>
                                        <th className="px-5 py-3">Subject</th>
                                        <th className="px-5 py-3">Status</th>
                                        <th className="px-5 py-3">Priority</th>
                                        <th className="px-5 py-3">SLA</th>
                                        <th className="px-5 py-3">Last Updated</th>
                                        <th className="px-5 py-3 text-right">Action</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {ticketsQuery.isLoading && (
                                        <tr>
                                            <td colSpan={7} className="px-5 py-5 text-sm text-slate-400">
                                                <Loader2 size={14} className="mr-2 inline animate-spin" />
                                                Loading tickets...
                                            </td>
                                        </tr>
                                    )}
                                    {!ticketsQuery.isLoading && filteredTickets.length === 0 && (
                                        <tr>
                                            <td colSpan={7} className="px-5 py-5 text-sm text-slate-400">No tickets found for selected filter.</td>
                                        </tr>
                                    )}
                                    {filteredTickets.slice(0, 8).map((ticket) => (
                                        <tr
                                            key={ticket.id}
                                            className={cn(
                                                "cursor-pointer border-b border-[#1f3158] transition hover:bg-[#10244b]/45",
                                                selectedTicketId === ticket.id && "bg-[#10244b]/70"
                                            )}
                                            onClick={() => openTicketThread(ticket.id)}
                                        >
                                            <td className="px-5 py-4 text-sm text-slate-400">{ticketRef(ticket.id)}</td>
                                            <td className="px-5 py-4">
                                                <p className="font-semibold text-slate-100">{ticket.subject}</p>
                                                <p className="text-xs text-slate-400">{ticket.category || "General support"}</p>
                                            </td>
                                            <td className="px-5 py-4">
                                                <StatusBadge status={formatStatusLabel(ticket.status)} variant={statusVariant(ticket.status)} />
                                            </td>
                                            <td className={cn("px-5 py-4 text-sm font-semibold", priorityTone(ticket.priority))}>{ticket.priority}</td>
                                            <td className="px-5 py-4 text-sm">
                                                {ticket.first_response_sla ? (
                                                    <SLATimer 
                                                        slaDeadline={new Date(ticket.first_response_sla)} 
                                                        slaStatus={ticket.sla_status} 
                                                    />
                                                ) : (
                                                    <span className="text-slate-500">-</span>
                                                )}
                                            </td>
                                            <td className="px-5 py-4 text-sm text-slate-300">{formatDateTime(ticket.updated_at)}</td>
                                            <td className="px-5 py-4 text-right">
                                                <button
                                                    type="button"
                                                    onClick={(event) => {
                                                        event.stopPropagation();
                                                        openTicketThread(ticket.id);
                                                    }}
                                                    className="rounded-md px-3 py-1.5 text-sm font-semibold text-[#7db1ff] hover:bg-[#113060]"
                                                >
                                                    View
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        <div className="border-t border-[#1f3158] px-5 py-3 text-xs text-slate-400">
                            Showing {Math.min(filteredTickets.length, 8)} of {filteredTickets.length} tickets
                        </div>
                    </article>
                </section>

                {selectedTicketId && (
                    <section ref={conversationSectionRef} className="rounded-2xl border border-[#1f3158] bg-[#091734] p-0">
                        <div className="border-b border-[#1f3158] px-5 py-4">
                            <h3 className="inline-flex items-center gap-2 text-2xl font-semibold tracking-tight text-white">
                                <MessageSquare size={16} className="text-[#68a2ff]" />
                                Ticket Conversation
                            </h3>
                            {detailQuery.data && (
                                <p className="mt-1 text-sm text-slate-400">
                                    {ticketRef(detailQuery.data.id)} • {detailQuery.data.subject} • Assigned to {detailQuery.data.assigned_to_name || "unassigned"}
                                </p>
                            )}
                        </div>

                        <div className="max-h-[300px] space-y-3 overflow-y-auto px-5 py-4">
                            {detailQuery.isLoading && (
                                <p className="text-sm text-slate-400">
                                    <Loader2 size={14} className="mr-2 inline animate-spin" />
                                    Loading conversation...
                                </p>
                            )}
                            {!detailQuery.isLoading && !detailQuery.data && (
                                <p className="text-sm text-slate-400">Unable to load this ticket conversation.</p>
                            )}
                            {detailQuery.data?.messages.map((message) => {
                                const isMine = message.sender_role === "CUSTOMER";
                                return (
                                    <div key={message.id} className={cn("flex", isMine ? "justify-end" : "justify-start")}>
                                        <div
                                            className={cn(
                                                "max-w-[80%] rounded-lg border px-3 py-2",
                                                isMine
                                                    ? "border-[#2c5fac] bg-[#123468] text-[#d7e7ff]"
                                                    : "border-[#32517d] bg-[#0f2348] text-slate-200"
                                            )}
                                        >
                                            <p className="text-xs font-semibold text-slate-300">
                                                {message.sender_name} • {message.sender_role.replace("_", " ")}
                                            </p>
                                            <p className="mt-1 text-sm">{message.body}</p>
                                            <p className="mt-1 text-[11px] text-slate-400">{formatDateTime(message.created_at)}</p>
                                        </div>
                                    </div>
                                );
                            })}
                            {detailQuery.data?.status === "CLOSED" && (
                                <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4">
                                    <p className="text-xs font-semibold uppercase tracking-[0.12em] text-emerald-300">Closure Summary</p>
                                    <div className="mt-2 space-y-2 text-sm">
                                        <p className="text-slate-100"><span className="font-semibold text-slate-300">Problem:</span> {detailQuery.data.problem_description || "-"}</p>
                                        <p className="text-slate-100"><span className="font-semibold text-slate-300">Troubleshooting:</span> {detailQuery.data.troubleshooting_done || "-"}</p>
                                        <p className="text-slate-100"><span className="font-semibold text-slate-300">Resolution:</span> {detailQuery.data.resolution_summary || "-"}</p>
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="border-t border-[#1f3158] px-5 py-4">
                            <div className="flex items-center gap-2 rounded-lg border border-[#31507d] bg-[#102349] px-3 py-2">
                                <input
                                    type="text"
                                    value={replyMessage}
                                    onChange={(event) => setReplyMessage(event.target.value)}
                                    placeholder={detailQuery.data?.status === "CLOSED" ? "Ticket is closed. Ask support to reopen." : "Reply to support team..."}
                                    disabled={detailQuery.data?.status === "CLOSED" || detailQuery.data?.status === "RESOLVED"}
                                    className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
                                />
                                <button
                                    type="button"
                                    disabled={
                                        !selectedTicketId
                                        || replyMutation.isPending
                                        || detailQuery.data?.status === "CLOSED"
                                        || detailQuery.data?.status === "RESOLVED"
                                    }
                                    onClick={() => {
                                        void sendReply();
                                    }}
                                    className="inline-flex items-center gap-1 rounded-md bg-[#2a7fff] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
                                >
                                    <Send size={13} />
                                    Send
                                </button>
                            </div>
                            {detailQuery.data?.status === "PENDING_CUSTOMER" && (
                                <p className="mt-2 inline-flex items-center gap-1 text-xs text-amber-200">
                                    <CircleAlert size={12} />
                                    Support is waiting for your response on this ticket.
                                </p>
                            )}
                            {detailQuery.data?.status === "SUPPORT_PENDING" && (
                                <p className="mt-2 inline-flex items-center gap-1 text-xs text-sky-200">
                                    <CircleAlert size={12} />
                                    Support team is currently reviewing your latest response.
                                </p>
                            )}
                            {(detailQuery.data?.status === "CLOSED" || detailQuery.data?.status === "RESOLVED") && (
                                <p className="mt-2 inline-flex items-center gap-1 text-xs text-emerald-300">
                                    <CircleAlert size={12} />
                                    Ticket is closed. A support engineer must reopen it before new replies can be sent.
                                </p>
                            )}
                        </div>
                    </section>
                )}

                <footer className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-[#1f3158] px-1 pt-4 text-xs text-slate-500">
                    <p>© 2026 CloudMyLab. All rights reserved.</p>
                    <div className="flex gap-4">
                        <Link href="/orders/history" className="hover:text-slate-300">Privacy Policy</Link>
                        <Link href="/orders/history" className="hover:text-slate-300">Terms of Service</Link>
                        <Link href="/admin/health" className="hover:text-slate-300">Status Page</Link>
                    </div>
                </footer>
            </div>

            {showCreate && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#020714]/75 p-4 backdrop-blur-sm">
                    <div className="w-full max-w-2xl rounded-2xl border border-[#2b4675] bg-[#0b1733] p-5 shadow-2xl">
                        <h2 className="text-lg font-semibold uppercase tracking-[0.12em] text-slate-300">Create Support Ticket</h2>
                        <div className="mt-3 grid gap-3 md:grid-cols-2">
                            <input
                                type="text"
                                value={newSubject}
                                onChange={(event) => setNewSubject(event.target.value)}
                                placeholder="Ticket subject"
                                className="h-11 rounded-md border border-[#325180] bg-[#0f2247] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
                            />
                            <select
                                value={newOrderId}
                                onChange={(event) => setNewOrderId(event.target.value)}
                                className="h-11 rounded-md border border-[#325180] bg-[#0f2247] px-3 text-sm text-slate-100 focus:outline-none"
                            >
                                <option value="">No linked order</option>
                                {(ordersQuery.data?.results ?? []).map((order) => (
                                    <option key={order.id} value={order.id}>
                                        {order.primary_product_name || "Lab Order"} ({order.state})
                                    </option>
                                ))}
                            </select>
                            <input
                                type="text"
                                value={newCategory}
                                onChange={(event) => setNewCategory(event.target.value)}
                                placeholder="Category (e.g. connectivity)"
                                className="h-11 rounded-md border border-[#325180] bg-[#0f2247] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
                            />
                            <select
                                value={newPriority}
                                onChange={(event) => setNewPriority(event.target.value as SupportTicket["priority"])}
                                className="h-11 rounded-md border border-[#325180] bg-[#0f2247] px-3 text-sm text-slate-100 focus:outline-none"
                            >
                                <option value="LOW">Low</option>
                                <option value="MEDIUM">Medium</option>
                                <option value="HIGH">High</option>
                                <option value="URGENT">Urgent</option>
                            </select>
                        </div>
                        <textarea
                            value={newMessage}
                            onChange={(event) => setNewMessage(event.target.value)}
                            placeholder="Describe your issue with exact lab/order details, timestamps, and observed error text..."
                            className="mt-3 min-h-[110px] w-full rounded-md border border-[#325180] bg-[#0f2247] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
                        />
                        <div className="mt-4 flex items-center justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setShowCreate(false)}
                                className="rounded-md border border-[#355687] bg-[#102349] px-4 py-2 text-sm font-semibold text-slate-200"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    void submitNewTicket();
                                }}
                                disabled={createMutation.isPending}
                                className="rounded-md bg-[#2a7fff] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                            >
                                {createMutation.isPending ? "Creating..." : "Submit Ticket"}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {surveyTicketId && (
                <SurveyModal
                    isOpen={true}
                    onClose={handleSurveyClose}
                    ticketId={surveyTicketId}
                />
            )}
        </DashboardLayout>
    );
}
