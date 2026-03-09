"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useAuth } from "@/lib/hooks/useAuth";
import { Eye, EyeOff, Loader2, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { AxiosError } from "axios";
import Link from "next/link";

const staffLoginSchema = z.object({
    email: z.string().email("Invalid email address"),
    password: z.string().min(8, "Password must be at least 8 characters"),
});

type StaffLoginFormValues = z.infer<typeof staffLoginSchema>;

export default function StaffLoginPage() {
    const { loginStaff, isStaffLoading, isStaffError, staffError } = useAuth();
    const [showPassword, setShowPassword] = useState(false);

    const { register, handleSubmit, formState: { errors } } = useForm<StaffLoginFormValues>({
        resolver: zodResolver(staffLoginSchema),
    });

    const onSubmit = (data: StaffLoginFormValues) => {
        loginStaff(data);
    };

    const errorMessage =
        (staffError as AxiosError<{ detail?: string; message?: string }> | null)?.response?.data?.detail ||
        (staffError as AxiosError<{ detail?: string; message?: string }> | null)?.response?.data?.message ||
        "Staff authentication failed. Please verify your credentials.";

    return (
        <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4">
            <div className="w-full max-w-md space-y-8 glass-card border-slate-800 p-10 rounded-2xl shadow-2xl animate-in fade-in zoom-in duration-500">
                <div className="text-center space-y-3">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-primary/40 bg-primary/10">
                        <ShieldCheck className="text-primary" size={24} />
                    </div>
                    <h1 className="text-3xl font-bold tracking-tight text-white">Staff Console Sign In</h1>
                    <p className="text-slate-400 text-sm">Use your support/admin account to access operations queue and monitoring tools.</p>
                </div>

                <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
                    <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider ml-1">Staff Email</label>
                        <input
                            {...register("email")}
                            type="email"
                            className="w-full bg-slate-900 border border-slate-800 rounded-xl py-3 px-4 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all"
                            placeholder="support@company.com"
                        />
                        {errors.email && <p className="text-rose-500 text-xs mt-1 ml-1">{errors.email.message}</p>}
                    </div>

                    <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider ml-1">Password</label>
                        <div className="relative">
                            <input
                                {...register("password")}
                                type={showPassword ? "text" : "password"}
                                className="w-full bg-slate-900 border border-slate-800 rounded-xl py-3 px-4 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all pr-12"
                                placeholder="••••••••"
                            />
                            <button
                                type="button"
                                onClick={() => setShowPassword(!showPassword)}
                                className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 transition-colors"
                            >
                                {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                            </button>
                        </div>
                        {errors.password && <p className="text-rose-500 text-xs mt-1 ml-1">{errors.password.message}</p>}
                    </div>

                    {isStaffError && (
                        <div className="bg-rose-500/10 border border-rose-500/50 p-3 rounded-lg text-rose-500 text-xs">
                            <span className="font-bold">Error:</span> {errorMessage}
                        </div>
                    )}

                    <button
                        type="submit"
                        disabled={isStaffLoading}
                        className="w-full bg-primary text-primary-foreground font-bold py-3 rounded-xl hover:opacity-90 active:scale-[0.98] transition-all flex items-center justify-center gap-2 glow-primary shadow-lg"
                    >
                        {isStaffLoading && <Loader2 size={18} className="animate-spin" />}
                        {isStaffLoading ? "Signing in..." : "Sign in to Staff Console"}
                    </button>
                </form>

                <p className="text-center text-slate-500 text-xs">
                    Customer account?{" "}
                    <Link href="/auth/login" className="text-primary hover:underline">
                        Use customer login
                    </Link>
                </p>
            </div>
        </div>
    );
}
