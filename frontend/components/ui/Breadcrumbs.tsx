"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, Home } from "lucide-react";
import { useMemo } from "react";

const SEGMENT_LABELS: Record<string, string> = {
    dashboard: "Dashboard",
    marketplace: "Marketplace",
    orders: "Orders",
    history: "History",
    support: "Support",
    settings: "Settings",
    "cloud-instances": "Cloud Instances",
    "custom-lab": "Custom Lab",
    admin: "Admin",
    queue: "Queue",
    health: "Observability",
    stripe: "Stripe",
    "qa-templates": "QA Templates",
    "support-templates": "Support Templates",
    logs: "Logs",
    watchdog: "Watchdog",
    customers: "Customers 360",
    "internal-users": "Internal Users",
    "admin-dashboard": "Admin Dashboard",
};

interface Crumb {
    label: string;
    href: string;
    current: boolean;
}

function buildCrumbs(pathname: string): Crumb[] {
    const segments = pathname.split("/").filter(Boolean);
    if (segments.length <= 1) return [];

    return segments.map((seg, i) => {
        const href = "/" + segments.slice(0, i + 1).join("/");
        const label = SEGMENT_LABELS[seg] ?? seg.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
        return { label, href, current: i === segments.length - 1 };
    });
}

export function Breadcrumbs() {
    const pathname = usePathname();
    const crumbs = useMemo(() => buildCrumbs(pathname), [pathname]);

    if (crumbs.length === 0) return null;

    return (
        <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-xs text-slate-400 mb-4">
            <Link href="/dashboard" className="flex items-center hover:text-slate-200 transition">
                <Home size={12} />
            </Link>
            {crumbs.map((crumb) => (
                <span key={crumb.href} className="flex items-center gap-1">
                    <ChevronRight size={12} className="text-slate-600" />
                    {crumb.current ? (
                        <span className="text-slate-300 font-medium">{crumb.label}</span>
                    ) : (
                        <Link href={crumb.href} className="hover:text-slate-200 transition">
                            {crumb.label}
                        </Link>
                    )}
                </span>
            ))}
        </nav>
    );
}
