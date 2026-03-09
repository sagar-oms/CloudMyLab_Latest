"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useAuth } from "@/lib/hooks/useAuth";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { useState } from "react";
import { AxiosError } from "axios";
import Link from "next/link";

const loginSchema = z.object({
    email: z.string().email("Invalid email address"),
    password: z.string().min(8, "Password must be at least 8 characters"),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export default function LoginPage() {
    const { loginCustomer, isCustomerLoading, isCustomerError, customerError } = useAuth();
    const [showPassword, setShowPassword] = useState(false);

    const { register, handleSubmit, watch, formState: { errors } } = useForm<LoginFormValues>({
        resolver: zodResolver(loginSchema),
    });

    const onSubmit = (data: LoginFormValues) => {
        loginCustomer(data);
    };

    const errorMessage =
        (customerError as AxiosError<{ detail?: string; message?: string }> | null)?.response?.data?.detail ||
        (customerError as AxiosError<{ detail?: string; message?: string }> | null)?.response?.data?.message ||
        "Invalid credentials. Please try again.";
    const enteredEmail = watch("email") || "";
    const isUnverifiedEmailError = errorMessage.toLowerCase().includes("email is not verified");

    return (
        <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4">
            <div className="w-full max-w-md space-y-8 glass-card border-slate-800 p-10 rounded-2xl shadow-2xl animate-in fade-in zoom-in duration-500">
                <div className="text-center space-y-2">
                    <h1 className="text-3xl font-bold tracking-tight text-white">Welcome back</h1>
                    <p className="text-slate-400 text-sm">Enter your credentials to access your labs.</p>
                </div>

                <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
                    <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider ml-1">Email Address</label>
                        <input
                            {...register("email")}
                            type="email"
                            className="w-full bg-slate-900 border border-slate-800 rounded-xl py-3 px-4 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all"
                            placeholder="name@company.com"
                        />
                        {errors.email && <p className="text-rose-500 text-xs mt-1 ml-1">{errors.email.message}</p>}
                    </div>

                    <div className="space-y-1 relative">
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

                    <div className="flex items-center justify-between px-1">
                        <label className="flex items-center gap-2 cursor-pointer group">
                            <input type="checkbox" className="w-4 h-4 rounded border-slate-800 bg-slate-900 text-primary focus:ring-primary/50" />
                            <span className="text-xs text-slate-400 group-hover:text-slate-200 transition-colors">Remember me</span>
                        </label>
                        <Link href="/auth/forgot-password" className="text-xs text-slate-400 hover:text-primary transition-colors">
                            Forgot password?
                        </Link>
                    </div>

                    {isCustomerError && (
                        <div className="bg-rose-500/10 border border-rose-500/50 p-3 rounded-lg text-rose-500 text-xs space-y-2">
                            <div className="flex items-center gap-2">
                                <span className="font-bold">Error:</span>
                                {errorMessage}
                            </div>
                            {isUnverifiedEmailError && (
                                <Link
                                    href={`/auth/verify-email?email=${encodeURIComponent(enteredEmail)}`}
                                    className="inline-block text-primary hover:underline"
                                >
                                    Verify this email
                                </Link>
                            )}
                        </div>
                    )}

                    <button
                        type="submit"
                        disabled={isCustomerLoading}
                        className="w-full bg-primary text-primary-foreground font-bold py-3 rounded-xl hover:opacity-90 active:scale-[0.98] transition-all flex items-center justify-center gap-2 glow-primary shadow-lg"
                    >
                        {isCustomerLoading && <Loader2 size={18} className="animate-spin" />}
                        {isCustomerLoading ? "Signing in..." : "Sign in to Dashboard"}
                    </button>
                </form>

                <p className="text-center text-slate-500 text-xs">
                    Don&apos;t have an account?{" "}
                    <Link href="/auth/register" className="text-primary hover:underline">
                        Register
                    </Link>
                </p>
                <p className="text-center text-slate-500 text-xs">
                    Staff member?{" "}
                    <Link href="/auth/staff-login" className="text-primary hover:underline">
                        Use staff login
                    </Link>
                </p>
            </div>
        </div>
    );
}
