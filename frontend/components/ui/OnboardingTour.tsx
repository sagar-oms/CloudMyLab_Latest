"use client";

import { useEffect } from "react";
import { driver } from "driver.js";
import "driver.js/dist/driver.css";

const TOUR_KEY = "cloudmylab_tour_done";

const STEPS = [
    {
        element: "[data-tour='sidebar']",
        popover: {
            title: "Navigation Sidebar",
            description: "Use the sidebar to navigate between Dashboard, Marketplace, Orders, Support, and Settings.",
            side: "right" as const,
            align: "start" as const,
        },
    },
    {
        element: "[data-tour='marketplace-link']",
        popover: {
            title: "Lab Marketplace",
            description: "Browse and book virtual labs. Filter by duration, type, and price.",
            side: "right" as const,
            align: "start" as const,
        },
    },
    {
        element: "[data-tour='notifications']",
        popover: {
            title: "Notifications",
            description: "Get real-time updates on your lab orders, ticket replies, and system alerts here.",
            side: "bottom" as const,
            align: "end" as const,
        },
    },
    {
        element: "[data-tour='theme-toggle']",
        popover: {
            title: "Theme Toggle",
            description: "Switch between dark and light mode to suit your preference.",
            side: "bottom" as const,
            align: "end" as const,
        },
    },
    {
        element: "[data-tour='user-avatar']",
        popover: {
            title: "Your Profile",
            description: "View your account details and manage your subscription from here.",
            side: "bottom" as const,
            align: "end" as const,
        },
    },
];

export function OnboardingTour() {
    useEffect(() => {
        const done = localStorage.getItem(TOUR_KEY);
        if (done) return;

        const t = setTimeout(() => {
            const driverObj = driver({
                showProgress: true,
                animate: true,
                overlayOpacity: 0.6,
                nextBtnText: "Next →",
                prevBtnText: "← Back",
                doneBtnText: "Finish",
                onDestroyStarted: () => {
                    localStorage.setItem(TOUR_KEY, "1");
                    driverObj.destroy();
                },
                steps: STEPS,
            });
            driverObj.drive();
        }, 1500);

        return () => clearTimeout(t);
    }, []);

    return null;
}

/** Button to manually re-trigger the tour */
export function RestartTourButton() {
    const restart = () => {
        localStorage.removeItem(TOUR_KEY);
        window.location.reload();
    };
    return (
        <button
            onClick={restart}
            className="text-xs text-blue-400 hover:text-blue-300 underline transition"
        >
            Restart tour
        </button>
    );
}
