"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Bell, CreditCard, Loader2, Save, Shield, UserCircle2 } from "lucide-react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import api from "@/lib/api";
import { extractApiErrorMessage } from "@/lib/marketplace";
import { formatOrderRef } from "@/lib/orderRef";
import { AuthUser } from "@/lib/types";

type SettingsTab = "profile" | "security" | "billing" | "notifications";

interface BillingTransaction {
    id: string;
    type: "ORDER" | "EXTENSION";
    order_id: string;
    description: string;
    amount_usd: string;
    status: string;
    paid_at: string;
    payment_intent_id: string | null;
}

interface BillingSummary {
    base_orders_paid_usd: string;
    extensions_paid_usd: string;
    total_paid_usd: string;
    transaction_count: number;
}

interface ProfileBillingResponse {
    summary: BillingSummary;
    transactions: BillingTransaction[];
}

interface ProfileFormState {
    first_name: string;
    last_name: string;
    phone: string;
    timezone: string;
    notification_order_updates: boolean;
    notification_product_updates: boolean;
    notification_security_alerts: boolean;
}

const DEFAULT_FORM: ProfileFormState = {
    first_name: "",
    last_name: "",
    phone: "",
    timezone: "UTC",
    notification_order_updates: true,
    notification_product_updates: true,
    notification_security_alerts: true,
};

const TIMEZONE_OPTIONS = [
    "UTC",
    "Asia/Kolkata",
    "Europe/London",
    "America/New_York",
    "America/Chicago",
    "America/Denver",
    "America/Los_Angeles",
    "Australia/Sydney",
];

