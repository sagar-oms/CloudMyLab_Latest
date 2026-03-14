"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
    AlertTriangle,
    Check,
    CheckCircle2,
    ChevronRight,
    Circle,
    Clock3,
    ExternalLink,
    Loader2,
    RefreshCcw,
    ShieldCheck,
    TerminalSquare,
    UserRound,
    Wrench,
    X,
    XCircle,
} from "lucide-react";
import api from "@/lib/api";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatOrderRef } from "@/lib/orderRef";
import { AuthUser, isStaffRole } from "@/lib/types";
import { cn } from "@/lib/utils";

interface QueueProgress {
    total_required: number;
    passed_required: number;
    failed_required: number;
    all_required_passed: boolean;
}

interface OrderCustomer {
    id: string;
    email: string;
    first_name: string;
    last_name: string;
}

interface OrderItem {
    id: string;
    product_id: string;
    product_name: string;
    product_type: string;
    lab_name: string;
    start_time: string;
    end_time: string;
    duration_days: number;
    state: string;
    lab_access_url?: string | null;
    lab_credentials?: Record<string, unknown> | null;
    access_details?: {
        lab?: Record<string, unknown> | null;
        eveng?: Record<string, unknown> | null;
        openstack?: Record<string, unknown> | null;
        inuvika?: Record<string, unknown> | null;
        runner?: Record<string, unknown> | null;
    } | null;
}

interface ProductGuideDetail {
    id: string;
    resource_metadata?: Record<string, unknown> | null;
}

interface OrderStateHistoryEntry {
    from_state: string;
    to_state: string;
    triggered_by: string;
    actor: string | null;
    notes: string;
    created_at: string;
}

interface QAChecklistItem {
    checklist_key: string;
    label: string;
    description: string;
    is_required: boolean;
    display_order: number;
    status: "PENDING" | "PASSED" | "FAILED" | "RESOLVED";
    checked_by: string | null;
    checked_by_name: string | null;
    checked_at: string | null;
    notes: string;
    failure_reason: string;
}

interface QATemplatePreviewItem {
    product_id: string;
    product_name: string;
    checklist_key: string;
    label: string;
    description: string;
    is_required: boolean;
    display_order: number;
}

type InspectionLogChannel = "awx" | "stripe" | "api" | "system";
type InspectionLogLevel = "debug" | "info" | "success" | "warning" | "error";

interface InspectionLogEntry {
    id: string;
    channel: InspectionLogChannel;
    level: InspectionLogLevel;
    source: string;
    title: string;
    message: string;
    timestamp: string;
    context?: Record<string, unknown> | null;
}

interface OrderInspectionLogs {
    awx: InspectionLogEntry[];
    stripe: InspectionLogEntry[];
    api: InspectionLogEntry[];
    system: InspectionLogEntry[];
    unavailable_sources: string[];
}

interface AWXJobSummary {
    id: string;
    awx_job_id: number;
    job_type: string;
    status: string;
    launched_at: string;
    completed_at: string | null;
    failure_step: string;
    error_message: string;
}

interface AWXRawLogResponse {
    job_id: string;
    awx_job_id: number;
    status: string;
    launched_at: string;
    completed_at: string | null;
    log_path: string;
    source: "runner_file" | "callback_error" | "missing";
    line_count: number;
    truncated: boolean;
    content: string;
}

interface AccessGuideRegenerateResponse {
    generated_at: string;
    filename: string;
    mime_type: string;
    content?: string;
    content_base64?: string;
}

interface AuditEntry {
    id: string;
    event_type: string;
    triggered_by: string;
    before_state: string;
    after_state: string;
    created_at: string;
}

interface AdminOrderDetail {
    id: string;
    state: string;
    total_amount_usd: string;
    created_at: string;
    updated_at: string;
    customer: OrderCustomer;
    items: OrderItem[];
    state_history: OrderStateHistoryEntry[];
    qa_items: QAChecklistItem[];
    qa_items_initialized: boolean;
    qa_template_preview: QATemplatePreviewItem[];
    qa_progress: QueueProgress;
    can_deliver: boolean;
    failure_recovery: {
        can_retry: boolean;
        available_strategies: Array<"FULL_RETRY" | "FAILED_STEP">;
        default_strategy: "FULL_RETRY" | "FAILED_STEP";
        last_failure_step: string;
        last_error_message: string;
        recommended_action: string;
        scope_notice: string;
        destroy_attempts: number;
        destroy_max_attempts: number;
        destroy_retry_interval_minutes: number;
        next_destroy_retry_at: string | null;
    };
}

type RetryStrategy = "FULL_RETRY" | "FAILED_STEP";
type GuideOutputFormat = "markdown" | "docx" | "pdf";

interface PaginatedResponse<T> {
    count: number;
    next: string | null;
    previous: string | null;
    results: T[];
}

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

