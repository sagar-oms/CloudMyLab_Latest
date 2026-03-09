import { Suspense } from "react";
import VerifyEmailClient from "./VerifyEmailClient";

export default function VerifyEmailPage() {
    return (
        <Suspense
            fallback={
                <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-300">
                    Loading verification form...
                </div>
            }
        >
            <VerifyEmailClient />
        </Suspense>
    );
}
