"use client";

import { useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Loader2 } from "lucide-react";
import { AxiosError } from "axios";
import { useRegister } from "@/lib/hooks/useRegister";

const registerSchema = z.object({
    first_name: z.string().min(1, "First name is required"),
    last_name: z.string().min(1, "Last name is required"),
    phone: z.string().optional(),
    email: z.string().email("Invalid email address"),
    password: z.string().min(8, "Password must be at least 8 characters"),
    confirmPassword: z.string().min(8, "Confirm your password"),
}).refine((data) => data.password === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
});

type RegisterFormValues = z.infer<typeof registerSchema>;

function extractRegisterErrorMessage(error: AxiosError | null): string {
    const payload = error?.response?.data;
    if (!payload) {
        return "Registration failed. Please try again.";
    }

    if (typeof payload === "string") {
        return "Registration failed. Please try again.";
    }

    if (typeof payload !== "object") {
        return "Registration failed. Please try again.";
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

    return "Registration failed. Please try again.";
}

export default function RegisterPage() {
    const { register: submitRegister, isLoading, isError, isSuccess, data, error } = useRegister();
    const [submittedEmail, setSubmittedEmail] = useState<string>("");

    const { register, handleSubmit, formState: { errors } } = useForm<RegisterFormValues>({
        resolver: zodResolver(registerSchema),
    });

    const onSubmit = (formData: RegisterFormValues) => {
        setSubmittedEmail(formData.email);
        submitRegister({
            first_name: formData.first_name,
            last_name: formData.last_name,
            phone: formData.phone || "",
            email: formData.email,
            password: formData.password,
        });
    };

    const errorMessage = extractRegisterErrorMessage(error as AxiosError | null);

    return (
        <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-8">
            <div className="w-full max-w-xl space-y-8 glass-card border-slate-800 p-10 rounded-2xl shadow-2xl">
                <div className="text-center space-y-2">
                    <h1 className="text-3xl font-bold tracking-tight text-white">Create your account</h1>
                    <p className="text-slate-400 text-sm">Register as a customer to book and manage lab sessions.</p>
                </div>

                {isSuccess ? (
                    <div className="space-y-4">
                        <div className="bg-emerald-500/10 border border-emerald-500/40 rounded-xl p-4 text-sm text-emerald-300">
                            <p className="font-semibold">Registration successful.</p>
                            <p className="mt-1">{data?.message || "Verification email sent."}</p>
                            <p className="mt-1 text-emerald-400/90">{submittedEmail}</p>
                        </div>
                        <div className="flex justify-between items-center text-sm">
                            <span className="text-slate-400">After verification, continue to login.</span>
                            <div className="flex items-center gap-4">
                                <Link
                                    href={`/auth/verify-email?email=${encodeURIComponent(submittedEmail)}`}
                                    className="text-primary hover:underline font-semibold"
                                >
                                    Verify email
                                </Link>
                                <Link href="/auth/login" className="text-primary hover:underline font-semibold">
                                    Go to login
                                </Link>
                            </div>
                        </div>
                    </div>
                ) : (
                    <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="space-y-1">
                                <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider ml-1">First Name</label>
                                <input
                                    {...register("first_name")}
                                    type="text"
                                    className="w-full bg-slate-900 border border-slate-800 rounded-xl py-3 px-4 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all"
                                    placeholder="John"
                                />
                                {errors.first_name && <p className="text-rose-500 text-xs mt-1 ml-1">{errors.first_name.message}</p>}
                            </div>
                            <div className="space-y-1">
                                <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider ml-1">Last Name</label>
                                <input
                                    {...register("last_name")}
                                    type="text"
                                    className="w-full bg-slate-900 border border-slate-800 rounded-xl py-3 px-4 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all"
                                    placeholder="Doe"
                                />
                                {errors.last_name && <p className="text-rose-500 text-xs mt-1 ml-1">{errors.last_name.message}</p>}
                            </div>
                        </div>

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
                            <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider ml-1">Phone (Optional)</label>
                            <input
                                {...register("phone")}
                                type="text"
                                className="w-full bg-slate-900 border border-slate-800 rounded-xl py-3 px-4 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all"
                                placeholder="+1 555 123 4567"
                            />
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="space-y-1">
                                <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider ml-1">Password</label>
                                <input
                                    {...register("password")}
                                    type="password"
                                    className="w-full bg-slate-900 border border-slate-800 rounded-xl py-3 px-4 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all"
                                    placeholder="At least 8 characters"
                                />
                                {errors.password && <p className="text-rose-500 text-xs mt-1 ml-1">{errors.password.message}</p>}
                            </div>
                            <div className="space-y-1">
                                <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider ml-1">Confirm Password</label>
                                <input
                                    {...register("confirmPassword")}
                                    type="password"
                                    className="w-full bg-slate-900 border border-slate-800 rounded-xl py-3 px-4 text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all"
                                    placeholder="Repeat password"
                                />
                                {errors.confirmPassword && <p className="text-rose-500 text-xs mt-1 ml-1">{errors.confirmPassword.message}</p>}
                            </div>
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
                            {isLoading ? "Creating account..." : "Create account"}
                        </button>
                    </form>
                )}

                <p className="text-center text-slate-500 text-xs">
                    Already have an account?{" "}
                    <Link href="/auth/login" className="text-primary hover:underline">
                        Sign in
                    </Link>
                </p>
            </div>
        </div>
    );
}
