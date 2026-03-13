"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/lib/hooks/useTheme";

export function ThemeToggle() {
    const { theme, toggle } = useTheme();

    return (
        <button
            type="button"
            onClick={toggle}
            aria-label="Toggle theme"
            className="relative rounded-full p-2 text-slate-300 transition hover:bg-[#101f3c] hover:text-white dark:text-slate-300 dark:hover:bg-[#101f3c] light:text-slate-600 light:hover:bg-slate-200 light:hover:text-slate-900"
        >
            {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
        </button>
    );
}