function formatName(customer: OrderCustomer): string {
    const fullName = `${customer.first_name} ${customer.last_name}`.trim();
    return fullName || customer.email;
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

function qaPercent(progress: QueueProgress): number {
    if (progress.total_required <= 0) {
        return 0;
    }
    return Math.round((progress.passed_required / progress.total_required) * 100);
}

function shortId(value: string | null): string {
    if (!value) {
        return "UNASSIGNED";
    }
    return `${value.slice(0, 8)}...`;
}

function statusVariant(state: string): "primary" | "success" | "warning" | "error" | "default" {
    if (state === "SUPPORT_QA") {
        return "primary";
    }
    if (state === "READY_FOR_DELIVERY" || state === "ACTIVE") {
        return "success";
    }
    if (state === "QA_FAILED" || state === "FAILED" || state === "DESTROY_FAILED" || state === "CANCELLED") {
        return "error";
    }
    if (state === "PROVISIONING" || state === "PROVISIONING_SCHEDULED") {
        return "warning";
    }
    return "default";
}

function checklistStatusVariant(status: QAChecklistItem["status"]): "primary" | "success" | "warning" | "error" | "default" {
    if (status === "PASSED") {
        return "success";
    }
    if (status === "FAILED") {
        return "error";
    }
    if (status === "RESOLVED") {
        return "warning";
    }
    if (status === "PENDING") {
        return "primary";
    }
    return "default";
}

function actionError(error: unknown): string {
    if (typeof error === "object" && error !== null) {
        const maybeResponse = (error as { response?: { data?: { detail?: string; message?: string } } }).response;
        return maybeResponse?.data?.detail || maybeResponse?.data?.message || "Action failed.";
    }
    return "Action failed.";
}

function asString(value: unknown): string | null {
    if (typeof value !== "string") {
        return null;
    }
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
}

function readGuideLinks(metadata: Record<string, unknown> | null | undefined): Array<{ label: string; url: string; helper: string }> {
    if (!metadata) {
        return [];
    }

    const mappings: Array<{ key: string; label: string; helper: string }> = [
        { key: "access_guide_pdf_url", label: "Access Guide (PDF)", helper: "Customer-ready reference" },
        { key: "access_guide_docx_url", label: "Access Guide (DOCX)", helper: "Editable handoff version" },
        { key: "guide_pdf_url", label: "Guide Pack (PDF)", helper: "Generated from product metadata" },
        { key: "guide_docx_url", label: "Guide Pack (DOCX)", helper: "Generated from product metadata" },
        { key: "docs_url", label: "Documentation Portal", helper: "External product documentation" },
        { key: "runbook_url", label: "Runbook", helper: "Operational runbook" },
    ];

    return mappings
        .map((entry) => {
            const url = asString(metadata[entry.key]);
            if (!url) {
                return null;
            }
            return { label: entry.label, url, helper: entry.helper };
        })
        .filter((entry): entry is { label: string; url: string; helper: string } => entry !== null);
}

function readAccessFields(primaryItem: OrderItem | null | undefined): Array<{
    key: string;
    title: string;
    accent: string;
    fields: Array<{ key: string; label: string; value: string; href?: string }>;
}> {
    if (!primaryItem) {
        return [];
    }

    const details = primaryItem.access_details ?? {};
    const credentials = primaryItem.lab_credentials ?? {};
    const fallbackUsername = asString(credentials.eveng_username) || asString(credentials.username);
    const fallbackPassword = asString(credentials.eveng_password) || asString(credentials.password);
    const fallbackVdiUrl = asString(credentials.vdi_session_url);
    const fallbackLabUrl = asString(primaryItem.lab_access_url);

    const sections = [
        {
            key: "lab",
            title: "Lab",
            accent: "border-[#355a91] bg-[#102349]",
            fields: [
                {
                    key: "lab_access_url",
                    label: "Access URL",
                    value: asString(details?.lab?.access_url) || fallbackLabUrl || "-",
                    href: asString(details?.lab?.access_url) || fallbackLabUrl || undefined,
                },
                { key: "lab_uuid", label: "Lab UUID", value: asString(details?.lab?.lab_uuid) || "-" },
                { key: "lab_name", label: "Lab Name", value: asString(details?.lab?.lab_name) || primaryItem.lab_name || "-" },
                { key: "lab_status", label: "Status", value: asString(details?.lab?.status) || "-" },
            ],
        },
        {
            key: "eveng",
            title: "EVE-NG",
            accent: "border-cyan-500/35 bg-cyan-950/20",
            fields: [
                { key: "eveng_base_url", label: "Base URL", value: asString(details?.eveng?.base_url) || "-" },
                {
                    key: "eveng_lab_url",
                    label: "Lab URL",
                    value: asString(details?.eveng?.lab_url) || asString(details?.lab?.access_url) || fallbackLabUrl || "-",
                    href: asString(details?.eveng?.lab_url) || asString(details?.lab?.access_url) || fallbackLabUrl || undefined,
                },
                { key: "eveng_username", label: "Username", value: asString(details?.eveng?.username) || fallbackUsername || "-" },
                { key: "eveng_password", label: "Password", value: asString(details?.eveng?.password) || fallbackPassword || "-" },
                { key: "eveng_verify_tls", label: "TLS Verify", value: asString(details?.eveng?.verify_tls) || "-" },
                { key: "eveng_node_start_skipped", label: "Node Start Skipped", value: asString(details?.eveng?.node_start_skipped) || "-" },
                { key: "eveng_status", label: "Status", value: asString(details?.eveng?.status) || "-" },
            ],
        },
        {
            key: "openstack",
            title: "OpenStack",
            accent: "border-violet-500/35 bg-violet-950/20",
            fields: [
                { key: "openstack_vm_id", label: "VM ID", value: asString(details?.openstack?.vm_id) || "-" },
                { key: "openstack_vm_ip", label: "VM IP", value: asString(details?.openstack?.vm_ip) || "-" },
                { key: "openstack_shared_vm_ip", label: "Shared VM IP", value: asString(details?.openstack?.shared_vm_ip) || "-" },
                { key: "openstack_network_id", label: "Network ID", value: asString(details?.openstack?.network_id) || "-" },
                { key: "openstack_router_id", label: "Router ID", value: asString(details?.openstack?.router_id) || "-" },
                { key: "openstack_project", label: "Project", value: asString(details?.openstack?.project_name) || "-" },
                { key: "openstack_region", label: "Region", value: asString(details?.openstack?.region_name) || "-" },
                { key: "openstack_status", label: "Status", value: asString(details?.openstack?.status) || "-" },
            ],
        },
        {
            key: "inuvika",
            title: "Inuvika",
            accent: "border-emerald-500/35 bg-emerald-950/20",
            fields: [
                { key: "inuvika_host", label: "Host", value: asString(details?.inuvika?.host) || "-" },
                { key: "inuvika_base_api", label: "Base API", value: asString(details?.inuvika?.base_api) || "-" },
                { key: "inuvika_tenant_id", label: "Tenant ID", value: asString(details?.inuvika?.tenant_id) || "-" },
                { key: "inuvika_tenant_name", label: "Tenant Name", value: asString(details?.inuvika?.tenant_name) || "-" },
                {
                    key: "inuvika_vdi_session_url",
                    label: "VDI Session URL",
                    value: asString(details?.inuvika?.vdi_session_url) || fallbackVdiUrl || "-",
                    href: asString(details?.inuvika?.vdi_session_url) || fallbackVdiUrl || undefined,
                },
                { key: "inuvika_username", label: "Username", value: asString(details?.inuvika?.username) || "-" },
                {
                    key: "inuvika_password",
                    label: "Password",
                    value: asString(details?.inuvika?.password) || asString(details?.eveng?.password) || fallbackPassword || "-",
                },
                { key: "inuvika_status", label: "Status", value: asString(details?.inuvika?.status) || "-" },
            ],
        },
        {
            key: "runner",
            title: "Runner",
            accent: "border-amber-500/35 bg-amber-950/20",
            fields: [
                { key: "runner_awx_job_id", label: "Runner Job ID", value: asString(details?.runner?.awx_job_id) || "-" },
                { key: "runner_log_path", label: "Log Path", value: asString(details?.runner?.log_path) || "-" },
            ],
        },
    ];

    const hasAny = sections.some((section) =>
        section.fields.some((field) => field.value !== "-")
    );

    if (!hasAny) {
        return [
            {
                key: "pending",
                title: "Access Details",
                accent: "border-[#355a91] bg-[#102349]",
                fields: [{ key: "pending", label: "Status", value: "Access credentials will appear once provisioning completes." }],
            },
        ];
    }

    return sections;
}

function timelineDot(state: string) {
    if (state === "SUPPORT_QA" || state === "READY_FOR_DELIVERY" || state === "ACTIVE") {
        return <CheckCircle2 size={16} className="text-[#4b9bff]" />;
    }
    if (state === "QA_FAILED" || state === "FAILED" || state === "DESTROY_FAILED" || state === "CANCELLED") {
        return <AlertTriangle size={16} className="text-rose-300" />;
    }
    return <Circle size={14} className="text-[#6fa2ff]" />;
}

function logLevelClass(level: InspectionLogLevel): string {
    if (level === "error") {
        return "text-rose-300";
    }
    if (level === "warning") {
        return "text-amber-300";
    }
    if (level === "success") {
        return "text-emerald-300";
    }
    if (level === "debug") {
        return "text-violet-300";
    }
    return "text-sky-300";
}

function logBadgeVariant(level: InspectionLogLevel): "primary" | "success" | "warning" | "error" | "default" {
    if (level === "error") {
        return "error";
    }
    if (level === "warning") {
        return "warning";
    }
    if (level === "success") {
        return "success";
    }
    if (level === "debug") {
        return "primary";
    }
    return "default";
}

function activityTitle(entry: InspectionLogEntry): string {
    if (entry.source.startsWith("api.staff")) {
        return "ADMIN ACTION";
    }
    if (entry.source.includes("webhook")) {
        return "WEBHOOK";
    }
    if (entry.source.startsWith("api.system")) {
        return "SYSTEM ACTION";
    }
    if (entry.channel === "system") {
        return "SYSTEM LOG";
    }
    return "ACTIVITY";
}

function renderContext(context: Record<string, unknown> | null | undefined): string {
    if (!context || Object.keys(context).length === 0) {
        return "";
    }
    return JSON.stringify(context, null, 2);
}

function deliverDisabledReason(order: AdminOrderDetail | undefined, isMutating: boolean): string | undefined {
    if (!order) {
        return "Loading order";
    }
    if (isMutating) {
        return "Please wait for current action";
    }
    if (order.can_deliver) {
        return undefined;
    }
    if (order.state === "SUPPORT_QA" || order.state === "QA_FAILED") {
        return "Pass all required QA items first";
    }
    if (order.state === "PROVISIONING" || order.state === "PROVISIONING_SCHEDULED" || order.state === "PROVISIONING_COMPLETE") {
        return "Delivery is available after QA stage";
    }
    if (order.state === "ACTIVE") {
        return "Order already delivered";
    }
    return "Order is not deliverable in current state";
}

function downloadGuidePayload(orderId: string, payload: AccessGuideRegenerateResponse): void {
    let blob: Blob;
    if (payload.content_base64) {
        const raw = atob(payload.content_base64);
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i += 1) {
            bytes[i] = raw.charCodeAt(i);
        }
        blob = new Blob([bytes], { type: payload.mime_type || "application/octet-stream" });
    } else {
        blob = new Blob([payload.content ?? ""], { type: payload.mime_type || "text/markdown" });
    }

    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = payload.filename || `access-guide-${orderId.slice(0, 8)}.md`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.URL.revokeObjectURL(url);
}

