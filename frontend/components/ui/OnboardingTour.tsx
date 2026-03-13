"use client";

import { useEffect } from "react";

const TOUR_KEY = "cloudmylab_tour_done";

export function OnboardingTour() {
    useEffect(() => {
        const done = localStorage.getItem(TOUR_KEY);
        if (done) return;

        let driverInstance: { drive: () => void; destroy: () => void } | null = null;

        const initTour = async () => {
            const { driver } = await import("driver.js");
            await import("driver.js/dist/driver.css");

            driverInstance = driver({
                showProgress: true,
                animate: true,
                overlayOpacity: 0.6,
                nextBtnText: "Next →",
                prevBtnText: "← Back",
                doneBtnText: "Finish",
                onDestroyStarted: () => {
                    localStorage.setItem(TOUR_KEY, "1");
                    driverInstance?.destroy();
                },
                steps: [
                    {
                        element: "[data-tour='sidebar']",
                        popover: {
                            title: "Navigation Sidebar",
                            description: "Use the sidebar to navigate between Dashboard, Marketplace, Orders, Support, and Settings.",
                            side: "right",
                            align: "start",
                        },
                    },
                    {
                        element: "[data-tour='marketplace-link']",
                        popover: {
                            title: "Lab Marketplace",
                            description: "Browse and book virtual labs. Filter by duration, type, and price.",
                            side: "right",
                            align: "start",
                        },
                    },
                    {
                        element: "[data-tour='notifications']",
                        popover: {
                            title: "Notifications",
                            description: "Get real-time updates on your lab orders, ticket replies, and system alerts here.",
                            side: "bottom",
                            align: "end",
                        },
                    },
                    {
                        element: "[data-tour='theme-toggle']",
                        popover: {
                            title: "Theme Toggle",
                            description: "Switch between dark and light mode to suit your preference.",
                            side: "bottom",
                            align: "end",
                        },
                    },
                    {
                        element: "[data-tour='user-avatar']",
                        popover: {
                            title: "Your Profile",
                            description: "View your account details and manage your subscription from here.",
                            side: "bottom",
                            align: "end",
                        },
                    },
                ],
            });

            setTimeout(() => driverInstance?.drive(), 800);
        };

        const t = setTimeout(() => { void initTour(); }, 1200);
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