function formatDateTime(value: string): string {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return "-";
    }
    return date.toLocaleString([], {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
}

function money(value: string): string {
    const parsed = Number.parseFloat(value);
    if (Number.isNaN(parsed)) {
        return "$0.00";
    }
    return `$${parsed.toFixed(2)}`;
}

export default function UserSettingsPage() {
    const [hasToken, setHasToken] = useState(false);
    const [activeTab, setActiveTab] = useState<SettingsTab>("profile");
    const [form, setForm] = useState<ProfileFormState>(DEFAULT_FORM);
    const [profileSuccess, setProfileSuccess] = useState<string | null>(null);
    const [securitySuccess, setSecuritySuccess] = useState<string | null>(null);
    const [passwordForm, setPasswordForm] = useState({
        current_password: "",
        new_password: "",
        confirm_new_password: "",
    });

    useEffect(() => {
        const token = localStorage.getItem("access_token");
        setHasToken(Boolean(token));
    }, []);

    const profileQuery = useQuery({
        queryKey: ["settings", "profile"],
        enabled: hasToken,
        queryFn: async () => {
            const response = await api.get<AuthUser>("/api/v1/profile");
            return response.data;
        },
    });

    const billingQuery = useQuery({
        queryKey: ["settings", "billing"],
        enabled: hasToken,
        queryFn: async () => {
            const response = await api.get<ProfileBillingResponse>("/api/v1/profile/billing");
            return response.data;
        },
    });

    useEffect(() => {
        if (!profileQuery.data) {
            return;
        }
        setForm({
            first_name: profileQuery.data.first_name ?? "",
            last_name: profileQuery.data.last_name ?? "",
            phone: profileQuery.data.phone ?? "",
            timezone: profileQuery.data.timezone ?? "UTC",
            notification_order_updates: profileQuery.data.notification_order_updates ?? true,
            notification_product_updates: profileQuery.data.notification_product_updates ?? true,
            notification_security_alerts: profileQuery.data.notification_security_alerts ?? true,
        });
    }, [profileQuery.data]);

    const profileMutation = useMutation({
        mutationFn: async () => {
            const response = await api.patch<AuthUser>("/api/v1/profile", form);
            return response.data;
        },
        onSuccess: (payload) => {
            setProfileSuccess("Settings saved.");
            localStorage.setItem("user", JSON.stringify(payload));
        },
    });

    const passwordMutation = useMutation({
        mutationFn: async () => {
            await api.post("/api/v1/profile/change-password", passwordForm);
        },
        onSuccess: () => {
            setSecuritySuccess("Password changed successfully.");
            setPasswordForm({
                current_password: "",
                new_password: "",
                confirm_new_password: "",
            });
        },
    });

    const fullName = useMemo(() => {
        if (!profileQuery.data) {
            return "User";
        }
        const name = `${profileQuery.data.first_name} ${profileQuery.data.last_name}`.trim();
        return name || profileQuery.data.email;
    }, [profileQuery.data]);

    return (
        <DashboardLayout role="CUSTOMER">
            <div className="mx-auto w-full max-w-[1280px] space-y-5">
                <section className="rounded-2xl border border-[#1f3158] bg-[#0a152f] p-6">
                    <h1 className="text-4xl font-semibold text-slate-100">User Settings</h1>
                    <p className="mt-1 text-lg text-slate-400">
                        Manage your account preferences, security settings, billing, and notifications.
                    </p>
                    <div className="mt-5 flex flex-wrap gap-2">
                        {(["profile", "security", "billing", "notifications"] as SettingsTab[]).map((tab) => (
                            <button
                                key={tab}
                                type="button"
                                onClick={() => setActiveTab(tab)}
                                className={`rounded-xl border px-4 py-2 text-sm font-semibold uppercase tracking-[0.08em] ${
                                    activeTab === tab
                                        ? "border-[#2e7aff] bg-[#16356c] text-white"
                                        : "border-[#29406a] bg-[#101e3e] text-slate-300"
                                }`}
                            >
                                {tab}
                            </button>
                        ))}
                    </div>
                </section>

                {(activeTab === "profile" || activeTab === "notifications") && (
                    <section className="rounded-2xl border border-[#1f3158] bg-[#0a152f] p-6">
                        <div className="mb-5 flex items-center gap-2 text-slate-100">
                            <UserCircle2 size={18} />
                            <h2 className="text-2xl font-semibold">Profile Information</h2>
                        </div>

                        {profileSuccess && <p className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-sm text-emerald-200">{profileSuccess}</p>}
                        {profileMutation.isError && (
                            <p className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-sm text-rose-200">
                                {extractApiErrorMessage(profileMutation.error)}
                            </p>
                        )}

                        <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
                            <div className="rounded-2xl border border-[#274172] bg-[#0f2145] p-4">
                                <div className="flex h-20 w-20 items-center justify-center rounded-full bg-[#1b3f79] text-3xl font-bold text-slate-100">
                                    {fullName.charAt(0).toUpperCase()}
                                </div>
                                <p className="mt-3 text-lg font-semibold text-slate-100">{fullName}</p>
                                <p className="text-sm text-slate-400">{profileQuery.data?.email || "-"}</p>
                                {profileQuery.data?.email_verified && (
                                    <span className="mt-2 inline-flex rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                                        VERIFIED
                                    </span>
                                )}
                            </div>

                            <div className="grid gap-4 md:grid-cols-2">
                                <label className="space-y-1 text-sm text-slate-300">
                                    <span>First Name</span>
                                    <input
                                        value={form.first_name}
                                        onChange={(event) => setForm((prev) => ({ ...prev, first_name: event.target.value }))}
                                        className="h-11 w-full rounded-xl border border-[#2d4570] bg-[#13274d] px-3 text-slate-100"
                                    />
                                </label>
                                <label className="space-y-1 text-sm text-slate-300">
                                    <span>Last Name</span>
                                    <input
                                        value={form.last_name}
                                        onChange={(event) => setForm((prev) => ({ ...prev, last_name: event.target.value }))}
                                        className="h-11 w-full rounded-xl border border-[#2d4570] bg-[#13274d] px-3 text-slate-100"
                                    />
                                </label>
                                <label className="space-y-1 text-sm text-slate-300">
                                    <span>Email Address</span>
                                    <input
                                        value={profileQuery.data?.email || ""}
                                        disabled
                                        className="h-11 w-full rounded-xl border border-[#2d4570] bg-[#0f1f3f] px-3 text-slate-400"
                                    />
                                </label>
                                <label className="space-y-1 text-sm text-slate-300">
                                    <span>Phone Number</span>
                                    <input
                                        value={form.phone}
                                        onChange={(event) => setForm((prev) => ({ ...prev, phone: event.target.value }))}
                                        className="h-11 w-full rounded-xl border border-[#2d4570] bg-[#13274d] px-3 text-slate-100"
                                    />
                                </label>
                                <label className="space-y-1 text-sm text-slate-300 md:col-span-2">
                                    <span>Timezone</span>
                                    <select
                                        value={form.timezone}
                                        onChange={(event) => setForm((prev) => ({ ...prev, timezone: event.target.value }))}
                                        className="h-11 w-full rounded-xl border border-[#2d4570] bg-[#13274d] px-3 text-slate-100"
                                    >
                                        {TIMEZONE_OPTIONS.map((timezone) => (
                                            <option key={timezone} value={timezone}>
                                                {timezone}
                                            </option>
                                        ))}
                                    </select>
                                </label>

                                {activeTab === "notifications" && (
                                    <div className="md:col-span-2 rounded-xl border border-[#274172] bg-[#0f2145] p-4">
                                        <div className="mb-3 flex items-center gap-2 text-slate-100">
                                            <Bell size={16} />
                                            <p className="text-sm font-semibold uppercase tracking-[0.08em]">Notification Preferences</p>
                                        </div>
                                        <div className="space-y-3 text-sm text-slate-300">
                                            <label className="flex items-center justify-between rounded-lg border border-[#2d4570] bg-[#102145] px-3 py-2">
                                                <span>Order updates</span>
                                                <input
                                                    type="checkbox"
                                                    checked={form.notification_order_updates}
                                                    onChange={(event) => setForm((prev) => ({ ...prev, notification_order_updates: event.target.checked }))}
                                                />
                                            </label>
                                            <label className="flex items-center justify-between rounded-lg border border-[#2d4570] bg-[#102145] px-3 py-2">
                                                <span>Product updates</span>
                                                <input
                                                    type="checkbox"
                                                    checked={form.notification_product_updates}
                                                    onChange={(event) => setForm((prev) => ({ ...prev, notification_product_updates: event.target.checked }))}
                                                />
                                            </label>
                                            <label className="flex items-center justify-between rounded-lg border border-[#2d4570] bg-[#102145] px-3 py-2">
                                                <span>Security alerts</span>
                                                <input
                                                    type="checkbox"
                                                    checked={form.notification_security_alerts}
                                                    onChange={(event) => setForm((prev) => ({ ...prev, notification_security_alerts: event.target.checked }))}
                                                />
                                            </label>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="mt-5 flex justify-end">
                            <button
                                type="button"
                                onClick={() => profileMutation.mutate()}
                                disabled={profileMutation.isPending || profileQuery.isLoading}
                                className="inline-flex items-center gap-2 rounded-xl bg-[#2f84ff] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                            >
                                {profileMutation.isPending ? <Loader2 className="animate-spin" size={15} /> : <Save size={15} />}
                                Save Changes
                            </button>
                        </div>
                    </section>
                )}

                {activeTab === "security" && (
                    <section className="rounded-2xl border border-[#1f3158] bg-[#0a152f] p-6">
                        <div className="mb-5 flex items-center gap-2 text-slate-100">
                            <Shield size={18} />
                            <h2 className="text-2xl font-semibold">Security & Authentication</h2>
                        </div>

                        {securitySuccess && <p className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-sm text-emerald-200">{securitySuccess}</p>}
                        {passwordMutation.isError && (
                            <p className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-sm text-rose-200">
                                {extractApiErrorMessage(passwordMutation.error)}
                            </p>
                        )}

                        <div className="grid gap-4 md:grid-cols-2">
                            <label className="space-y-1 text-sm text-slate-300 md:col-span-2">
                                <span>Current Password</span>
                                <input
                                    type="password"
                                    value={passwordForm.current_password}
                                    onChange={(event) => setPasswordForm((prev) => ({ ...prev, current_password: event.target.value }))}
                                    className="h-11 w-full rounded-xl border border-[#2d4570] bg-[#13274d] px-3 text-slate-100"
                                />
                            </label>
                            <label className="space-y-1 text-sm text-slate-300">
                                <span>New Password</span>
                                <input
                                    type="password"
                                    value={passwordForm.new_password}
                                    onChange={(event) => setPasswordForm((prev) => ({ ...prev, new_password: event.target.value }))}
                                    className="h-11 w-full rounded-xl border border-[#2d4570] bg-[#13274d] px-3 text-slate-100"
                                />
                            </label>
                            <label className="space-y-1 text-sm text-slate-300">
                                <span>Confirm New Password</span>
                                <input
                                    type="password"
                                    value={passwordForm.confirm_new_password}
                                    onChange={(event) => setPasswordForm((prev) => ({ ...prev, confirm_new_password: event.target.value }))}
                                    className="h-11 w-full rounded-xl border border-[#2d4570] bg-[#13274d] px-3 text-slate-100"
                                />
                            </label>
                        </div>

                        <div className="mt-5 flex justify-end">
                            <button
                                type="button"
                                onClick={() => passwordMutation.mutate()}
                                disabled={passwordMutation.isPending}
                                className="inline-flex items-center gap-2 rounded-xl bg-[#2f84ff] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                            >
                                {passwordMutation.isPending ? <Loader2 className="animate-spin" size={15} /> : <Shield size={15} />}
                                Update Password
                            </button>
                        </div>
                    </section>
                )}

                {activeTab === "billing" && (
                    <section className="space-y-4 rounded-2xl border border-[#1f3158] bg-[#0a152f] p-6">
                        <div className="mb-2 flex items-center gap-2 text-slate-100">
                            <CreditCard size={18} />
                            <h2 className="text-2xl font-semibold">Billing</h2>
                        </div>

                        {billingQuery.isLoading && (
                            <p className="text-sm text-slate-400">
                                <Loader2 className="mr-2 inline animate-spin" size={14} />
                                Loading billing history...
                            </p>
                        )}
                        {billingQuery.isError && (
                            <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-sm text-rose-200">
                                {extractApiErrorMessage(billingQuery.error)}
                            </p>
                        )}

                        {!billingQuery.isLoading && !billingQuery.isError && billingQuery.data && (
                            <>
                                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                                    <div className="rounded-xl border border-[#2b4474] bg-[#102145] p-4">
                                        <p className="text-xs uppercase tracking-[0.08em] text-slate-500">Base Orders Paid</p>
                                        <p className="mt-2 text-2xl font-semibold text-slate-100">{money(billingQuery.data.summary.base_orders_paid_usd)}</p>
                                    </div>
                                    <div className="rounded-xl border border-[#2b4474] bg-[#102145] p-4">
                                        <p className="text-xs uppercase tracking-[0.08em] text-slate-500">Extensions Paid</p>
                                        <p className="mt-2 text-2xl font-semibold text-slate-100">{money(billingQuery.data.summary.extensions_paid_usd)}</p>
                                    </div>
                                    <div className="rounded-xl border border-[#2b4474] bg-[#102145] p-4">
                                        <p className="text-xs uppercase tracking-[0.08em] text-slate-500">Total Paid</p>
                                        <p className="mt-2 text-2xl font-semibold text-emerald-300">{money(billingQuery.data.summary.total_paid_usd)}</p>
                                    </div>
                                    <div className="rounded-xl border border-[#2b4474] bg-[#102145] p-4">
                                        <p className="text-xs uppercase tracking-[0.08em] text-slate-500">Transactions</p>
                                        <p className="mt-2 text-2xl font-semibold text-slate-100">{billingQuery.data.summary.transaction_count}</p>
                                    </div>
                                </div>

                                <div className="overflow-hidden rounded-xl border border-[#2b4474]">
                                    <table className="w-full text-left text-sm">
                                        <thead className="bg-[#12274f] text-xs uppercase tracking-[0.08em] text-slate-400">
                                            <tr>
                                                <th className="px-4 py-3">Description</th>
                                                <th className="px-4 py-3">Order</th>
                                                <th className="px-4 py-3">Date</th>
                                                <th className="px-4 py-3">Amount</th>
                                                <th className="px-4 py-3">Status</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-[#1f3158]">
                                            {billingQuery.data.transactions.map((transaction) => (
                                                <tr key={transaction.id} className="bg-[#0e1f42] text-slate-200">
                                                    <td className="px-4 py-3">
                                                        <p className="font-semibold">{transaction.description}</p>
                                                        <p className="text-xs text-slate-500">{transaction.type}</p>
                                                    </td>
                                                    <td className="px-4 py-3 font-semibold text-[#7fb0ff]">{formatOrderRef(transaction.order_id)}</td>
                                                    <td className="px-4 py-3 text-slate-300">{formatDateTime(transaction.paid_at)}</td>
                                                    <td className="px-4 py-3 font-semibold">{money(transaction.amount_usd)}</td>
                                                    <td className="px-4 py-3">
                                                        <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-300">
                                                            {transaction.status}
                                                        </span>
                                                    </td>
                                                </tr>
                                            ))}
                                            {billingQuery.data.transactions.length === 0 && (
                                                <tr>
                                                    <td className="px-4 py-4 text-slate-400" colSpan={5}>
                                                        No paid transactions yet.
                                                    </td>
                                                </tr>
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </>
                        )}
                    </section>
                )}
            </div>
        </DashboardLayout>
    );
}
