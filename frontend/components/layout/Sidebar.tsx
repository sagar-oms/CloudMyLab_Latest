"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
    Activity,
    CalendarClock,
    CreditCard,
    DraftingCompass,
    FileText,
    History,
    LayoutDashboard,
    Library,
    ListChecks,
    Monitor,
    ServerCog,
    Settings,
    ShoppingBag,
    MessageSquareText,
    Users,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { UserRole } from "@/lib/types";
import { useSupportSummary } from "@/lib/hooks/useSupportSummary";

interface SidebarItem {
    title: string;
    href: string;
    icon: React.ElementType;
    roles: UserRole[];
}

const sidebarItems: SidebarItem[] = [
    { title: "Dashboard", href: "/dashboard", icon: LayoutDashboard, roles: ["CUSTOMER"] },
    { title: "Marketplace", href: "/marketplace", icon: ShoppingBag, roles: ["CUSTOMER"] },
    { title: "Custom Lab", href: "/custom-lab", icon: DraftingCompass, roles: ["CUSTOMER"] },
    { title: "Cloud Instances", href: "/cloud-instances", icon: Monitor, roles: ["CUSTOMER"] },
    { title: "Order History", href: "/orders/history", icon: History, roles: ["CUSTOMER"] },
    { title: "Support", href: "/support", icon: MessageSquareText, roles: ["CUSTOMER"] },
    { title: "Feedback", href: "/dashboard/feedback", icon: MessageSquareText, roles: ["CUSTOMER"] },
    { title: "Admin Dashboard", href: "/admin/dashboard", icon: LayoutDashboard, roles: ["L1_SUPPORT", "L2_SUPPORT", "ADMIN"] },
    { title: "Customers", href: "/admin/customers", icon: Users, roles: ["L1_SUPPORT", "L2_SUPPORT", "ADMIN"] },
    { title: "Support Queue", href: "/admin/queue", icon: Library, roles: ["L1_SUPPORT", "L2_SUPPORT", "ADMIN"] },
    { title: "Support Roster", href: "/admin/roster", icon: CalendarClock, roles: ["L1_SUPPORT", "L2_SUPPORT", "ADMIN"] },
    { title: "Support Inbox", href: "/admin/support", icon: MessageSquareText, roles: ["L1_SUPPORT", "L2_SUPPORT", "ADMIN"] },
    { title: "Observability", href: "/admin/health", icon: Activity, roles: ["L1_SUPPORT", "L2_SUPPORT", "ADMIN"] },
    { title: "Stripe Reconcile", href: "/admin/stripe", icon: CreditCard, roles: ["ADMIN"] },
    { title: "Lab Inventory", href: "/admin/labs", icon: ShoppingBag, roles: ["ADMIN"] },
    { title: "QA Templates", href: "/admin/qa-templates", icon: ListChecks, roles: ["ADMIN"] },
    { title: "Support Templates", href: "/admin/support-templates", icon: FileText, roles: ["ADMIN"] },
    { title: "Feedback", href: "/admin/feedback", icon: MessageSquareText, roles: ["ADMIN"] },
    { title: "Settings", href: "/settings", icon: Settings, roles: ["CUSTOMER", "L1_SUPPORT", "L2_SUPPORT", "ADMIN"] },
];

function usageCopy(role: UserRole): { title: string; value: string; details: string; percentage: number } {
    if (role === "CUSTOMER") {
        return {
            title: "Monthly Quota",
            value: "450 / 1000 Credits used",
            details: "45% utilized",
            percentage: 45,
        };
    }

    return {
        title: "Ops Load",
        value: "17 open tickets",
        details: "Healthy queue depth",
        percentage: 58,
    };
}

