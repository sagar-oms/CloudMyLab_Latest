"use client";

import { useMutation } from "@tanstack/react-query";
import { AxiosError } from "axios";
import api from "@/lib/api";

export interface RegisterPayload {
    email: string;
    password: string;
    first_name: string;
    last_name: string;
    phone?: string;
}

interface RegisterResponse {
    user_id: string;
    message: string;
}

interface RegisterErrorBody {
    detail?: string;
    message?: string;
    [key: string]: unknown;
}

export function useRegister() {
    const registerMutation = useMutation({
        mutationFn: async (payload: RegisterPayload): Promise<RegisterResponse> => {
            const response = await api.post<RegisterResponse>("/api/v1/auth/register", payload);
            return response.data;
        },
    });

    return {
        register: registerMutation.mutate,
        isLoading: registerMutation.isPending,
        isError: registerMutation.isError,
        isSuccess: registerMutation.isSuccess,
        data: registerMutation.data,
        error: registerMutation.error as AxiosError<RegisterErrorBody> | null,
    };
}
