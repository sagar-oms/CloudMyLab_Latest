import { redirect } from "next/navigation";

export default function VerifyEmailAliasPage({
    searchParams,
}: {
    searchParams: { email?: string; token?: string };
}) {
    const query = new URLSearchParams();
    if (typeof searchParams.email === "string" && searchParams.email) {
        query.set("email", searchParams.email);
    }
    if (typeof searchParams.token === "string" && searchParams.token) {
        query.set("token", searchParams.token);
    }

    const suffix = query.toString();
    redirect(suffix ? `/auth/verify-email?${suffix}` : "/auth/verify-email");
}