export function Sidebar({ role }: { role: UserRole }) {
    const pathname = usePathname();
    const filteredItems = sidebarItems.filter((item) => item.roles.includes(role));
    const usage = usageCopy(role);
    const { summary } = useSupportSummary();

    return (
        <aside data-tour="sidebar" className="hidden h-screen w-[268px] shrink-0 border-r border-[#1a2949] bg-[#070f24] lg:flex lg:flex-col">
            <div className="px-5 py-6">
                <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[#1b3e83] bg-gradient-to-br from-[#1f67ff] to-[#0f3da8] shadow-[0_12px_30px_-18px_rgba(35,106,255,0.95)]">
                        <ServerCog size={20} className="text-white" />
                    </div>
                    <div>
                        <p className="whitespace-nowrap text-3xl font-semibold leading-tight text-slate-100">CloudMyLab</p>
                        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Virtual Lab Platform</p>
                    </div>
                </div>
            </div>

            <nav className="flex-1 space-y-1 px-4 py-3">
                {filteredItems.map((item) => {
                    const active = pathname === item.href || (item.href === "/dashboard" && pathname === "/");
                    const badgeCount = item.href === "/support"
                        ? summary.customerSupportBadge
                        : item.href === "/admin/support"
                            ? summary.staffInboxBadge
                            : item.href === "/admin/queue"
                                ? summary.newOrdersCount
                                : 0;
                    return (
                        <Link
                            key={`${item.href}-${item.title}`}
                            href={item.href}
                            data-tour={
                                item.href === "/dashboard" ? "nav-dashboard" :
                                item.href === "/marketplace" ? "marketplace-link" :
                                item.href === "/custom-lab" ? "nav-custom-lab" :
                                item.href === "/cloud-instances" ? "nav-cloud-instances" :
                                item.href === "/orders/history" ? "nav-order-history" :
                                item.href === "/support" ? "nav-support" :
                                item.href === "/admin/queue" ? "nav-queue" :
                                item.href === "/admin/roster" ? "nav-roster" :
                                item.href === "/admin/support" ? "nav-inbox" :
                                item.href === "/admin/health" ? "nav-observability" :
                                item.href === "/admin/stripe" ? "nav-stripe" :
                                item.href === "/admin/labs" ? "nav-labs" :
                                item.href === "/admin/qa-templates" ? "nav-qa" :
                                item.href === "/admin/support-templates" ? "nav-support-templates" :
                                item.href === "/settings" ? "nav-settings" :
                                undefined
                            }
                            className={cn(
                                "group flex items-center gap-3 rounded-2xl border px-4 py-3 text-sm font-semibold transition",
                                active
                                    ? "border-[#1c468f] bg-[#0d244e] text-[#2c7dff]"
                                    : "border-transparent text-slate-400 hover:border-[#1e3158] hover:bg-[#0c1938] hover:text-white"
                            )}
                        >
                            <item.icon size={19} className={active ? "text-[#2c7dff]" : "text-slate-500 group-hover:text-slate-200"} />
                            <span className="text-base">{item.title}</span>
                            {badgeCount > 0 && (
                                <span className="ml-auto min-w-6 rounded-full border border-[#335fad] bg-[#15346a] px-2 py-0.5 text-center text-[11px] font-bold text-[#a9c8ff]">
                                    {badgeCount > 99 ? "99+" : badgeCount}
                                </span>
                            )}
                        </Link>
                    );
                })}
            </nav>

            <div className="p-4">
                <div data-tour="nav-quota" className="rounded-2xl border border-[#1f3158] bg-gradient-to-b from-[#101d3a] to-[#0d1730] p-4">
                    <p className="text-xs font-semibold text-slate-400">{usage.title}</p>
                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#1a2b4e]">
                        <div className="h-full rounded-full bg-gradient-to-r from-[#1f67ff] to-[#2f87ff]" style={{ width: `${usage.percentage}%` }} />
                    </div>
                    <p className="mt-3 text-xs font-medium text-slate-200">{usage.value}</p>
                    <p className="text-[11px] text-slate-500">{usage.details}</p>
                </div>
            </div>
        </aside>
    );
}
