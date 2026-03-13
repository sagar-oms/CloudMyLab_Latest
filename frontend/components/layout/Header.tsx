"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, LogOut, Search } from "lucide-react";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/hooks/useAuth";
import { useSupportSummary } from "@/lib/hooks/useSupportSummary";
import { AuthUser, UserRole } from "@/lib/types";
import { cn } from "@/lib/utils";

interface RouteMeta {
    title: string;
    searchPlaceholder: string;
}

const ROUTE_META: Array<{ matcher: (pathname: string) => boolean; value: RouteMeta }> = [
    {
        matcher: (pathname) => pathname.startsWith("/support"),
        value: {
            title: "Support Center",
            searchPlaceholder: "Search tickets, docs, or troubleshooting topics...",
        },
    },
    {
        matcher: (pathname) => pathname.startsWith("/admin/support"),
        value: {
            title: "Support Inbox",
            searchPlaceholder: "Search tickets, customers, or order references...",
        },
    },
    {
        matcher: (pathname) => pathname.startsWith("/admin/roster"),
        value: {
            title: "Support Roster",
            searchPlaceholder: "Search engineers, shifts, or handoff notes...",
        },
    },
    {
        matcher: (pathname) => pathname.startsWith("/admin/health"),
        value: {
            title: "Observability Console",
            searchPlaceholder: "Search health, watchdog, or audit events...",
        },
    },
    {
        matcher: (pathname) => pathname.startsWith("/admin/stripe"),
        value: {
            title: "Stripe Reconciliation",
            searchPlaceholder: "Search Stripe events, references, or customers...",
        },
    },
    {
        matcher: (pathname) => pathname.startsWith("/custom-lab"),
        value: {
            title: "Request a Custom Lab",
            searchPlaceholder: "Search custom lab requirements, specs, or ticket references...",
        },
    },
    {
        matcher: (pathname) => pathname.startsWith("/orders/history"),
        value: {
            title: "Order History",
            searchPlaceholder: "Search orders, products, or amounts...",
        },
    },
    {
        matcher: (pathname) => pathname.startsWith("/orders/"),
        value: {
            title: "Order Details",
            searchPlaceholder: "Search order resources or states...",
        },
    },
    {
        matcher: (pathname) => pathname.startsWith("/marketplace"),
        value: {
            title: "Lab Marketplace",
            searchPlaceholder: "Search for labs, technologies, or certifications...",
        },
    },
    {
        matcher: (pathname) => pathname.startsWith("/dashboard"),
        value: {
            title: "Dashboard Overview",
            searchPlaceholder: "Search labs or resources...",
        },
    },
    {
        matcher: (pathname) => pathname.startsWith("/admin"),
        value: {
            title: "Operations Console",
            searchPlaceholder: "Search orders, users, jobs...",
        },
    },
];

const MOBILE_NAV: Record<UserRole, Array<{ href: string; label: string }>> = {
    CUSTOMER: [
        { href: "/dashboard", label: "Dashboard" },
        { href: "/marketplace", label: "Marketplace" },
        { href: "/custom-lab", label: "Custom Lab" },
        { href: "/orders/history", label: "Order History" },
        { href: "/support", label: "Support" },
    ],
    L1_SUPPORT: [
        { href: "/admin/queue", label: "Support Queue" },
        { href: "/admin/roster", label: "Support Roster" },
        { href: "/admin/support", label: "Support Inbox" },
        { href: "/admin/health", label: "Observability" },
    ],
    L2_SUPPORT: [
        { href: "/admin/queue", label: "Support Queue" },
        { href: "/admin/roster", label: "Support Roster" },
        { href: "/admin/support", label: "Support Inbox" },
        { href: "/admin/health", label: "Observability" },
    ],
    ADMIN: [
        { href: "/admin/queue", label: "Support Queue" },
        { href: "/admin/roster", label: "Support Roster" },
        { href: "/admin/support", label: "Support Inbox" },
        { href: "/admin/health", label: "Observability" },
        { href: "/admin/stripe", label: "Stripe Reconcile" },
        { href: "/admin/qa-templates", label: "QA Templates" },
    ],
};

function parseCurrentUser(): AuthUser | null {
    if (typeof window === "undefined") {
        return null;
    }

    const raw = localStorage.getItem("user");
    if (!raw) {
        return null;
    }

    try {
        return JSON.parse(raw) as AuthUser;
    } catch {
        return null;
    }
}

