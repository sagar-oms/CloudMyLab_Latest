"use client";

import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";

const forgotPasswordSchema = z.object({
    email: z.string().email("Invalid email address"),
});

type ForgotPasswordFormValues = z.infer<typeof forgotPasswordSchema>;

export default function ForgotPasswordPage() {
    const [submittedEmail, setSubmittedEmail] = useState<string>("");
    const [submitted, setSubmitted] = useState(false);

    const { register, handleSubmit, formState: { errors } } = useForm<ForgotPasswordFormValues>({
        resolver: zodResolver(forgotPasswordSchema),
    });

    const onSubmit = (data: ForgotPasswordFormValues) => {
        setSubmittedEmail(data.email);
        setSubmitted(true);
    };

    return (
        <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-8">
            <div className="w-full max-w-md space-y-8 glass-card border-slate-800 p-10 rounded-2xl shadow-2xl">
                <div className="text-center space-y-2">
                    <h1 className="text-3xl font-bold tracking-tight text-white">Forgot password</h1>
                    <p className="text-slate-400 text-sm">Submit your account email for recovery guidance.</p>
                </div>

                {submitted ? (
                    <div className="space-y-4">
                        <div className="bg-amber-500/10 border border-amber-500/40 rounded-xl p-4 text-sm text-amber-200">
                            <p className="font-semibold">Password reset is not enabled yet.</p>
                            <p className="mt-1">
                                No reset endpoint is available in the current backend contract.
                            </p>
                            <p className="mt-1">
                                Submitted email: <span className="font-semibold">{submittedEmail}</span>
                            </p>
                        </div>
                        <p className="text-xs text-slate-400">
                            Please contact support to reset access until `/api/v1/auth/forgot-password` is implemented.
                        </p>
                    </div>
                ) : (
                    <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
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

                        <button
                            type="submit"
                            className="w-full bg-primary text-primary-foreground font-bold py-3 rounded-xl hover:opacity-90 active:scale-[0.98] transition-all glow-primary shadow-lg"
                        >
                            Continue
                        </button>
                    </form>
                )}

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
