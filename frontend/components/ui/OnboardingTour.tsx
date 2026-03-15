"use client";

import { useEffect, useRef, useState } from "react";
import { X, ChevronRight, ChevronLeft } from "lucide-react";

const TOUR_KEY = "cloudmylab_tour_done";

interface Step {
    target: string;
    title: string;
    description: string;
    side?: "right" | "bottom" | "left" | "top";
}

const STEPS: Step[] = [
    {
        target: "[data-tour='sidebar']",
        title: "Navigation Sidebar",
        description: "Your main navigation hub. All pages are accessible from here — let's walk through each one.",
        side: "right",
    },
    {
        target: "[data-tour='nav-dashboard']",
        title: "Dashboard",
        description: "Your home base. See an overview of active labs, recent orders, usage stats, and quick actions at a glance.",
        side: "right",
    },
    {
        target: "[data-tour='marketplace-link']",
        title: "Lab Marketplace",
        description: "Browse and book virtual labs. Filter by duration, type, and price. New labs are added regularly.",
        side: "right",
    },
    {
        target: "[data-tour='nav-custom-lab']",
        title: "Custom Lab",
        description: "Need something specific? Request a fully customised lab environment tailored to your requirements.",
        side: "right",
    },
    {
        target: "[data-tour='nav-cloud-instances']",
        title: "Cloud Instances",
        description: "Manage your active cloud lab instances — view status, connect, upgrade, or terminate them from one place.",
        side: "right",
    },
    {
        target: "[data-tour='nav-order-history']",
        title: "Order History",
        description: "View all past and active lab orders, track provisioning status, and download invoices.",
        side: "right",
    },
    {
        target: "[data-tour='nav-support']",
        title: "Support",
        description: "Open a support ticket, check the status of existing tickets, or chat with our team for help with any issue.",
        side: "right",
    },
    {
        target: "[data-tour='nav-settings']",
        title: "Settings",
        description: "Manage your profile, change your password, update billing details, and configure notification preferences.",
        side: "right",
    },
    {
        target: "[data-tour='nav-quota']",
        title: "Monthly Quota",
        description: "Track your credit usage for the month here. Upgrade your plan anytime to get more lab hours.",
        side: "top",
    },
    {
        target: "[data-tour='notifications']",
        title: "Notifications",
        description: "Get real-time updates on your lab orders, ticket replies, and system alerts here.",
        side: "bottom",
    },
    {
        target: "[data-tour='theme-toggle']",
        title: "Theme Toggle",
        description: "Switch between dark and light mode to suit your preference.",
        side: "bottom",
    },
    {
        target: "[data-tour='user-avatar']",
        title: "Your Profile",
        description: "View your account details, manage your subscription, and sign out from here.",
        side: "bottom",
    },
];

interface Rect { top: number; left: number; width: number; height: number; bottom: number }

function getPopoverStyle(rect: Rect, side: Step["side"]): React.CSSProperties {
    const gap = 12;
    const popW = 288;
    switch (side) {
        case "right":
            return { position: "fixed", top: rect.top, left: rect.left + rect.width + gap, width: popW };
        case "left":
            return { position: "fixed", top: rect.top, left: rect.left - popW - gap, width: popW };
        case "top":
            return { position: "fixed", top: rect.top - gap - 140, left: Math.max(8, rect.left + rect.width / 2 - popW / 2), width: popW };
        case "bottom":
        default:
            return { position: "fixed", top: rect.bottom + gap, left: Math.max(8, rect.left + rect.width / 2 - popW / 2), width: popW };
    }
}

export function OnboardingTour() {
    const [step, setStep] = useState(-1);
    const [rect, setRect] = useState<Rect | null>(null);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        if (localStorage.getItem(TOUR_KEY)) return;
        timerRef.current = setTimeout(() => setStep(0), 1500);
        return () => { if (timerRef.current) clearTimeout(timerRef.current); };
    }, []);

    useEffect(() => {
        if (step < 0 || step >= STEPS.length) return;
        const el = document.querySelector(STEPS[step].target);
        if (el) {
            const r = el.getBoundingClientRect();
            setRect({ top: r.top, left: r.left, width: r.width, height: r.height, bottom: r.bottom });
            el.scrollIntoView({ behavior: "smooth", block: "nearest" });
        } else {
            setRect(null);
        }
    }, [step]);

    const dismiss = () => {
        localStorage.setItem(TOUR_KEY, "1");
        setStep(-1);
    };

    const next = () => step < STEPS.length - 1 ? setStep(s => s + 1) : dismiss();
    const prev = () => step > 0 && setStep(s => s - 1);

    if (step < 0 || step >= STEPS.length) return null;

    const current = STEPS[step];

    return (
        <>
            {/* Overlay */}
            <div className="fixed inset-0 z-[9998] bg-black/55 pointer-events-none" />

            {/* Highlight ring */}
            {rect && (
                <div
                    className="fixed z-[9999] rounded-lg ring-2 ring-blue-400 pointer-events-none"
                    style={{ top: rect.top - 3, left: rect.left - 3, width: rect.width + 6, height: rect.height + 6 }}
                />
            )}

            {/* Popover */}
            {rect && (
                <div
                    className="z-[10000] rounded-xl border border-blue-500/40 bg-[#0d1f44] shadow-2xl shadow-blue-900/50 p-4"
                    style={getPopoverStyle(rect, current.side)}
                >
                    <div className="flex items-start justify-between gap-2 mb-2">
                        <h3 className="text-sm font-semibold text-slate-100">{current.title}</h3>
                        <button onClick={dismiss} className="text-slate-400 hover:text-slate-200 transition shrink-0">
                            <X size={14} />
                        </button>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed mb-4">{current.description}</p>
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] text-slate-500">{step + 1} / {STEPS.length}</span>
                        <div className="flex gap-2">
                            {step > 0 && (
                                <button onClick={prev} className="flex items-center gap-1 rounded-full border border-slate-600 px-2.5 py-1 text-xs text-slate-300 hover:text-white transition">
                                    <ChevronLeft size={12} /> Back
                                </button>
                            )}
                            <button onClick={next} className="flex items-center gap-1 rounded-full bg-blue-600 hover:bg-blue-500 px-3 py-1 text-xs font-semibold text-white transition">
                                {step < STEPS.length - 1 ? <><span>Next</span><ChevronRight size={12} /></> : "Finish"}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}

export function RestartTourButton() {
    const restart = () => {
        localStorage.removeItem(TOUR_KEY);
        window.location.reload();
    };
    return (
        <button onClick={restart} className="text-xs text-blue-400 hover:text-blue-300 underline transition">
            Restart tour
        </button>
    );
}
