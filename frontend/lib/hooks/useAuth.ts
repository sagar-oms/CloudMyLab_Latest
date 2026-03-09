"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import api from "../api";
import { useRouter } from "next/navigation";
import { AxiosError } from "axios";
import { AuthUser, isStaffRole } from "@/lib/types";

interface LoginCredentials {
    email: string;
    password: string;
}

interface LoginResponse {
    access_token: string;
    user: AuthUser;
}

interface ApiErrorBody {
    detail?: string;
    message?: string;
}

export function useAuth() {
    const router = useRouter();
    const queryClient = useQueryClient();

    const onLoginSuccess = (data: LoginResponse) => {
        localStorage.setItem("access_token", data.access_token);
        localStorage.setItem("user", JSON.stringify(data.user));

        if (isStaffRole(data.user.role)) {
            router.push("/admin/queue");
        } else {
            router.push("/dashboard");
        }

        queryClient.setQueryData(["user"], data.user);
    };

    const customerLoginMutation = useMutation({
        mutationFn: async (credentials: LoginCredentials): Promise<LoginResponse> => {
            const response = await api.post<LoginResponse>("/api/v1/auth/login", credentials);
            return response.data;
        },
        onSuccess: onLoginSuccess,
    });

    const staffLoginMutation = useMutation({
        mutationFn: async (credentials: LoginCredentials): Promise<LoginResponse> => {
            const response = await api.post<LoginResponse>("/api/v1/auth/staff-login", credentials);
            return response.data;
        },
        onSuccess: onLoginSuccess,
    });

    const logout = async () => {
        try {
            await api.post("/api/v1/auth/logout");
        } catch {
            // Clear local auth state even if backend logout fails.
        }
        localStorage.removeItem("access_token");
        localStorage.removeItem("user");
        queryClient.removeQueries({ queryKey: ["user"] });
        router.push("/auth/login");
    };

    return {
        loginCustomer: customerLoginMutation.mutate,
        isCustomerLoading: customerLoginMutation.isPending,
        isCustomerError: customerLoginMutation.isError,
        customerError: customerLoginMutation.error as AxiosError<ApiErrorBody> | null,
        loginStaff: staffLoginMutation.mutate,
        isStaffLoading: staffLoginMutation.isPending,
        isStaffError: staffLoginMutation.isError,
        staffError: staffLoginMutation.error as AxiosError<ApiErrorBody> | null,
        logout,
    };
}
