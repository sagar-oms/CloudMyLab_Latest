"use client";

import { useEffect } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";

export default function OpsWatchdogRedirectPage() {
    useEffect(() => {
        window.location.replace("/admin/health#watchdog");
    }, []);

    return (
        <DashboardLayout role="L1_SUPPORT">
            <div className="mx-auto max-w-7xl rounded-2xl border border-gray-100 bg-white shadow-sm p-6 text-gray-500">
                Redirecting to Observability Console watchdog section...
            </div>
        </DashboardLayout>
    );
}
