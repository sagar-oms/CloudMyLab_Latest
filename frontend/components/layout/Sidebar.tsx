"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
    Activity,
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
    UserCog,
    Users,
    Eye,
    ThumbsUp,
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

interface NavGroup {
    label: string;
    items: SidebarItem[];
}

const customerItems: SidebarItem[] = [
    { title: "Dashboard", href: "/dashboard", icon: LayoutDashboard, roles: ["CUSTOMER"] },
    { title: "Marketplace", href: "/marketplace", icon: ShoppingBag, roles: ["CUSTOMER"] },
    { title: "Custom Lab", href: "/custom-lab", icon: DraftingCompass, roles: ["CUSTOMER"] },
    { title: "Cloud Instances", href: "/cloud-instances", icon: Monitor, roles: ["CUSTOMER"] },
    { title: "Order History", href: "/orders/history", icon: History, roles: ["CUSTOMER"] },
    { title: "Support", href: "/support", icon: MessageSquareText, roles: ["CUSTOMER"] },
    { title: "Feedback", href: "/dashboard/feedback", icon: ThumbsUp, roles: ["CUSTOMER"] },
    { title: "Settings", href: "/settings", icon: Settings, roles: ["CUSTOMER"] },
];

const adminNavGroups: NavGroup[] = [
    {
        label: "OVERVIEW",
        items: [
            { title: "Dashboard", href: "/admin/dashboard", icon: LayoutDashboard, roles: ["L1_SUPPORT", "L2_SUPPORT", "ADMIN"] },
        ],
    },
    {
        label: "CUSTOMERS",
        items: [
            { title: "Customers 360", href: "/admin/customers", icon: Users, roles: ["L1_SUPPORT", "L2_SUPPORT", "ADMIN"] },
            { title: "Internal Users", href: "/admin/internal-users", icon: UserCog, roles: ["ADMIN"] },
        ],
    },
    {
        label: "OPERATIONS",
        items: [
            { title: "Support Queue", href: "/admin/queue", icon: Library, roles: ["L1_SUPPORT", "L2_SUPPORT", "ADMIN"] },
            { title: "Support Inbox", href: "/admin/support", icon: MessageSquareText, roles: ["L1_SUPPORT", "L2_SUPPORT", "ADMIN"] },
        ],
    },
    {
        label: "INFRASTRUCTURE",
        items: [
            { title: "Cloud Instances", href: "/admin/cloud-instances", icon: Monitor, roles: ["L1_SUPPORT", "L2_SUPPORT", "ADMIN"] },
            { title: "Lab Inventory", href: "/admin/labs", icon: ShoppingBag, roles: ["ADMIN"] },
            { title: "Health", href: "/admin/health", icon: Activity, roles: ["L1_SUPPORT", "L2_SUPPORT", "ADMIN"] },
        ],
    },
    {
        label: "FINANCE",
        items: [
            { title: "Stripe Reconcile", href: "/admin/stripe", icon: CreditCard, roles: ["ADMIN"] },
        ],
    },
    {
        label: "ADMIN",
        items: [
            { title: "QA Templates", href: "/admin/qa-templates", icon: ListChecks, roles: ["ADMIN"] },
            { title: "Support Templates", href: "/admin/support-templates", icon: FileText, roles: ["ADMIN"] },
            { title: "Feedback", href: "/admin/feedback", icon: ThumbsUp, roles: ["ADMIN"] },
            { title: "Audit Logs", href: "/admin/logs/audit", icon: Eye, roles: ["ADMIN"] },
            { title: "Watchdog", href: "/admin/watchdog", icon: Activity, roles: ["ADMIN"] },
            { title: "Settings", href: "/settings", icon: Settings, roles: ["L1_SUPPORT", "L2_SUPPORT", "ADMIN"] },
        ],
    },
];

