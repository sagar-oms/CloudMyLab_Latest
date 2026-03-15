"use client";

import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import api from "@/lib/api";

interface QueueCountsResponse {
    by_state: Record<string, number>;
    support_qa_new: number;
    ready_for_delivery: number;
    total_active: number;
}

interface StaffSupportSummary {
    open_count: number;
    unread_from_customer_count: number;
    unassigned_count: number;
}

const POLL_INTERVAL = 30_000;

/**
 * Polls queue counts and support summary every 30s.
 * On first load it records a baseline; subsequent polls that show
 * an increase fire a toast notification.
 */
export function useAdminNotifications() {
    const prevOrdersRef = useRef<number | null>(null);
    const prevTicketsRef = useRef<number | null>(null);
    const prevUnreadRef = useRef<number | null>(null);
    const initializedRef = useRef(false);

    const { data: queueCounts } = useQuery<QueueCountsResponse>({
        queryKey: ["admin", "notifications", "queue"],
        queryFn: async () => {
            const res = await api.get<QueueCountsResponse>("/api/v1/admin/orders/queue/counts");
            return res.data;
        },
        refetchInterval: POLL_INTERVAL,
        refetchIntervalInBackground: true,
        staleTime: POLL_INTERVAL,
    });

    const { data: staffSummary } = useQuery<StaffSupportSummary>({
        queryKey: ["admin", "notifications", "support"],
        queryFn: async () => {
            const res = await api.get<StaffSupportSummary>("/api/v1/admin/support/summary");
            return res.data;
        },
        refetchInterval: POLL_INTERVAL,
        refetchIntervalInBackground: true,
        staleTime: POLL_INTERVAL,
    });

    useEffect(() => {
        if (!queueCounts || !staffSummary) return;

        const newOrders = queueCounts.support_qa_new ?? 0;
        const openTickets = staffSummary.open_count ?? 0;
        const unreadMessages = staffSummary.unread_from_customer_count ?? 0;

        if (!initializedRef.current) {
            // First data received — set baseline, don't notify
            prevOrdersRef.current = newOrders;
            prevTicketsRef.current = openTickets;
            prevUnreadRef.current = unreadMessages;
            initializedRef.current = true;
            return;
        }

        // New order arrived in queue
        if (prevOrdersRef.current !== null && newOrders > prevOrdersRef.current) {
            const diff = newOrders - prevOrdersRef.current;
            toast.warning(
                diff === 1
                    ? "New order arrived in Support QA queue"
                    : `${diff} new orders arrived in Support QA queue`,
                {
                    description: "Review and assign in the Queue page",
                    action: { label: "Go to Queue", onClick: () => { window.location.href = "/admin/queue"; } },
                    duration: 8000,
                }
            );
        }
        prevOrdersRef.current = newOrders;

        // New support ticket opened
        if (prevTicketsRef.current !== null && openTickets > prevTicketsRef.current) {
            const diff = openTickets - prevTicketsRef.current;
            toast.info(
                diff === 1
                    ? "New support ticket opened"
                    : `${diff} new support tickets opened`,
                {
                    description: "Check the Support Inbox",
                    action: { label: "Go to Inbox", onClick: () => { window.location.href = "/admin/support"; } },
                    duration: 8000,
                }
            );
        }
        prevTicketsRef.current = openTickets;

        // New unread message from customer
        if (prevUnreadRef.current !== null && unreadMessages > prevUnreadRef.current) {
            const diff = unreadMessages - prevUnreadRef.current;
            toast.message(
                diff === 1
                    ? "New customer message awaiting reply"
                    : `${diff} new customer messages awaiting reply`,
                {
                    description: "Open the Support Inbox to respond",
                    action: { label: "Reply", onClick: () => { window.location.href = "/admin/support"; } },
                    duration: 6000,
                }
            );
        }
        prevUnreadRef.current = unreadMessages;
    }, [queueCounts, staffSummary]);
}
