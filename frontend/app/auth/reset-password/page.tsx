"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import api from "@/lib/api";

const resetPasswordSchema = z.object({
    new_password: z.string().min(8, "Password must be at least 8 characters"),
    confirm_new_password: z.string().min(8, "Password must be at least 8 characters"),
}).refine((data) => data.new_password === data.confirm_new_password, {
    message: "Passwords do not match",
    path: ["confirm_new_password"],
});

type ResetPasswordFormValues = z.infer<typeof resetPasswordSchema>;

function ResetPasswordForm() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const email = searchParams.get("email") ?? "";
    const token = searchParams.get("token") ?? "";

    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string>("");
    const [success, setSuccess] = useState(false);

    const { register, handleSubmit, formState: { errors } } = useForm<ResetPasswordFormValues>({
        resolver: zodResolver(resetPasswordSchema),
    });

    const onSubmit = async (data: ResetPasswordFormValues) => {
        if (!email || !token) {
            setError("Invalid reset link. Please request a new one.");
            return;
        }
        setIsLoading(true);
        setError("");
        try {
            await api.post("/api/v1/auth/reset-password", {
                email,
                token,
                new_password: data.new_password,
                confirm_new_password: data.confirm_new_password,
            });
            setSuccess(true);
            setTimeout(() => router.push("/auth/login"), 3000);
        } catch (err: unknown) {
            const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
            if (detail) {
                setError(detail);
            } else {
                setError("Something went wrong. Please try again.");
            }
        } finally {
            setIsLoading(false);
        }
    };

    if (!email || !token) {
        return (
            <div className="bg-rose-500/10 border border-rose-500/40 rounded-xl p-4 text-sm text-rose-200">
                <p className="font-semibold">Invalid reset link</p>
                <p className="mt-1">This link is missing required parameters. Please request a new password reset.</p>
            </div>
        );
    }

    return (
        <>
            {success ? (
                <div className="bg-emerald-500/10 border border-emerald-500/40 rounded-xl p-4 text-sm text-emerald-200">
                    <p className="font-semibold">Password reset successfully!</p>
                    <p className="mt-1">Redirecting you to sign in...</p>
                </div>
            ) : (
                <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
                    <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider ml-1">New Password</label>
                        <input
                            {...register("new_password")}
                            type="password"
                            className="w-full bg-slate-900 border border-slate-800 rounded-xl py-3 px-4 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all"
                            placeholder="Min. 8 characters"
                        />
                        {errors.new_password && <p className="text-rose-500 text-xs mt-1 ml-1">{errors.new_password.message}</p>}
                    </div>

                    <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider ml-1">Confirm New Password</label>
                        <input
                            {...register("confirm_new_password")}
                            type="password"
                            className="w-full bg-slate-900 border border-slate-800 rounded-xl py-3 px-4 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all"
                            placeholder="Repeat new password"
                        />
                        {errors.confirm_new_password && <p className="text-rose-500 text-xs mt-1 ml-1">{errors.confirm_new_password.message}</p>}
                    </div>

                    {error && <p className="text-rose-500 text-sm">{error}</p>}

                    <button
                        type="submit"
                        disabled={isLoading}
                        className="w-full bg-primary text-primary-foreground font-bold py-3 rounded-xl hover:opacity-90 active:scale-[0.98] transition-all glow-primary shadow-lg disabled:opacity-60"
                    >
                        {isLoading ? "Resetting..." : "Reset Password"}
                    </button>
                </form>
            )}
        </>
    );
}

export default function ResetPasswordPage() {
    return (
        <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-8">
            <div className="w-full max-w-md space-y-8 glass-card border-slate-800 p-10 rounded-2xl shadow-2xl">
                <div className="text-center space-y-2">
                    <h1 className="text-3xl font-bold tracking-tight text-white">Reset password</h1>
                    <p className="text-slate-400 text-sm">Choose a new password for your account.</p>
                </div>

                <Suspense fallback={<p className="text-slate-400 text-sm text-center">Loading...</p>}>
                    <ResetPasswordForm />
                </Suspense>

                <p className="text-center text-slate-500 text-xs">
                    Return to{" "}
                    <Link href="/auth/login" className="text-primary hover:underline">
                        sign in
                    </Link>
                </p>
            </div>
        </div>
    );
}
