"use client";

import { useEffect, useState } from "react";

interface SLATimerProps {
    slaDeadline: Date | null;
    slaStatus: "ok" | "warning" | "breached";
}

export function SLATimer({ slaDeadline, slaStatus }: SLATimerProps) {
    const [timeLeft, setTimeLeft] = useState("");

    useEffect(() => {
        if (!slaDeadline) return;
        const update = () => {
            const diff = new Date(slaDeadline).getTime() - Date.now();
            if (diff < 0) {
                setTimeLeft("SLA BREACHED");
                return;
            }
            const hours = Math.floor(diff / 3600000);
            const mins = Math.floor((diff % 3600000) / 60000);
            setTimeLeft(`${hours}h ${mins}m`);
        };
        update();
        const interval = setInterval(update, 60000);
        return () => clearInterval(interval);
    }, [slaDeadline]);

    const color = slaStatus === "breached" ? "text-red-400" : 
                  slaStatus === "warning" ? "text-yellow-400" : "text-green-400";

    return <span className={`font-mono ${color}`}>{timeLeft}</span>;
}
