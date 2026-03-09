"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Loader2 } from "lucide-react";
import { AxiosError } from "axios";
import { useVerifyEmail } from "@/lib/hooks/useVerifyEmail";

const verifySchema = z.object({
    email: z.string().email("Invalid email address"),
    token: z.string().min(1, "Verification token is required"),
});

type VerifyFormValues = z.infer<typeof verifySchema>;

function extractVerifyErrorMessage(error: AxiosError | null): string {
    const payload = error?.response?.data;
    if (!payload || typeof payload !== "object") {
        return "Verification failed. Check your token and try again.";
    }

    const data = payload as Record<string, unknown>;
    if (typeof data.detail === "string" && data.detail.trim()) {
        return data.detail;
    }
    if (typeof data.message === "string" && data.message.trim()) {
        return data.message;
    }

    const fieldError = Object.values(data).find((value) => {
        if (Array.isArray(value) && value.length > 0) {
            return typeof value[0] === "string";
        }
        return typeof value === "string";
    });

    if (typeof fieldError === "string" && fieldError.trim()) {
        return fieldError;
    }
    if (Array.isArray(fieldError) && typeof fieldError[0] === "string") {
        return fieldError[0];
    }

    return "Verification failed. Check your token and try again.";
}

export default function VerifyEmailClient() {
    const searchParams = useSearchParams();
    const autoSubmitted = useRef(false);
    const { verifyEmail, isLoading, isError, isSuccess, data, error } = useVerifyEmail();

    const { register, handleSubmit, setValue, formState: { errors } } = useForm<VerifyFormValues>({
        resolver: zodResolver(verifySchema),
    });

    useEffect(() => {
        const email = searchParams.get("email") || "";
        const token = searchParams.get("token") || "";

        if (email) {
            setValue("email", email);
        }
        if (token) {
            setValue("token", token);
        }

        if (email && token && !autoSubmitted.current) {
            autoSubmitted.current = true;
            verifyEmail({ email, token });
        }
    }, [searchParams, setValue, verifyEmail]);

    const onSubmit = (formData: VerifyFormValues) => {
        verifyEmail(formData);
    };

    const errorMessage = extractVerifyErrorMessage(error as AxiosError | null);

    return (
        <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-8">
            <div className="w-full max-w-md space-y-8 glass-card border-slate-800 p-10 rounded-2xl shadow-2xl">
                <div className="text-center space-y-2">
                    <h1 className="text-3xl font-bold tracking-tight text-white">Verify your email</h1>
                    <p className="text-slate-400 text-sm">Enter the token sent during registration.</p>
                </div>

                {isSuccess ? (
                    <div className="space-y-4">
                        <div className="bg-emerald-500/10 border border-emerald-500/40 rounded-xl p-4 text-sm text-emerald-300">
                            <p className="font-semibold">Verification successful.</p>
                            <p className="mt-1">{data?.message || "Email verified."}</p>
                        </div>
                        <Link href="/auth/login" className="block text-center text-primary hover:underline font-semibold text-sm">
                            Continue to sign in
                        </Link>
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

                        <div className="space-y-1">
                            <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider ml-1">Verification Token</label>
                            <input
                                {...register("token")}
                                type="text"
                                className="w-full bg-slate-900 border border-slate-800 rounded-xl py-3 px-4 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all font-mono text-sm"
                                placeholder="Paste token"
                            />
                            {errors.token && <p className="text-rose-500 text-xs mt-1 ml-1">{errors.token.message}</p>}
                        </div>

                        {isError && (
                            <div className="bg-rose-500/10 border border-rose-500/50 p-3 rounded-lg text-rose-500 text-xs">
                                {errorMessage}
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={isLoading}
                            className="w-full bg-primary text-primary-foreground font-bold py-3 rounded-xl hover:opacity-90 active:scale-[0.98] transition-all flex items-center justify-center gap-2 glow-primary shadow-lg"
                        >
                            {isLoading && <Loader2 size={18} className="animate-spin" />}
                            {isLoading ? "Verifying..." : "Verify email"}
                        </button>
                    </form>
                )}

                <p className="text-center text-slate-500 text-xs">
                    Back to{" "}
                    <Link href="/auth/login" className="text-primary hover:underline">
                        sign in
                    </Link>
                </p>
            </div>
        </div>
    );
}