export default function QAWorkbenchPage() {
    const params = useParams();
    const orderIdParam = params?.id;
    const orderId = Array.isArray(orderIdParam) ? orderIdParam[0] : orderIdParam || "";
    const queryClient = useQueryClient();

    const [authReady, setAuthReady] = useState(false);
    const [hasToken, setHasToken] = useState(false);
    const [sessionUser, setSessionUser] = useState<AuthUser | null>(null);
    const [actionFeedback, setActionFeedback] = useState<string | null>(null);
    const [actionErrorMessage, setActionErrorMessage] = useState<string | null>(null);
    const [qaDrafts, setQaDrafts] = useState<Record<string, string>>({});
    const [qaDensity, setQaDensity] = useState<"comfortable" | "dense">("dense");
    const [railTab, setRailTab] = useState<"timeline" | "activity">("timeline");
    const [activeLogTab, setActiveLogTab] = useState<InspectionLogChannel>("awx");
    const [selectedAwxJobId, setSelectedAwxJobId] = useState<string>("");
    const [guideGeneratedAt, setGuideGeneratedAt] = useState<string | null>(null);
    const [guideDownloadError, setGuideDownloadError] = useState<string | null>(null);

    useEffect(() => {
        const { token, user } = loadAuthSnapshot();
        setHasToken(Boolean(token));
        setSessionUser(user);
        setAuthReady(true);
    }, []);

    const isStaff = Boolean(sessionUser && isStaffRole(sessionUser.role));
    const isAdmin = sessionUser?.role === "ADMIN";

    const detailQuery = useQuery({
        queryKey: ["admin", "order-detail", orderId],
        enabled: authReady && hasToken && isStaff && Boolean(orderId),
        queryFn: async () => {
            const response = await api.get<AdminOrderDetail>(`/api/v1/admin/orders/${orderId}`);
            return response.data;
        },
    });

    const awxJobsQuery = useQuery({
        queryKey: ["admin", "order-awx-jobs", orderId],
        enabled: authReady && hasToken && isStaff && Boolean(orderId),
        queryFn: async () => {
            const response = await api.get<AWXJobSummary[]>(`/api/v1/admin/orders/${orderId}/awx-jobs`);
            return response.data;
        },
        refetchInterval: 30_000,
    });

    const auditQuery = useQuery({
        queryKey: ["admin", "order-audit", orderId],
        enabled: authReady && hasToken && isStaff && Boolean(orderId),
        queryFn: async () => {
            const response = await api.get<PaginatedResponse<AuditEntry>>(`/api/v1/admin/orders/${orderId}/audit`, {
                params: { per_page: 10 },
            });
            return response.data;
        },
    });

    const logsQuery = useQuery({
        queryKey: ["admin", "order-logs", orderId],
        enabled: authReady && hasToken && isStaff && Boolean(orderId),
        queryFn: async () => {
            const response = await api.get<OrderInspectionLogs>(`/api/v1/admin/orders/${orderId}/logs`);
            return response.data;
        },
        refetchInterval: 30_000,
    });

    const primaryProductId = detailQuery.data?.items?.[0]?.product_id ?? "";
    const productDetailQuery = useQuery({
        queryKey: ["admin", "product-detail", primaryProductId],
        enabled: authReady && hasToken && isStaff && Boolean(primaryProductId),
        queryFn: async () => {
            const response = await api.get<ProductGuideDetail>(`/api/v1/products/${primaryProductId}`);
            return response.data;
        },
    });

    const awxRawLogQuery = useQuery({
        queryKey: ["admin", "order-awx-raw-log", orderId, selectedAwxJobId],
        enabled: authReady && hasToken && isStaff && Boolean(orderId) && Boolean(selectedAwxJobId) && activeLogTab === "awx",
        queryFn: async () => {
            const response = await api.get<AWXRawLogResponse>(
                `/api/v1/admin/orders/${orderId}/awx-jobs/${selectedAwxJobId}/raw-log`,
                { params: { lines: 1200 } }
            );
            return response.data;
        },
        refetchInterval: 20_000,
    });

    useEffect(() => {
        const items = detailQuery.data?.qa_items ?? [];
        if (items.length === 0) {
            return;
        }

        const nextDrafts: Record<string, string> = {};
        items.forEach((item) => {
            nextDrafts[item.checklist_key] = item.notes || item.failure_reason || "";
        });
        setQaDrafts(nextDrafts);
    }, [detailQuery.data?.qa_items]);

    const completeItemMutation = useMutation({
        mutationFn: async ({ checklistKey, notes }: { checklistKey: string; notes: string }) => {
            const response = await api.post(`/api/v1/admin/orders/${orderId}/qa/complete-item`, {
                checklist_key: checklistKey,
                notes,
            });
            return response.data;
        },
    });

    const failItemMutation = useMutation({
        mutationFn: async ({ checklistKey, reason }: { checklistKey: string; reason: string }) => {
            const response = await api.post(`/api/v1/admin/orders/${orderId}/qa/fail-item`, {
                checklist_key: checklistKey,
                failure_reason: reason,
            });
            return response.data;
        },
    });

    const resolveItemMutation = useMutation({
        mutationFn: async ({ checklistKey, notes }: { checklistKey: string; notes: string }) => {
            const response = await api.post(`/api/v1/admin/orders/${orderId}/qa/resolve-item`, {
                checklist_key: checklistKey,
                notes,
            });
            return response.data;
        },
    });

    const deliverMutation = useMutation({
        mutationFn: async () => {
            const response = await api.post(`/api/v1/admin/orders/${orderId}/deliver`);
            return response.data;
        },
    });

    const cancelMutation = useMutation({
        mutationFn: async (reason: string) => {
            const response = await api.post(`/api/v1/admin/orders/${orderId}/cancel`, { reason });
            return response.data;
        },
    });

    const retryMutation = useMutation({
        mutationFn: async ({ notes, strategy }: { notes: string; strategy: RetryStrategy }) => {
            const response = await api.post(`/api/v1/admin/orders/${orderId}/retry-provisioning`, { notes, strategy });
            return response.data;
        },
    });
    const regenerateGuideMutation = useMutation({
        mutationFn: async (outputFormat: GuideOutputFormat) => {
            const response = await api.post<AccessGuideRegenerateResponse>(
                `/api/v1/admin/orders/${orderId}/access-guide/regenerate`,
                { output_format: outputFormat }
            );
            return response.data;
        },
        onSuccess: (payload) => {
            downloadGuidePayload(orderId, payload);
            setGuideGeneratedAt(payload.generated_at);
            setGuideDownloadError(null);
        },
        onError: (error) => {
            setGuideDownloadError(actionError(error));
        },
    });

    const anyMutationPending = completeItemMutation.isPending
        || failItemMutation.isPending
        || resolveItemMutation.isPending
        || deliverMutation.isPending
        || cancelMutation.isPending
        || retryMutation.isPending;

    const refetchPanels = async () => {
        await Promise.all([
            queryClient.invalidateQueries({ queryKey: ["admin", "queue"] }),
            queryClient.invalidateQueries({ queryKey: ["admin", "order-detail", orderId] }),
            queryClient.invalidateQueries({ queryKey: ["admin", "order-awx-jobs", orderId] }),
            queryClient.invalidateQueries({ queryKey: ["admin", "order-awx-raw-log", orderId] }),
            queryClient.invalidateQueries({ queryKey: ["admin", "order-audit", orderId] }),
            queryClient.invalidateQueries({ queryKey: ["admin", "order-logs", orderId] }),
        ]);
    };

    const draftFor = (checklistKey: string): string => qaDrafts[checklistKey] || "";

    const setDraft = (checklistKey: string, value: string) => {
        setQaDrafts((prev) => ({ ...prev, [checklistKey]: value }));
    };

    const submitComplete = async (checklistKey: string) => {
        setActionFeedback(null);
        setActionErrorMessage(null);
        const notes = draftFor(checklistKey).trim() || "Verified in QA workbench";
        try {
            await completeItemMutation.mutateAsync({ checklistKey, notes });
            setActionFeedback(`Checklist item '${checklistKey}' marked PASSED.`);
            await refetchPanels();
        } catch (error) {
            setActionErrorMessage(actionError(error));
        }
    };

    const submitFail = async (checklistKey: string) => {
        setActionFeedback(null);
        setActionErrorMessage(null);
        let reason = draftFor(checklistKey).trim();
        if (!reason) {
            reason = window.prompt("Failure reason (required)", "Validation failed during QA") || "";
        }
        if (!reason) {
            return;
        }
        try {
            await failItemMutation.mutateAsync({ checklistKey, reason });
            setActionFeedback(`Checklist item '${checklistKey}' marked FAILED.`);
            await refetchPanels();
        } catch (error) {
            setActionErrorMessage(actionError(error));
        }
    };

    const submitResolve = async (checklistKey: string) => {
        setActionFeedback(null);
        setActionErrorMessage(null);
        const notes = draftFor(checklistKey).trim() || "Resolved and ready for re-verification";
        try {
            await resolveItemMutation.mutateAsync({ checklistKey, notes });
            setActionFeedback(`Checklist item '${checklistKey}' marked RESOLVED.`);
            await refetchPanels();
        } catch (error) {
            setActionErrorMessage(actionError(error));
        }
    };

    const submitDeliver = async () => {
        setActionFeedback(null);
        setActionErrorMessage(null);
        try {
            await deliverMutation.mutateAsync();
            setActionFeedback("Order delivered to customer.");
            await refetchPanels();
        } catch (error) {
            setActionErrorMessage(actionError(error));
        }
    };

    const submitCancel = async () => {
        const reason = window.prompt("Cancellation reason", "Cancelled by admin from QA workbench");
        if (!reason) {
            return;
        }
        setActionFeedback(null);
        setActionErrorMessage(null);
        try {
            await cancelMutation.mutateAsync(reason);
            setActionFeedback("Order cancelled.");
            await refetchPanels();
        } catch (error) {
            setActionErrorMessage(actionError(error));
        }
    };

    const submitRetry = async (strategy: RetryStrategy) => {
        const defaultPrompt = strategy === "FAILED_STEP"
            ? "Retry requested from failed-step context in QA workbench"
            : "Retry requested from QA workbench";
        const notes = window.prompt("Retry notes", defaultPrompt);
        if (notes === null) {
            return;
        }
        setActionFeedback(null);
        setActionErrorMessage(null);
        try {
            await retryMutation.mutateAsync({ notes, strategy });
            setActionFeedback(
                strategy === "FAILED_STEP"
                    ? "Failed-step retry launched (full workflow re-run with failed-step context)."
                    : "Full workflow retry launched."
            );
            await refetchPanels();
        } catch (error) {
            setActionErrorMessage(actionError(error));
        }
    };

    const order = detailQuery.data;
    const primaryItem = order?.items?.[0] ?? null;
    const guideLinks = readGuideLinks(productDetailQuery.data?.resource_metadata);
    const accessSections = readAccessFields(primaryItem);
    const awxJobs = useMemo(() => awxJobsQuery.data ?? [], [awxJobsQuery.data]);
    useEffect(() => {
        if (!selectedAwxJobId && awxJobs.length > 0) {
            setSelectedAwxJobId(awxJobs[0].id);
        }
    }, [awxJobs, selectedAwxJobId]);
    const latestAwxJob = awxJobs[0] ?? null;
    const selectedAwxJob = awxJobs.find((job) => job.id === selectedAwxJobId) ?? latestAwxJob ?? null;
    const qaTemplatePreview = order?.qa_template_preview ?? [];
    const orderLogs = logsQuery.data;
    const logTabMeta: Record<InspectionLogChannel, { label: string; accent: string; dot: string; count: number }> = {
        awx: { label: "AWX Job Logs", accent: "text-cyan-300", dot: "bg-cyan-300", count: orderLogs?.awx.length ?? 0 },
        stripe: { label: "Stripe Webhooks", accent: "text-emerald-300", dot: "bg-emerald-300", count: orderLogs?.stripe.length ?? 0 },
        api: { label: "API Events", accent: "text-violet-300", dot: "bg-violet-300", count: orderLogs?.api.length ?? 0 },
        system: { label: "System Signals", accent: "text-amber-300", dot: "bg-amber-300", count: orderLogs?.system.length ?? 0 },
    };
    const activeLogEntries = useMemo<InspectionLogEntry[]>(() => {
        if (!orderLogs) {
            return [];
        }
        return orderLogs[activeLogTab] ?? [];
    }, [orderLogs, activeLogTab]);
    const activityFeedEntries = useMemo<InspectionLogEntry[]>(() => {
        if (!orderLogs) {
            return [];
        }
        return [...orderLogs.awx, ...orderLogs.stripe, ...orderLogs.api, ...orderLogs.system]
            .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
            .slice(0, 24);
    }, [orderLogs]);
    const checklistWaitingForSupportQA = Boolean(
        order
        && !order.qa_items_initialized
        && !["SUPPORT_QA", "QA_FAILED", "READY_FOR_DELIVERY", "ACTIVE"].includes(order.state)
    );
    const deliverReason = deliverDisabledReason(order, anyMutationPending);
    const qaCompletionPercent = order ? qaPercent(order.qa_progress) : 0;
    const qaIsDense = qaDensity === "dense";

    const timelineRows = useMemo(() => {
        if (!order) {
            return [];
        }
        return [...order.state_history].sort((a, b) => (
            new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        ));
    }, [order]);
    if (!authReady) {
        return (
            <DashboardLayout role="L1_SUPPORT">
                <div className="mx-auto max-w-7xl rounded-2xl border border-[#263a67] bg-[#0e1a37] p-6 text-slate-300">
                    Initializing staff session...
                </div>
            </DashboardLayout>
        );
    }

    if (!hasToken) {
        return (
            <DashboardLayout role="L1_SUPPORT">
                <div className="mx-auto max-w-7xl rounded-2xl border border-[#263a67] bg-[#0e1a37] p-6 text-slate-300">
                    <p className="text-sm">You are not signed in. Use staff login to access QA workbench.</p>
                    <Link href="/auth/staff-login" className="mt-3 inline-flex rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white">
                        Go To Staff Login
                    </Link>
                </div>
            </DashboardLayout>
        );
    }

    if (!isStaff) {
        return (
            <DashboardLayout role="L1_SUPPORT">
                <div className="mx-auto max-w-7xl rounded-2xl border border-rose-500/40 bg-rose-950/30 p-6 text-rose-200">
                    This account cannot access support workbench.
                </div>
            </DashboardLayout>
        );
    }

    return (
        <DashboardLayout role="L1_SUPPORT">
            <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
                <header className="rounded-2xl border border-[#1f3158] bg-[#0b1733]/95 px-5 py-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-400">
                            <Link href="/admin/queue" className="hover:text-white">
                                Queue
                            </Link>
                            <ChevronRight size={14} />
                            <span className="text-slate-100">{order ? `Order ${formatOrderRef(order.id)}` : "Order"}</span>
                            {order && <StatusBadge status={order.state} variant={statusVariant(order.state)} />}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                onClick={() => {
                                    void detailQuery.refetch();
                                    void awxJobsQuery.refetch();
                                    void auditQuery.refetch();
                                    void logsQuery.refetch();
                                }}
                                className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#2b4574] bg-[#102349] px-3 text-sm font-semibold text-slate-200"
                            >
                                <RefreshCcw size={15} className={cn((detailQuery.isFetching || awxJobsQuery.isFetching) && "animate-spin")} />
                                Refresh
                            </button>
                            {isAdmin && order?.state === "FAILED" && (
                                <>
                                    {order.failure_recovery?.available_strategies?.includes("FAILED_STEP") && (
                                        <button
                                            type="button"
                                            disabled={anyMutationPending}
                                            onClick={() => {
                                                void submitRetry("FAILED_STEP");
                                            }}
                                            className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#3868ab] bg-[#123d79] px-3 text-sm font-semibold text-[#a6c6ff] disabled:opacity-50"
                                        >
                                            <Wrench size={15} />
                                            Retry Failed Step
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        disabled={anyMutationPending}
                                        onClick={() => {
                                            void submitRetry("FULL_RETRY");
                                        }}
                                        className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#2b4574] bg-[#132a53] px-3 text-sm font-semibold text-[#8fb9ff] disabled:opacity-50"
                                    >
                                        <TerminalSquare size={15} />
                                        Retry Full
                                    </button>
                                </>
                            )}
                            {isAdmin && order && !["CANCELLED", "DESTROYED", "DESTROY_FAILED"].includes(order.state) && (
                                <button
                                    type="button"
                                    disabled={anyMutationPending}
                                    onClick={() => {
                                        void submitCancel();
                                    }}
                                    className="inline-flex h-10 items-center gap-2 rounded-lg border border-rose-500/50 bg-rose-950/40 px-3 text-sm font-semibold text-rose-300 disabled:opacity-50"
                                >
                                    <XCircle size={15} />
                                    Cancel
                                </button>
                            )}
                            <button
                                type="button"
                                disabled={anyMutationPending || !order?.can_deliver}
                                title={deliverReason}
                                onClick={() => {
                                    void submitDeliver();
                                }}
                                className={cn(
                                    "inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold",
                                    order?.state === "ACTIVE" || order?.state === "EXTENDED"
                                        ? "border border-emerald-500/50 bg-emerald-950/40 text-emerald-300 cursor-not-allowed"
                                        : "bg-[#2563eb] text-white disabled:cursor-not-allowed disabled:bg-[#22375d] disabled:text-slate-400"
                                )}
                            >
                                <ShieldCheck size={15} />
                                {order?.state === "ACTIVE" || order?.state === "EXTENDED" ? "Order Delivered" : "Deliver to Customer"}
                            </button>
                        </div>
                    </div>
                    {actionFeedback && (
                        <p className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300">
                            {actionFeedback}
                        </p>
                    )}
                    {actionErrorMessage && (
                        <p className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-300">
                            {actionErrorMessage}
                        </p>
                    )}
                </header>

                {detailQuery.isLoading && (
                    <section className="rounded-2xl border border-[#1f3158] bg-[#0c1836] p-6 text-sm text-slate-300">
                        <Loader2 className="mr-2 inline animate-spin" size={16} />
                        Loading order workbench...
                    </section>
                )}

                {detailQuery.isError && (
                    <section className="rounded-2xl border border-rose-500/40 bg-rose-950/30 p-6 text-sm text-rose-200">
                        Failed to load order details. Please verify order ID and staff permissions.
                    </section>
                )}

                {!detailQuery.isLoading && !detailQuery.isError && order && (
                    <>
                        <div className="grid gap-6 xl:grid-cols-[0.98fr_1.42fr_0.78fr_0.78fr] xl:items-stretch">
                            <aside className="space-y-4 xl:h-[calc(100vh-220px)] xl:overflow-y-auto xl:pr-1">
                                <section className="rounded-2xl border border-[#1f3158] bg-[#0c1836] p-3.5">
                                    <h2 className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.11em] text-slate-400">
                                        <UserRound size={14} />
                                        Customer Details
                                    </h2>
                                    <div className="mt-2.5 divide-y divide-[#203256]">
                                        <div className="flex items-center justify-between gap-2 py-1.5">
                                            <span className="text-[11px] text-slate-400">Name</span>
                                            <span className="text-right text-[13px] font-semibold leading-tight text-slate-100">
                                                {formatName(order.customer)}
                                            </span>
                                        </div>
                                        <div className="flex items-center justify-between gap-2 py-1.5">
                                            <span className="text-[11px] text-slate-400">Email</span>
                                            <span className="text-right text-[13px] leading-tight text-slate-200">{order.customer.email}</span>
                                        </div>
                                        <div className="flex items-center justify-between gap-2 py-1.5">
                                            <span className="text-[11px] text-slate-400">Role</span>
                                            <span className="rounded-md border border-[#325a95] bg-[#123264] px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-[#88b2ff]">
                                                CUSTOMER
                                            </span>
                                        </div>
                                    </div>
                                </section>

                                <section className="rounded-2xl border border-[#1f3158] bg-[#0c1836] p-3.5">
                                    <h2 className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.11em] text-slate-400">
                                        <Clock3 size={14} />
                                        Lab Information
                                    </h2>
                                    <div className="mt-2.5 divide-y divide-[#203256]">
                                        <div className="flex items-center justify-between gap-2 py-1.5">
                                            <span className="text-[11px] text-slate-400">Product Name</span>
                                            <span className="text-right text-[13px] font-semibold leading-tight text-slate-100">
                                                {primaryItem?.product_name ?? "-"}
                                            </span>
                                        </div>
                                        <div className="flex items-center justify-between gap-2 py-1.5">
                                            <span className="text-[11px] text-slate-400">Start Time</span>
                                            <span className="text-right text-[13px] leading-tight text-slate-200">
                                                {formatDateTime(primaryItem?.start_time)}
                                            </span>
                                        </div>
                                        <div className="flex items-center justify-between gap-2 py-1.5">
                                            <span className="text-[11px] text-slate-400">End Time</span>
                                            <span className="text-right text-[13px] leading-tight text-slate-200">{formatDateTime(primaryItem?.end_time)}</span>
                                        </div>
                                        <div className="flex items-center justify-between gap-2 py-1.5">
                                            <span className="text-[11px] text-slate-400">Provisioning ID</span>
                                            <span className="rounded-md border border-[#325a95] bg-[#123264] px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-[#88b2ff]">
                                                {latestAwxJob ? `PRV-${latestAwxJob.awx_job_id}` : "N/A"}
                                            </span>
                                        </div>
                                    </div>
                                    <div className="mt-2.5">
                                        <a
                                            href="#order-logs"
                                            className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-[#2b4574] bg-[#122448] px-2.5 py-1.5 text-[11px] font-semibold text-slate-200"
                                        >
                                            <ExternalLink size={13} />
                                            Open AWX Job Log
                                        </a>
                                    </div>
                                </section>

                                <section className="rounded-2xl border border-[#1f3158] bg-[#0c1836] p-3.5">
                                    <h2 className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.11em] text-slate-400">
                                        <ShieldCheck size={14} />
                                        Access Details
                                    </h2>
                                    <div className="mt-2.5 space-y-2">
                                        {accessSections.map((section) => (
                                            <article key={section.key} className={cn("rounded-lg border px-2.5 py-2", section.accent)}>
                                                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-300">
                                                    {section.title}
                                                </p>
                                                <div className="mt-1.5 space-y-1.5">
                                                    {section.fields.map((field) => (
                                                        <div key={field.key} className="rounded-md border border-[#2a406d] bg-[#0f1d3a] px-2 py-1.5">
                                                            <p className="text-[9px] font-semibold uppercase tracking-[0.11em] text-slate-400">
                                                                {field.label}
                                                            </p>
                                                            {field.href ? (
                                                                <a
                                                                    href={field.href}
                                                                    target="_blank"
                                                                    rel="noreferrer"
                                                                    className="mt-0.5 inline-flex items-center gap-1.5 text-[11px] font-semibold leading-tight text-[#8fb9ff] hover:underline"
                                                                >
                                                                    <span className="line-clamp-1">{field.value}</span>
                                                                    <ExternalLink size={11} />
                                                                </a>
                                                            ) : (
                                                                <p className="mt-0.5 line-clamp-2 text-[11px] font-semibold leading-tight text-slate-100">
                                                                    {field.value}
                                                                </p>
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            </article>
                                        ))}
                                    </div>
                                </section>

                                <section className="rounded-2xl border border-[#1f3158] bg-[#0c1836] p-3.5">
                                    <h2 className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.11em] text-slate-400">
                                        <TerminalSquare size={14} />
                                        Access Guide
                                    </h2>
                                    <div className="mt-2.5 space-y-2">
                                        {productDetailQuery.isLoading && (
                                            <p className="rounded-lg border border-[#274a82] bg-[#102349] px-2.5 py-2 text-[12px] text-slate-300">
                                                Loading guide links...
                                            </p>
                                        )}
                                        {!productDetailQuery.isLoading && guideLinks.length === 0 && (
                                            <p className="rounded-lg border border-dashed border-[#2f548b] bg-[#102349] px-2.5 py-2 text-[12px] text-slate-300">
                                                No guide links found in product metadata.
                                            </p>
                                        )}
                                        {guideLinks.map((guide) => (
                                            <a
                                                key={`${guide.label}-${guide.url}`}
                                                href={guide.url}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="flex items-start justify-between gap-2 rounded-lg border border-[#274a82] bg-[#102349] px-2.5 py-2 transition hover:border-[#3a67aa]"
                                            >
                                                <div>
                                                    <p className="text-[12px] font-semibold text-slate-100">{guide.label}</p>
                                                    <p className="mt-0.5 text-[11px] text-slate-400">{guide.helper}</p>
                                                </div>
                                                <ExternalLink size={12} className="mt-0.5 text-slate-400" />
                                            </a>
                                        ))}
                                    </div>
                                    <div className="mt-2.5 grid grid-cols-3 gap-2">
                                        <button
                                            type="button"
                                            onClick={() => regenerateGuideMutation.mutate("markdown")}
                                            disabled={regenerateGuideMutation.isPending}
                                            className="inline-flex items-center justify-center rounded-lg border border-[#2f548b] bg-[#102349] px-2 py-1.5 text-[11px] font-semibold text-slate-200 hover:border-[#3f68ab] disabled:opacity-50"
                                        >
                                            MD
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => regenerateGuideMutation.mutate("docx")}
                                            disabled={regenerateGuideMutation.isPending}
                                            className="inline-flex items-center justify-center rounded-lg border border-[#2f548b] bg-[#102349] px-2 py-1.5 text-[11px] font-semibold text-slate-200 hover:border-[#3f68ab] disabled:opacity-50"
                                        >
                                            DOCX
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => regenerateGuideMutation.mutate("pdf")}
                                            disabled={regenerateGuideMutation.isPending}
                                            className="inline-flex items-center justify-center rounded-lg border border-[#2f548b] bg-[#102349] px-2 py-1.5 text-[11px] font-semibold text-slate-200 hover:border-[#3f68ab] disabled:opacity-50"
                                        >
                                            PDF
                                        </button>
                                    </div>
                                    {guideGeneratedAt && (
                                        <p className="mt-2 text-[11px] text-emerald-300">
                                            Guide generated at {formatDateTime(guideGeneratedAt)}.
                                        </p>
                                    )}
                                    {guideDownloadError && (
                                        <p className="mt-2 text-[11px] text-rose-300">{guideDownloadError}</p>
                                    )}
                                </section>

                                <section className="rounded-2xl border border-[#284673] bg-[#0d1c3e] p-5">
                                    <h2 className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-slate-300">
                                        <TerminalSquare size={14} />
                                        Failure Recovery
                                    </h2>
                                    {!order.failure_recovery?.can_retry ? (
                                        <div className="mt-3 space-y-2">
                                            <p className="text-sm text-slate-400">
                                                {order.state === "DESTROY_FAILED"
                                                    ? "Automatic destroy retries are exhausted for this order."
                                                    : "No failed provisioning context available for retry actions."}
                                            </p>
                                            {order.state === "DESTROY_FAILED" && (
                                                <>
                                                    <p className="text-xs text-amber-300">
                                                        Attempts: {order.failure_recovery.destroy_attempts}/{order.failure_recovery.destroy_max_attempts}
                                                        {" "}• Interval: {order.failure_recovery.destroy_retry_interval_minutes}m
                                                        {order.failure_recovery.next_destroy_retry_at
                                                            ? ` • Next retry window: ${formatDateTime(order.failure_recovery.next_destroy_retry_at)}`
                                                            : ""}
                                                    </p>
                                                    {order.failure_recovery.last_error_message && (
                                                        <p className="text-xs text-rose-200">
                                                            Last error: {order.failure_recovery.last_error_message}
                                                        </p>
                                                    )}
                                                    <p className="text-xs text-cyan-200">{order.failure_recovery.recommended_action}</p>
                                                </>
                                            )}
                                        </div>
                                    ) : (
                                        <>
                                            <div className="mt-4 space-y-3">
                                                <div className="rounded-lg border border-[#355a91] bg-[#102349] px-3 py-2">
                                                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                                                        Failed Step
                                                    </p>
                                                    <p className="mt-1 text-sm font-semibold text-[#9dc5ff]">
                                                        {order.failure_recovery.last_failure_step?.replace(/_/g, " ") || "Unknown"}
                                                    </p>
                                                </div>
                                                {order.failure_recovery.last_error_message && (
                                                    <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2">
                                                        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-rose-200">
                                                            Last Error
                                                        </p>
                                                        <p className="mt-1 text-sm text-rose-100">
                                                            {order.failure_recovery.last_error_message}
                                                        </p>
                                                    </div>
                                                )}
                                                <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-2">
                                                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-cyan-200">
                                                        Recommended Action
                                                    </p>
                                                    <p className="mt-1 text-sm text-cyan-100">
                                                        {order.failure_recovery.recommended_action}
                                                    </p>
                                                </div>
                                                <p className="text-xs text-slate-400">{order.failure_recovery.scope_notice}</p>
                                            </div>
                                            {isAdmin && order.state === "FAILED" && (
                                                <div className="mt-4 grid gap-2">
                                                    {order.failure_recovery.available_strategies?.includes("FAILED_STEP") && (
                                                        <button
                                                            type="button"
                                                            disabled={anyMutationPending}
                                                            onClick={() => {
                                                                void submitRetry("FAILED_STEP");
                                                            }}
                                                            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-[#3868ab] bg-[#123d79] px-3 text-sm font-semibold text-[#a6c6ff] disabled:opacity-50"
                                                        >
                                                            <Wrench size={15} />
                                                            Retry Failed Step
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        disabled={anyMutationPending}
                                                        onClick={() => {
                                                            void submitRetry("FULL_RETRY");
                                                        }}
                                                        className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-[#2b4574] bg-[#132a53] px-3 text-sm font-semibold text-[#8fb9ff] disabled:opacity-50"
                                                    >
                                                        <TerminalSquare size={15} />
                                                        Retry Full Workflow
                                                    </button>
                                                </div>
                                            )}
                                        </>
                                    )}
                                </section>
                            </aside>

                            <section className="flex flex-col rounded-2xl border border-[#1f3158] bg-[#0c1836] p-0 xl:h-[calc(100vh-220px)]">
                                <div className="flex items-center justify-between border-b border-[#1f3158] px-5 py-4">
                                    <div>
                                        <h2 className="text-base font-semibold tracking-tight text-white">QA Checklist Items</h2>
                                        <p className="mt-1 text-xs text-slate-400">
                                            Passed required: {order.qa_progress.passed_required}/{order.qa_progress.total_required}
                                        </p>
                                        <div className="mt-2 h-1.5 w-44 overflow-hidden rounded-full bg-[#13284f]">
                                            <div
                                                className="h-full rounded-full bg-[#2f8bff]"
                                                style={{ width: `${qaCompletionPercent}%` }}
                                            />
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-3">
                                        <div className="inline-flex rounded-lg border border-[#2b4574] bg-[#102349] p-1">
                                            <button
                                                type="button"
                                                onClick={() => setQaDensity("comfortable")}
                                                className={cn(
                                                    "rounded-md px-2.5 py-1 text-[11px] font-semibold",
                                                    qaDensity === "comfortable"
                                                        ? "bg-[#1c4b90] text-white"
                                                        : "text-slate-300 hover:text-white"
                                                )}
                                            >
                                                Comfortable
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setQaDensity("dense")}
                                                className={cn(
                                                    "rounded-md px-2.5 py-1 text-[11px] font-semibold",
                                                    qaDensity === "dense"
                                                        ? "bg-[#1c4b90] text-white"
                                                        : "text-slate-300 hover:text-white"
                                                )}
                                            >
                                                Dense
                                            </button>
                                        </div>
                                        <p className="text-xs italic text-slate-400">Auto-saving notes locally...</p>
                                    </div>
                                </div>

                                <div className="space-y-0 overflow-y-auto">
                                    {order.qa_items.length === 0 && (
                                        <div className="px-5 py-6">
                                            {qaTemplatePreview.length > 0 ? (
                                                <>
                                                    <p className="text-sm text-slate-300">
                                                        {checklistWaitingForSupportQA
                                                            ? "Checklist is configured for this product. Items become actionable once the order reaches SUPPORT_QA."
                                                            : "Checklist templates exist, but this order has not materialized checklist items yet. Refresh after state transition or review provisioning flow."}
                                                    </p>
                                                    <div className="mt-4 space-y-2">
                                                        {qaTemplatePreview.map((template) => (
                                                            <article
                                                                key={`${template.product_id}-${template.checklist_key}`}
                                                                className="rounded-lg border border-[#24406f] bg-[#102349] px-3 py-3"
                                                            >
                                                                <div className="flex flex-wrap items-start justify-between gap-2">
                                                                    <div>
                                                                        <p className="text-sm font-semibold text-slate-100">{template.label}</p>
                                                                        <p className="mt-1 text-xs text-slate-400">
                                                                            {template.description || "No additional checklist guidance."}
                                                                        </p>
                                                                    </div>
                                                                    {template.is_required && (
                                                                        <span className="rounded-md border border-[#3b5e98] bg-[#173364] px-2 py-0.5 text-[11px] font-semibold text-[#8cb6ff]">
                                                                            REQUIRED
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </article>
                                                        ))}
                                                    </div>
                                                </>
                                            ) : (
                                                <p className="text-sm text-slate-400">No checklist items found for this order.</p>
                                            )}
                                            <Link
                                                href={primaryItem?.product_id ? `/admin/qa-templates?product_id=${primaryItem.product_id}` : "/admin/qa-templates"}
                                                className="mt-3 inline-flex items-center gap-2 rounded-md border border-[#2b4574] bg-[#102349] px-3 py-2 text-sm font-semibold text-[#8bb4ff]"
                                            >
                                                Configure QA Templates
                                            </Link>
                                        </div>
                                    )}
                                    {order.qa_items.map((item) => {
                                        const canPass = order.state === "SUPPORT_QA" && (item.status === "PENDING" || item.status === "RESOLVED");
                                        const canFail = order.state === "SUPPORT_QA" && (item.status === "PENDING" || item.status === "PASSED");
                                        const canResolve = order.state === "QA_FAILED" && item.status === "FAILED";

                                        return (
                                            <article
                                                key={item.checklist_key}
                                                className={cn(
                                                    "border-b border-[#1f3158] px-4 transition-colors last:border-b-0",
                                                    qaIsDense ? "py-2.5" : "py-3.5",
                                                    item.status === "PASSED" && "bg-emerald-500/8",
                                                    item.status === "FAILED" && "bg-rose-500/12",
                                                    item.status === "RESOLVED" && "bg-amber-500/5"
                                                )}
                                            >
                                                <div className="flex flex-wrap items-start justify-between gap-3">
                                                    <div>
                                                        <div className="flex items-center gap-2">
                                                            <p className={cn("font-semibold tracking-tight text-white", qaIsDense ? "text-base" : "text-lg")}>
                                                                {item.label}
                                                            </p>
                                                            <StatusBadge status={item.status} variant={checklistStatusVariant(item.status)} />
                                                        </div>
                                                        <p className={cn("mt-0.5 text-slate-300", qaIsDense ? "text-[11px]" : "text-xs")}>
                                                            {item.description || "No additional checklist guidance."}
                                                        </p>
                                                    </div>

                                                    <div className="flex items-center gap-1 pt-0.5">
                                                        <button
                                                            type="button"
                                                            disabled={!canPass || anyMutationPending}
                                                            onClick={() => {
                                                                void submitComplete(item.checklist_key);
                                                            }}
                                                            className={cn(
                                                                "inline-flex items-center justify-center rounded-md border border-emerald-500/70 bg-emerald-600 text-white shadow-[0_0_0_1px_rgba(16,185,129,0.2)] disabled:border-[#2b3f63] disabled:bg-[#25385b] disabled:text-slate-500 disabled:shadow-none",
                                                                qaIsDense ? "h-7 w-7" : "h-8 w-8"
                                                            )}
                                                            aria-label={`Pass ${item.label}`}
                                                            title={canPass ? "Mark as passed" : "Available only in SUPPORT_QA for pending/resolved items"}
                                                        >
                                                            <Check size={qaIsDense ? 12 : 14} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            disabled={!canFail || anyMutationPending}
                                                            onClick={() => {
                                                                void submitFail(item.checklist_key);
                                                            }}
                                                            className={cn(
                                                                "inline-flex items-center justify-center rounded-md border border-rose-500/70 bg-rose-600 text-white shadow-[0_0_0_1px_rgba(244,63,94,0.22)] disabled:border-[#2b3f63] disabled:bg-[#25385b] disabled:text-slate-500 disabled:shadow-none",
                                                                qaIsDense ? "h-7 w-7" : "h-8 w-8"
                                                            )}
                                                            aria-label={`Fail ${item.label}`}
                                                            title={canFail ? "Mark as failed" : "Available only in SUPPORT_QA for pending/passed items"}
                                                        >
                                                            <X size={qaIsDense ? 12 : 14} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            disabled={!canResolve || anyMutationPending}
                                                            onClick={() => {
                                                                void submitResolve(item.checklist_key);
                                                            }}
                                                            className={cn(
                                                                "inline-flex items-center justify-center rounded-md border border-[#395b94] bg-[#1f3d72] text-slate-100 disabled:border-[#2b3f63] disabled:bg-[#25385b] disabled:text-slate-500",
                                                                qaIsDense ? "h-7 w-7" : "h-8 w-8"
                                                            )}
                                                            aria-label={`Resolve ${item.label}`}
                                                            title={canResolve ? "Resolve and return to SUPPORT_QA" : "Available only in QA_FAILED for failed items"}
                                                        >
                                                            <Wrench size={qaIsDense ? 12 : 14} />
                                                        </button>
                                                    </div>
                                                </div>

                                                <div className={cn("grid gap-2 md:grid-cols-[1.5fr_0.9fr]", qaIsDense ? "mt-1.5" : "mt-2.5")}>
                                                    <div>
                                                        <label className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                                                            Notes
                                                        </label>
                                                        <input
                                                            type="text"
                                                            value={draftFor(item.checklist_key)}
                                                            onChange={(event) => setDraft(item.checklist_key, event.target.value)}
                                                            placeholder={item.status === "FAILED" ? "Describe the failure..." : "Add optional notes"}
                                                            className={cn(
                                                                "w-full rounded-md border bg-[#0f2348] px-3 text-slate-100 placeholder:text-slate-500 focus:outline-none",
                                                                qaIsDense ? "h-8 text-xs" : "h-9 text-sm",
                                                                item.status === "FAILED" ? "border-rose-500/50" : "border-[#2b4574]"
                                                            )}
                                                        />
                                                    </div>
                                                    <div className="rounded-md border border-[#2b4574] bg-[#0f2348] px-3 py-2">
                                                        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Checked By</p>
                                                        <p className={cn("mt-1 font-semibold text-slate-200", qaIsDense ? "text-xs" : "text-sm")}>
                                                            {item.checked_by_name || shortId(item.checked_by)}
                                                        </p>
                                                        <p className="mt-0.5 text-[11px] text-slate-400">{formatDateTime(item.checked_at)}</p>
                                                    </div>
                                                </div>

                                                {item.failure_reason && (
                                                    <p className="mt-2 inline-flex items-center gap-2 text-xs font-semibold text-rose-300">
                                                        <AlertTriangle size={13} />
                                                        {item.failure_reason}
                                                    </p>
                                                )}
                                            </article>
                                        );
                                    })}
                                </div>
                            </section>

                            <aside className="rounded-2xl border border-[#2a4f89] bg-[#0e2047] p-0 xl:col-span-2 xl:h-[calc(100vh-220px)]">
                                <header className="flex items-center justify-between border-b border-[#294e87] px-4 py-3">
                                    <div className="inline-flex items-center rounded-lg border border-[#3f66a8] bg-[#163464] p-1">
                                        <button
                                            type="button"
                                            onClick={() => setRailTab("timeline")}
                                            className={cn(
                                                "rounded-md px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.11em]",
                                                railTab === "timeline"
                                                    ? "bg-gradient-to-r from-[#2f74ff] to-[#2a9bff] text-white shadow-[0_0_16px_rgba(59,130,246,0.45)]"
                                                    : "text-slate-200 hover:text-white"
                                            )}
                                        >
                                            Timeline
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setRailTab("activity")}
                                            className={cn(
                                                "rounded-md px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.11em]",
                                                railTab === "activity"
                                                    ? "bg-gradient-to-r from-[#2f74ff] to-[#2a9bff] text-white shadow-[0_0_16px_rgba(59,130,246,0.45)]"
                                                    : "text-slate-200 hover:text-white"
                                            )}
                                        >
                                            Activity & Audit
                                        </button>
                                    </div>
                                    <div className="flex items-center gap-2 text-[11px] text-slate-400">
                                        <span className={cn("h-2.5 w-2.5 rounded-full", railTab === "activity" ? "bg-emerald-400" : "bg-sky-300")} />
                                        {railTab === "timeline" && <span>Lifecycle transitions</span>}
                                        {railTab === "activity" && <span>Real-time system events</span>}
                                    </div>
                                </header>

                                <div className="h-[calc(100%-58px)] overflow-y-auto px-3 py-3">
                                    {railTab === "timeline" && (
                                        <>
                                            {timelineRows.length === 0 && (
                                                <p className="rounded-lg border border-[#26426d] bg-[#0f2144] px-3 py-3 text-sm text-slate-400">
                                                    No lifecycle events found.
                                                </p>
                                            )}
                                            {timelineRows.map((event, idx) => (
                                                <div key={`${event.created_at}-${event.to_state}`} className="relative pl-9">
                                                    {idx < timelineRows.length - 1 && (
                                                        <span className="absolute left-[11px] top-7 h-[calc(100%-0.5rem)] w-px bg-[#2b5fa8]" />
                                                    )}
                                                    <span className="absolute left-0 top-1 inline-flex h-6 w-6 items-center justify-center rounded-full border border-[#4a7cd2] bg-[#153462]">
                                                        {timelineDot(event.to_state)}
                                                    </span>
                                                    <div className="mb-3 rounded-xl border border-[#2d5ca1] bg-[#15315e] p-3">
                                                        <div className="flex items-start justify-between gap-2">
                                                            <p className="text-sm font-semibold text-white">
                                                                {event.to_state.replace(/_/g, " ")}
                                                            </p>
                                                            <p className="text-[11px] text-slate-300">{formatDateTime(event.created_at)}</p>
                                                        </div>
                                                        <p className="mt-1 text-xs leading-5 text-slate-200">
                                                            {event.notes || `Transition via ${event.triggered_by}.`}
                                                        </p>
                                                    </div>
                                                </div>
                                            ))}
                                        </>
                                    )}

                                    {railTab === "activity" && (
                                        <>
                                            {activityFeedEntries.length === 0 && (
                                                <p className="rounded-lg border border-[#26426d] bg-[#0f2144] px-3 py-3 text-sm text-slate-400">
                                                    No activity yet for this order.
                                                </p>
                                            )}
                                            {activityFeedEntries.map((entry) => (
                                                <article key={`activity-${entry.id}`} className="relative border-l border-[#2e63ad] pb-4 pl-5 pt-1">
                                                    <span
                                                        className={cn(
                                                            "absolute -left-[5px] top-2 h-2.5 w-2.5 rounded-full",
                                                            entry.level === "error" && "bg-rose-400",
                                                            entry.level === "warning" && "bg-amber-300",
                                                            entry.level === "success" && "bg-emerald-400",
                                                            entry.level === "info" && "bg-sky-300",
                                                            entry.level === "debug" && "bg-violet-300"
                                                        )}
                                                    />
                                                    <div className="rounded-lg border border-[#2b5ca3] bg-[#14315d] px-3 py-3">
                                                        <div className="flex items-center justify-between gap-2">
                                                            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-300">
                                                                {activityTitle(entry)}
                                                            </p>
                                                            <span className="text-[11px] text-slate-300">{formatDateTime(entry.timestamp)}</span>
                                                        </div>
                                                        <p className="mt-1 text-sm font-semibold text-slate-100">{entry.title}</p>
                                                        <p className="mt-1 text-sm text-slate-200">{entry.message}</p>
                                                    </div>
                                                </article>
                                            ))}
                                        </>
                                    )}
                                </div>
                            </aside>
                        </div>

                        <section id="order-logs" className="rounded-2xl border border-[#1f3158] bg-[#0c1836] p-0">
                            <div className="border-b border-[#1f3158] px-5 py-4">
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div>
                                        <h2 className="text-lg font-semibold tracking-tight text-white">Order Inspection Logs</h2>
                                        <p className="mt-1 text-xs text-slate-400">
                                            AWX job output, Stripe webhooks, API audit trail, and backend/system correlation.
                                        </p>
                                    </div>
                                    <p className="text-xs text-slate-400">Last updated: {formatDateTime(order.updated_at)}</p>
                                </div>

                                <div className="mt-4 flex flex-wrap gap-2">
                                    {(["awx", "stripe", "api", "system"] as InspectionLogChannel[]).map((channel) => {
                                        const tab = logTabMeta[channel];
                                        const active = activeLogTab === channel;
                                        return (
                                            <button
                                                key={channel}
                                                type="button"
                                                onClick={() => setActiveLogTab(channel)}
                                                className={cn(
                                                    "inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold transition",
                                                    active
                                                        ? "border-[#3b6fc0] bg-[#12305f] text-white"
                                                        : "border-[#294670] bg-[#102349] text-slate-300 hover:text-white"
                                                )}
                                            >
                                                <span className={cn("inline-flex h-2 w-2 rounded-full", tab.dot)} />
                                                {tab.label}
                                                <span className="rounded-md border border-[#33517f] bg-[#0d1f42] px-1.5 py-0.5 text-[11px] text-slate-200">
                                                    {tab.count}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            <div className="grid gap-4 p-5 xl:grid-cols-[1.55fr_0.7fr]">
                                <div className="rounded-xl border border-[#24406f] bg-[#050f23] p-4">
                                    {logsQuery.isLoading && (
                                        <p className="text-sm text-slate-400">
                                            <Loader2 size={14} className="mr-2 inline animate-spin" />
                                            Loading inspection logs...
                                        </p>
                                    )}
                                    {logsQuery.isError && (
                                        <p className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-sm text-rose-200">
                                            Failed to load order log channels.
                                        </p>
                                    )}
                                    {!logsQuery.isLoading && !logsQuery.isError && activeLogEntries.length === 0 && (
                                        <p className="text-sm text-slate-400">No log entries available for this channel.</p>
                                    )}
                                    {!logsQuery.isLoading && !logsQuery.isError && activeLogEntries.length > 0 && (
                                        <div className="max-h-[540px] space-y-3 overflow-y-auto pr-1">
                                            {activeLogTab === "awx" && (
                                                <article className="rounded-lg border border-[#2a4b83] bg-[#09162f] p-3">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <span className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-400">
                                                            Raw Job Output
                                                        </span>
                                                        <select
                                                            value={selectedAwxJobId}
                                                            onChange={(event) => setSelectedAwxJobId(event.target.value)}
                                                            className="h-8 rounded-md border border-[#2c4f89] bg-[#0b1f41] px-2 text-xs font-semibold text-slate-100 focus:outline-none"
                                                        >
                                                            {awxJobs.map((job) => (
                                                                <option key={job.id} value={job.id}>
                                                                    #{job.awx_job_id} • {job.status.toUpperCase()}
                                                                </option>
                                                            ))}
                                                        </select>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                void awxRawLogQuery.refetch();
                                                            }}
                                                            className="inline-flex h-8 items-center gap-1 rounded-md border border-[#2c4f89] bg-[#113162] px-2 text-xs font-semibold text-[#9ec2ff]"
                                                        >
                                                            <RefreshCcw size={12} className={cn(awxRawLogQuery.isFetching && "animate-spin")} />
                                                            Refresh Raw Log
                                                        </button>
                                                    </div>
                                                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                                                        <span>Job: {selectedAwxJob ? `#${selectedAwxJob.awx_job_id}` : "-"}</span>
                                                        <span>Source: {awxRawLogQuery.data?.source ?? "-"}</span>
                                                        <span>Lines: {awxRawLogQuery.data?.line_count ?? 0}</span>
                                                        {awxRawLogQuery.data?.truncated && <span className="text-amber-300">Showing tail window</span>}
                                                    </div>
                                                    <pre className="mt-3 max-h-[360px] overflow-auto rounded-md border border-[#22385f] bg-[#030a18] p-3 font-mono text-[12px] leading-5 text-[#b5cbff]">
                                                        {awxRawLogQuery.isLoading
                                                            ? "Loading raw job output..."
                                                            : awxRawLogQuery.isError
                                                                ? "Failed to load raw job output."
                                                                : awxRawLogQuery.data?.content || "No raw output available for this job."}
                                                    </pre>
                                                </article>
                                            )}
                                            {activeLogEntries.map((entry) => (
                                                <article
                                                    key={entry.id}
                                                    className={cn(
                                                        "rounded-lg border px-3 py-3",
                                                        entry.level === "error" && "border-rose-500/40 bg-rose-500/10",
                                                        entry.level === "warning" && "border-amber-500/40 bg-amber-500/10",
                                                        entry.level === "success" && "border-emerald-500/40 bg-emerald-500/10",
                                                        entry.level === "info" && "border-cyan-500/30 bg-cyan-500/5",
                                                        entry.level === "debug" && "border-violet-500/40 bg-violet-500/10"
                                                    )}
                                                >
                                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                                        <p className={cn("font-semibold", logLevelClass(entry.level))}>{entry.title}</p>
                                                        <span className="text-xs text-slate-400">{formatDateTime(entry.timestamp)}</span>
                                                    </div>
                                                    <p className="mt-1 text-sm text-slate-200">{entry.message}</p>
                                                    <div className="mt-2 flex flex-wrap items-center gap-2">
                                                        <StatusBadge status={entry.level} variant={logBadgeVariant(entry.level)} />
                                                        <span className="rounded-md border border-[#2a4574] bg-[#0c1e3f] px-2 py-0.5 text-[11px] font-medium text-slate-300">
                                                            {entry.source}
                                                        </span>
                                                    </div>
                                                    {renderContext(entry.context) && (
                                                        <pre className="mt-2 overflow-x-auto rounded-md border border-[#22385f] bg-[#040c1d] p-3 text-[12px] text-[#97baf7]">
                                                            {renderContext(entry.context)}
                                                        </pre>
                                                    )}
                                                </article>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                <aside className="space-y-4">
                                    <section className="rounded-xl border border-[#24406f] bg-[#102349] p-4">
                                        <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Stream Summary</h3>
                                        <div className="mt-3 space-y-2">
                                            {(["awx", "stripe", "api", "system"] as InspectionLogChannel[]).map((channel) => (
                                                <div key={channel} className="flex items-center justify-between rounded-md border border-[#28466f] bg-[#0d1f42] px-3 py-2">
                                                    <span className={cn("text-sm font-semibold", logTabMeta[channel].accent)}>{logTabMeta[channel].label}</span>
                                                    <span className="text-sm text-slate-200">{logTabMeta[channel].count}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </section>

                                    <section className="rounded-xl border border-[#24406f] bg-[#102349] p-4">
                                        <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">Backend Notes</h3>
                                        <p className="mt-2 text-xs text-slate-300">
                                            API audit entries: {auditQuery.data?.count ?? 0}
                                        </p>
                                        <p className="mt-1 text-xs text-slate-300">
                                            AWX jobs tracked: {awxJobs.length}
                                        </p>
                                        <div className="mt-3 space-y-1">
                                            {(orderLogs?.unavailable_sources ?? []).map((source) => (
                                                <p key={source} className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-200">
                                                    Unavailable: {source}
                                                </p>
                                            ))}
                                        </div>
                                    </section>
                                </aside>
                            </div>
                        </section>
                    </>
                )}
            </div>
        </DashboardLayout>
    );
}
