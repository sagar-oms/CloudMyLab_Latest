"use client";

import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { OnboardingTour } from "@/components/ui/OnboardingTour";
import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthUser, isUserRole, isStaffRole, UserRole } from "@/lib/types";
import { useAdminNotifications } from "@/lib/hooks/useAdminNotifications";

function AdminNotificationsMounter() {
    useAdminNotifications();
    return null;
}

export function DashboardLayout({
    children,
    role = "CUSTOMER",
    hideBreadcrumbs = false,
}: {
    children: React.ReactNode,
    role?: UserRole,
    hideBreadcrumbs?: boolean,
}) {
    const [resolvedRole, setResolvedRole] = useState<UserRole>(role);
    const [authChecked, setAuthChecked] = useState(false);
    const router = useRouter();

    useEffect(() => {
        const rawUser = localStorage.getItem("user");
        const token = localStorage.getItem("access_token");
        if (!rawUser || !token) {
            // Only redirect if we're not already heading to login
            if (typeof window !== "undefined" && !window.location.pathname.startsWith("/auth/")) {
                router.replace("/auth/login");
            }
            return;
        }

        try {
            const parsed = JSON.parse(rawUser) as Partial<AuthUser>;
            if (isUserRole(parsed.role)) {
                setResolvedRole(parsed.role);
            }
        } catch {
            // Keep fallback role when local user parsing fails.
        }

        setAuthChecked(true);
    }, [role]);

    if (!authChecked) return null;

    return (
        <div className="flex h-screen overflow-hidden bg-[#040b1f] text-slate-50">
            <OnboardingTour />
            {isStaffRole(resolvedRole) && <AdminNotificationsMounter />}
            <Sidebar role={resolvedRole} />
            <div className="flex flex-col flex-1 min-w-0">
                <Header />
                <main className="flex-1 overflow-y-auto bg-[radial-gradient(80%_120%_at_50%_-10%,#0d1f44_0%,#040b1f_55%)] p-4 lg:p-8">
                    {!hideBreadcrumbs && <Breadcrumbs />}
                    {children}
                </main>
            </div>
        </div>
    );
}