export function Header() {
    const pathname = usePathname();
    const { logout } = useAuth();
    const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
    const { summary } = useSupportSummary();

    useEffect(() => {
        setCurrentUser(parseCurrentUser());
    }, [pathname]);

    const routeMeta = useMemo<RouteMeta>(() => {
        const matched = ROUTE_META.find((entry) => entry.matcher(pathname));
        return matched?.value ?? {
            title: "CloudMyLab",
            searchPlaceholder: "Search...",
        };
    }, [pathname]);

    const fullName = useMemo(() => {
        if (!currentUser) {
            return "Cloud User";
        }
        const label = `${currentUser.first_name} ${currentUser.last_name}`.trim();
        return label || currentUser.email;
    }, [currentUser]);

    const initials = useMemo(() => {
        if (!currentUser) {
            return "CU";
        }
        const first = currentUser.first_name?.[0] ?? "";
        const last = currentUser.last_name?.[0] ?? "";
        const built = `${first}${last}`.toUpperCase();
        return built || currentUser.email.slice(0, 2).toUpperCase();
    }, [currentUser]);

    const role = currentUser?.role ?? "CUSTOMER";
    const navItems = MOBILE_NAV[role];

    return (
        <header className="sticky top-0 z-30 border-b border-[#1d2948] bg-[#040b1f]/95 backdrop-blur">
            <div className="flex flex-col gap-4 px-4 py-4 lg:px-8">
                <div className="flex items-center justify-between gap-4">
                    <div className="flex min-w-0 flex-1 items-center gap-3 lg:gap-6">
                        <h1 className="truncate text-2xl font-bold tracking-tight text-slate-100">{routeMeta.title}</h1>
                        <div className="relative hidden max-w-xl flex-1 md:block">
                            <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-500" size={18} />
                            <input
                                type="text"
                                aria-label="Search"
                                placeholder={routeMeta.searchPlaceholder}
                                className="h-11 w-full rounded-full border border-[#1a2744] bg-[#0c162d] pl-11 pr-4 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-primary/50"
                            />
                        </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-3 lg:gap-5">
                        <span className="hidden rounded-full border border-[#1c4fbb] bg-[#061736] px-3 py-1 text-[11px] font-bold tracking-[0.2em] text-[#2f7dfd] uppercase md:inline-flex">
                            {role.replace("_", " ")}
                        </span>

                        <span data-tour="theme-toggle">
                            <ThemeToggle />
                        </span>

                        <button
                            type="button"
                            aria-label="Notifications"
                            data-tour="notifications"
                            className="relative rounded-full p-2 text-slate-300 transition hover:bg-[#101f3c] hover:text-white"
                        >
                            <Bell size={18} />
                            {summary.headerCount > 0 && (
                                <span className="absolute -right-1 -top-1 inline-flex min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
                                    {summary.headerCount > 99 ? "99+" : summary.headerCount}
                                </span>
                            )}
                        </button>

                        <div className="h-8 w-px bg-[#203058]" />

                        <div className="flex items-center gap-3">
                            <div className="hidden text-right md:block">
                                <p className="max-w-[170px] truncate text-sm font-semibold text-slate-100">{fullName}</p>
                                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">Enterprise Plan</p>
                            </div>
                            <div data-tour="user-avatar" className="flex h-10 w-10 items-center justify-center rounded-full border border-[#244173] bg-[#122447] text-sm font-bold text-slate-100">
                                {initials}
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={() => {
                                void logout();
                            }}
                            className="inline-flex items-center gap-2 rounded-full border border-[#27375d] bg-[#0f1932] px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-rose-500/50 hover:text-rose-400"
                        >
                            <LogOut size={14} />
                            <span className="hidden lg:inline">Logout</span>
                        </button>
                    </div>
                </div>

                <div className="flex items-center gap-2 overflow-x-auto pb-1 lg:hidden">
                    {navItems.map((item) => {
                        const active = pathname === item.href;
                        return (
                            <Link
                                key={item.href}
                                href={item.href}
                                className={cn(
                                    "rounded-full border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition",
                                    active
                                        ? "border-[#2a69ff] bg-[#0d2758] text-[#6fa1ff]"
                                        : "border-[#25375f] bg-[#0c1731] text-slate-300 hover:text-white"
                                )}
                            >
                                {item.label}
                            </Link>
                        );
                    })}
                </div>
            </div>
        </header>
    );
}