function NavItem({
    item,
    active,
    badgeCount,
}: {
    item: SidebarItem;
    active: boolean;
    badgeCount: number;
}) {
    return (
        <Link
            href={item.href}
            data-tour={
                item.href === "/dashboard" ? "nav-dashboard" :
                item.href === "/marketplace" ? "marketplace-link" :
                item.href === "/custom-lab" ? "nav-custom-lab" :
                item.href === "/cloud-instances" ? "nav-cloud-instances" :
                item.href === "/orders/history" ? "nav-order-history" :
                item.href === "/support" ? "nav-support" :
                item.href === "/admin/queue" ? "nav-queue" :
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
                "group flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                active
                    ? "bg-indigo-50 text-indigo-600"
                    : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
            )}
        >
            <item.icon
                size={16}
                className={active ? "text-indigo-600" : "text-gray-400 group-hover:text-gray-600"}
            />
            <span>{item.title}</span>
            {badgeCount > 0 && (
                <span className="ml-auto rounded-full bg-indigo-100 px-2 py-0.5 text-center text-[11px] font-semibold text-indigo-700">
                    {badgeCount > 99 ? "99+" : badgeCount}
                </span>
            )}
        </Link>
    );
}

export function Sidebar({ role }: { role: UserRole }) {
    const pathname = usePathname();
    const { summary } = useSupportSummary();

    const getBadgeCount = (href: string) => {
        if (href === "/support") return summary.customerSupportBadge;
        if (href === "/admin/support") return summary.staffInboxBadge;
        if (href === "/admin/queue") return summary.newOrdersCount;
        return 0;
    };

    const isActive = (href: string) =>
        pathname === href || (href === "/dashboard" && pathname === "/");

    const isAdminRole = role === "L1_SUPPORT" || role === "L2_SUPPORT" || role === "ADMIN";

    return (
        <aside
            data-tour="sidebar"
            className="hidden h-screen w-[240px] shrink-0 flex-col border-r border-gray-200 bg-white lg:flex"
        >
            {/* Logo */}
            <div className="flex items-center gap-2.5 px-5 py-5 border-b border-gray-100">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 shadow-sm">
                    <ServerCog size={16} className="text-white" />
                </div>
                <div>
                    <p className="text-sm font-bold text-gray-900 leading-tight">CloudMyLab</p>
                    <p className="text-[10px] font-medium uppercase tracking-widest text-gray-400">Lab Platform</p>
                </div>
            </div>

            {/* Nav */}
            <nav className="flex-1 overflow-y-auto px-3 py-4">
                {isAdminRole ? (
                    adminNavGroups.map((group) => {
                        const visibleItems = group.items.filter((item) => item.roles.includes(role));
                        if (visibleItems.length === 0) return null;
                        return (
                            <div key={group.label} className="mb-5">
                                <p className="mb-1 px-3 text-[10px] font-semibold uppercase tracking-widest text-gray-400">
                                    {group.label}
                                </p>
                                <div className="space-y-0.5">
                                    {visibleItems.map((item) => (
                                        <NavItem
                                            key={item.href}
                                            item={item}
                                            active={isActive(item.href)}
                                            badgeCount={getBadgeCount(item.href)}
                                        />
                                    ))}
                                </div>
                            </div>
                        );
                    })
                ) : (
                    <div className="space-y-0.5">
                        {customerItems.map((item) => (
                            <NavItem
                                key={item.href}
                                item={item}
                                active={isActive(item.href)}
                                badgeCount={getBadgeCount(item.href)}
                            />
                        ))}
                    </div>
                )}
            </nav>

            {/* Footer */}
            <div className="border-t border-gray-100 px-3 py-3">
                <div className="flex items-center gap-2.5 rounded-lg px-2 py-2">
                    <div className="flex h-7 w-7 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-bold text-white shrink-0">
                        {role === "ADMIN" ? "A" : role === "L2_SUPPORT" ? "L2" : role === "L1_SUPPORT" ? "L1" : "U"}
                    </div>
                    <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-gray-700">{role}</p>
                        <p className="text-[10px] text-gray-400">Signed in</p>
                    </div>
                </div>
            </div>
        </aside>
    );
}
