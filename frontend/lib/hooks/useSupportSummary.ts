"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import api from "@/lib/api";
import { isStaffRole, UserRole } from "@/lib/types";

interface CustomerSupportSummary {
    open_count: number;
    closed_count: number;
    pending_customer_count: number;
    unread_from_staff_count: number;
}

interface StaffSupportSummary {
    open_count: number;
    in_progress_count: number;
    pending_customer_count: number;
    unassigned_count: number;
    assigned_to_me_count: number;
    unread_from_customer_count: number;
}

interface QueueCountsResponse {
    by_state: Record<string, number>;
    support_qa_new: number;
    ready_for_delivery: number;
    total_active: number;
}

export interface SupportBadgeSummary {
    headerCount: number;
    customerSupportBadge: number;
    staffInboxBadge: number;
    newOrdersCount: number;
}

function parseSessionRole(): UserRole | null {
    if (typeof window === "undefined") {
        return null;
    }
    const raw = localStorage.getItem("user");
    if (!raw) {
        return null;
    }
    try {
        const parsed = JSON.parse(raw) as { role?: UserRole };
        return parsed.role ?? null;
    } catch {
        return null;
    }
}

export function useSupportSummary(): {
    summary: SupportBadgeSummary;
    isLoading: boolean;
} {
    const [ready, setReady] = useState(false);
    const [hasToken, setHasToken] = useState(false);
    const [role, setRole] = useState<UserRole | null>(null);

    useEffect(() => {
        if (typeof window === "undefined") {
            return;
        }
        setHasToken(Boolean(localStorage.getItem("access_token")));
        setRole(parseSessionRole());
        setReady(true);
    }, []);

    const isStaff = Boolean(role && isStaffRole(role));

    const customerQuery = useQuery({
        queryKey: ["support", "summary", "customer"],
        queryFn: async () => {
            const response = await api.get<CustomerSupportSummary>("/api/v1/support/summary");
            return response.data;
        },
        enabled: ready && hasToken && role === "CUSTOMER",
        staleTime: 15_000,
        refetchInterval: 30_000,
        refetchIntervalInBackground: false,
    });

    const staffQuery = useQuery({
        queryKey: ["support", "summary", "staff"],
        queryFn: async () => {
            const response = await api.get<StaffSupportSummary>("/api/v1/admin/support/summary");
            return response.data;
        },
        enabled: ready && hasToken && isStaff,
        staleTime: 15_000,
        refetchInterval: 30_000,
        refetchIntervalInBackground: false,
    });

    const queueCountsQuery = useQuery({
        queryKey: ["admin", "queue", "counts"],
        queryFn: async () => {
            const response = await api.get<QueueCountsResponse>("/api/v1/admin/orders/queue/counts");
            return response.data;
        },
        enabled: ready && hasToken && isStaff,
        staleTime: 30_000,
        refetchInterval: 30_000,
        refetchIntervalInBackground: false,
    });

    if (role === "CUSTOMER") {
        const data = customerQuery.data;
        const unread = data?.unread_from_staff_count ?? 0;
        return {
            summary: {
                headerCount: unread,
                customerSupportBadge: unread,
                staffInboxBadge: 0,
                newOrdersCount: 0,
            },
            isLoading: customerQuery.isLoading,
        };
    }

    if (isStaff) {
        const data = staffQuery.data;
        const unread = data?.unread_from_customer_count ?? 0;
        const unassigned = data?.unassigned_count ?? 0;
        const newOrders = queueCountsQuery.data?.support_qa_new ?? 0;
        return {
            summary: {
                headerCount: unread + unassigned + newOrders,
                customerSupportBadge: 0,
                staffInboxBadge: unread,
                newOrdersCount: newOrders,
            },
            isLoading: staffQuery.isLoading || queueCountsQuery.isLoading,
        };
    }

    return {
        summary: {
            headerCount: 0,
            customerSupportBadge: 0,
            staffInboxBadge: 0,
            newOrdersCount: 0,
        },
        isLoading: false,
    };
}
