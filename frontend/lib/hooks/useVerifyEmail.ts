"use client";

import { useMutation } from "@tanstack/react-query";
import { AxiosError } from "axios";
import api from "@/lib/api";

interface VerifyEmailPayload {
    email: string;
    token: string;
}

interface VerifyEmailResponse {
    message: string;
}

interface VerifyEmailErrorBody {
    detail?: string;
    message?: string;
    [key: string]: unknown;
}

export function useVerifyEmail() {
    const verifyMutation = useMutation({
        mutationFn: async (payload: VerifyEmailPayload): Promise<VerifyEmailResponse> => {
            const response = await api.post<VerifyEmailResponse>("/api/v1/auth/verify-email", payload);
            return response.data;
        },
    });

    return {
        verifyEmail: verifyMutation.mutate,
        isLoading: verifyMutation.isPending,
        isError: verifyMutation.isError,
        isSuccess: verifyMutation.isSuccess,
        data: verifyMutation.data,
        error: verifyMutation.error as AxiosError<VerifyEmailErrorBody> | null,
    };
}
