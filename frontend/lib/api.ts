import axios from "axios";
import { AuthUser } from "@/lib/types";

function resolveApiBaseUrl(): string {
    const envUrl = process.env.NEXT_PUBLIC_API_URL;

    if (typeof window === "undefined") {
        return envUrl || "http://localhost:8000";
    }

    if (!envUrl) {
        return `${window.location.protocol}//${window.location.hostname}:8000`;
    }

    try {
        const parsed = new URL(envUrl);
        if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
            parsed.hostname = window.location.hostname;
            return parsed.toString().replace(/\/$/, "");
        }
        return envUrl;
    } catch {
        return envUrl;
    }
}

const api = axios.create({
    baseURL: resolveApiBaseUrl(),
    headers: {
        "Content-Type": "application/json",
    },
    withCredentials: true,
});

const PUBLIC_API_PATTERNS: RegExp[] = [
    /^\/api\/v1\/auth\/(login|staff-login|register|verify-email|refresh|logout|forgot-password|reset-password)$/,
    /^\/api\/v1\/products$/,
    /^\/api\/v1\/products\/[^/]+$/,
    /^\/api\/v1\/products\/[^/]+\/schedule-slots$/,
    /^\/api\/v1\/integrations\/status$/,
    /^\/api\/v1\/health$/,
];

function isPublicApiPath(pathname: string): boolean {
    return PUBLIC_API_PATTERNS.some((pattern) => pattern.test(pathname));
}

function shouldAttachAuthHeader(url: string | undefined, baseURL: string | undefined): boolean {
    if (!url) {
        return true;
    }

    try {
        const resolved = new URL(url, baseURL || "http://localhost");
        return !isPublicApiPath(resolved.pathname);
    } catch {
        return !isPublicApiPath(url);
    }
}

api.interceptors.request.use((config) => {
    const token = typeof window !== "undefined" ? localStorage.getItem("access_token") : null;
    const shouldAttach = shouldAttachAuthHeader(config.url, config.baseURL);

    if (token && shouldAttach) {
        config.headers.Authorization = `Bearer ${token}`;
    } else if (config.headers?.Authorization) {
        delete config.headers.Authorization;
    }
    return config;
});

api.interceptors.response.use(
    (response) => response,
    async (error) => {
        const originalRequest = error.config as (typeof error.config & { _retry?: boolean }) | undefined;
        const status = error.response?.status;
        const errorCode = error.response?.data?.code;

        if (!originalRequest || status !== 401 || errorCode !== "token_not_valid") {
            return Promise.reject(error);
        }

        const isProtectedRequest = shouldAttachAuthHeader(originalRequest.url, originalRequest.baseURL);
        if (!isProtectedRequest || originalRequest._retry) {
            return Promise.reject(error);
        }

        originalRequest._retry = true;

        try {
            const refreshResponse = await api.post<{ access_token: string }>("/api/v1/auth/refresh");
            const freshAccessToken = refreshResponse.data?.access_token;

            if (!freshAccessToken) {
                throw new Error("Refresh returned empty access token");
            }

            if (typeof window !== "undefined") {
                localStorage.setItem("access_token", freshAccessToken);
                // Keep local session user aligned with the principal in refreshed token.
                try {
                    const profileResponse = await api.get<AuthUser>("/api/v1/profile", {
                        headers: { Authorization: `Bearer ${freshAccessToken}` },
                    });
                    localStorage.setItem("user", JSON.stringify(profileResponse.data));
                } catch {
                    // Keep refresh success even if profile sync fails transiently.
                }
            }

            originalRequest.headers = originalRequest.headers ?? {};
            originalRequest.headers.Authorization = `Bearer ${freshAccessToken}`;

            return api.request(originalRequest);
        } catch {
            if (typeof window !== "undefined") {
                localStorage.removeItem("access_token");
                localStorage.removeItem("user");
            }
            return Promise.reject(error);
        }
    }
);

export default api;
