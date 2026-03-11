"use client";

import Link from "next/link";
import { FormEvent, useMemo, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
    CloudUpload,
    Info,
    LoaderCircle,
    Plus,
    SendHorizonal,
    Users,
} from "lucide-react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import api from "@/lib/api";
import { extractApiErrorMessage } from "@/lib/marketplace";
import { cn } from "@/lib/utils";

interface SupportMessage {
    id: string;
    body: string;
}

interface SupportTicketResponse {
    id: string;
    subject: string;
    category: string;
    status: string;
    messages: SupportMessage[];
}

interface AttachmentFilePayload {
    name: string;
    size_bytes: number;
    mime_type: string;
}

interface CustomLabRequestPayload {
    lab_objective: string;
    estimated_node_count: number;
    specific_technologies: string[];
    team_size?: number;
    estimated_duration: string;
    additional_requirements: string;
    attachment_files: AttachmentFilePayload[];
}

const OBJECTIVE_OPTIONS = [
    "Certification (CCIE, JNCIE, etc.)",
    "Enterprise Network Validation",
    "Security and Firewall Lab",
    "MSP Multi-Tenant Architecture",
    "Custom Proof of Concept",
];

const DURATION_OPTIONS = ["2 weeks", "1 month", "2 months", "3+ months"];

const TECHNOLOGY_OPTIONS = ["Cisco", "Juniper", "Arista", "Palo Alto", "Fortinet", "Nokia", "VMware", "Linux"];

function prettyFileSize(bytes: number): string {
    if (bytes < 1024) {
        return `${bytes} B`;
    }
    if (bytes < 1024 * 1024) {
        return `${(bytes / 1024).toFixed(1)} KB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function CustomLabRequestPage() {
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const [labObjective, setLabObjective] = useState(OBJECTIVE_OPTIONS[0]);
    const [estimatedNodeCount, setEstimatedNodeCount] = useState(15);
    const [selectedTechnologies, setSelectedTechnologies] = useState<string[]>(["Cisco"]);
    const [teamSizeInput, setTeamSizeInput] = useState("");
    const [estimatedDuration, setEstimatedDuration] = useState(DURATION_OPTIONS[1]);
    const [additionalRequirements, setAdditionalRequirements] = useState("");
    const [attachmentFiles, setAttachmentFiles] = useState<File[]>([]);
    const [successTicketId, setSuccessTicketId] = useState<string | null>(null);
    const [validationError, setValidationError] = useState<string | null>(null);

    const submitMutation = useMutation({
        mutationFn: async (payload: CustomLabRequestPayload) => {
            const response = await api.post<SupportTicketResponse>("/api/v1/support/custom-lab-requests", payload);
            return response.data;
        },
        onSuccess: (data) => {
            setSuccessTicketId(data.id);
            setValidationError(null);
        },
        onError: (error) => {
            setValidationError(extractApiErrorMessage(error));
            setSuccessTicketId(null);
        },
    });

    const selectedTechSet = useMemo(() => new Set(selectedTechnologies), [selectedTechnologies]);
    const canSubmit = selectedTechnologies.length > 0 && !submitMutation.isPending;

    function toggleTechnology(name: string): void {
        setSelectedTechnologies((current) => {
            if (current.includes(name)) {
                return current.filter((entry) => entry !== name);
            }
            return [...current, name];
        });
    }

    function onAttachmentPicked(fileList: FileList | null): void {
        if (!fileList || fileList.length === 0) {
            return;
        }
        const files = Array.from(fileList);
        setAttachmentFiles((current) => [...current, ...files].slice(0, 5));
    }

    function removeAttachment(name: string): void {
        setAttachmentFiles((current) => current.filter((file) => file.name !== name));
    }

    async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
        event.preventDefault();
        setValidationError(null);
        setSuccessTicketId(null);

        if (selectedTechnologies.length === 0) {
            setValidationError("Select at least one technology vendor.");
            return;
        }

        const parsedTeamSize = Number.parseInt(teamSizeInput, 10);
        const payload: CustomLabRequestPayload = {
            lab_objective: labObjective,
            estimated_node_count: estimatedNodeCount,
            specific_technologies: selectedTechnologies,
            estimated_duration: estimatedDuration,
            additional_requirements: additionalRequirements.trim(),
            attachment_files: attachmentFiles.map((file) => ({
                name: file.name,
                size_bytes: file.size,
                mime_type: file.type || "application/octet-stream",
            })),
        };

        if (!Number.isNaN(parsedTeamSize) && parsedTeamSize > 0) {
            payload.team_size = parsedTeamSize;
        }

        try {
            await submitMutation.mutateAsync(payload);
        } catch {
            // Surface handled via mutation onError and validationError banner.
        }
    }

    return (
        <DashboardLayout role="CUSTOMER">
            <div className="mx-auto w-full max-w-[960px] space-y-6 pb-8">
                <section className="rounded-[28px] border border-[#1d335d] bg-[radial-gradient(circle_at_top,rgba(34,95,255,0.18),transparent_45%),#081327] px-6 py-8 text-center sm:px-10">
                    <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#70a6ff]">Custom Engineering</p>
                    <h1 className="mt-3 text-5xl font-semibold tracking-tight text-white">Request a Custom Lab</h1>
                    <p className="mx-auto mt-3 max-w-2xl text-lg text-slate-300">
                        Share your topology goals and constraints. Our support engineering team receives this request directly
                        with your customer profile and responds with next steps.
                    </p>
                </section>

                <form
                    onSubmit={(event) => {
                        void handleSubmit(event);
                    }}
                    className="rounded-[30px] border border-[#203864] bg-[#091734] p-6 shadow-[0_35px_120px_-65px_rgba(38,108,255,0.8)] sm:p-7"
                >
                    <div className="space-y-6">
                        <div className="space-y-2">
                            <label className="text-sm font-semibold text-slate-200">Lab Objective</label>
                            <select
                                value={labObjective}
                                onChange={(event) => setLabObjective(event.target.value)}
                                className="h-12 w-full rounded-xl border border-[#2b4573] bg-[#132544] px-4 text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#3d7bff]/60"
                            >
                                {OBJECTIVE_OPTIONS.map((option) => (
                                    <option key={option} value={option}>{option}</option>
                                ))}
                            </select>
                        </div>

                        <div className="space-y-2">
                            <div className="flex items-center justify-between gap-3">
                                <label className="text-sm font-semibold text-slate-200">Estimated Node Count</label>
                                <p className="text-sm font-semibold text-[#73adff]">{estimatedNodeCount} nodes</p>
                            </div>
                            <input
                                type="range"
                                min={1}
                                max={120}
                                value={estimatedNodeCount}
                                onChange={(event) => setEstimatedNodeCount(Number.parseInt(event.target.value, 10))}
                                className="h-2 w-full cursor-pointer appearance-none rounded-full bg-[#1f335d] accent-[#3470ff]"
                            />
                            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.15em] text-slate-500">
                                <span>Starter (1)</span>
                                <span>Enterprise (120)</span>
                            </div>
                        </div>

                        <div className="space-y-2">
                            <label className="text-sm font-semibold text-slate-200">Specific Technologies Needed</label>
                            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                                {TECHNOLOGY_OPTIONS.map((technology) => {
                                    const active = selectedTechSet.has(technology);
                                    return (
                                        <button
                                            key={technology}
                                            type="button"
                                            onClick={() => toggleTechnology(technology)}
                                            className={cn(
                                                "rounded-xl border px-3 py-2.5 text-sm font-semibold transition",
                                                active
                                                    ? "border-[#3f7eff] bg-[#1a3360] text-[#c6dbff]"
                                                    : "border-[#2d4676] bg-[#102142] text-slate-300 hover:border-[#3d629d]"
                                            )}
                                        >
                                            {technology}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-2">
                                <label className="text-sm font-semibold text-slate-200">Team Size</label>
                                <div className="relative">
                                    <Users className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={16} />
                                    <input
                                        value={teamSizeInput}
                                        onChange={(event) => setTeamSizeInput(event.target.value)}
                                        placeholder="e.g. 5"
                                        inputMode="numeric"
                                        className="h-12 w-full rounded-xl border border-[#2b4573] bg-[#132544] pl-10 pr-4 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#3d7bff]/60"
                                    />
                                </div>
                            </div>
                            <div className="space-y-2">
                                <label className="text-sm font-semibold text-slate-200">Estimated Duration</label>
                                <select
                                    value={estimatedDuration}
                                    onChange={(event) => setEstimatedDuration(event.target.value)}
                                    className="h-12 w-full rounded-xl border border-[#2b4573] bg-[#132544] px-4 text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#3d7bff]/60"
                                >
                                    {DURATION_OPTIONS.map((option) => (
                                        <option key={option} value={option}>{option}</option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        <div className="space-y-2">
                            <label className="text-sm font-semibold text-slate-200">Additional Requirements</label>
                            <textarea
                                value={additionalRequirements}
                                onChange={(event) => setAdditionalRequirements(event.target.value)}
                                placeholder="Describe topology goals, routing protocols, security controls, integration requirements, and any hard constraints."
                                className="min-h-36 w-full rounded-xl border border-[#2b4573] bg-[#132544] px-4 py-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#3d7bff]/60"
                            />
                        </div>

                        <div className="space-y-3">
                            <label className="text-sm font-semibold text-slate-200">Topology Diagram / Notes (optional)</label>
                            <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-[#3c5f97] bg-[#101f3e] px-4 py-8 text-slate-300 transition hover:border-[#4d79c5]"
                            >
                                <CloudUpload size={18} />
                                Click to attach files (PNG, JPG, PDF, UNL)
                            </button>
                            <input
                                ref={fileInputRef}
                                type="file"
                                multiple
                                onChange={(event) => onAttachmentPicked(event.target.files)}
                                className="hidden"
                            />
                            <div className="space-y-2">
                                {attachmentFiles.map((file) => (
                                    <div
                                        key={`${file.name}-${file.size}-${file.lastModified}`}
                                        className="flex items-center justify-between rounded-xl border border-[#2b4573] bg-[#122345] px-3 py-2 text-sm text-slate-200"
                                    >
                                        <div className="min-w-0">
                                            <p className="truncate font-semibold">{file.name}</p>
                                            <p className="text-xs text-slate-400">{prettyFileSize(file.size)}</p>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => removeAttachment(file.name)}
                                            className="rounded-lg border border-[#35558b] bg-[#13274d] px-2 py-1 text-xs font-semibold text-slate-200"
                                        >
                                            Remove
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {validationError && (
                            <div className="rounded-xl border border-rose-500/40 bg-rose-950/25 px-4 py-3 text-sm text-rose-200">
                                {validationError}
                            </div>
                        )}

                        {successTicketId && (
                            <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 px-4 py-3 text-sm text-emerald-200">
                                Request submitted. Support has been notified with your details.
                                <Link href="/support" className="ml-1 inline-flex items-center gap-1 font-semibold underline">
                                    Open Support Inbox
                                    <Plus size={12} />
                                </Link>
                                <span className="ml-1 text-emerald-300/90">Ticket ID: {successTicketId}</span>
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={!canSubmit}
                            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#2d6fff] to-[#2b8dff] text-sm font-semibold text-white shadow-[0_20px_60px_-30px_rgba(38,108,255,1)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-55"
                        >
                            {submitMutation.isPending ? (
                                <>
                                    <LoaderCircle size={16} className="animate-spin" />
                                    Submitting Request...
                                </>
                            ) : (
                                <>
                                    Submit Custom Lab Request
                                    <SendHorizonal size={16} />
                                </>
                            )}
                        </button>
                    </div>
                </form>

                <section className="rounded-3xl border border-[#1d335d] bg-[#091734] px-6 py-5">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <h2 className="text-3xl font-semibold text-slate-100">Need immediate help?</h2>
                            <p className="mt-1 text-sm text-slate-300">Our solution architects can review urgent requirements today.</p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <a
                                href="mailto:support@cloudmylab.com"
                                className="inline-flex items-center gap-2 rounded-xl border border-[#35558b] bg-[#13274d] px-4 py-2 text-sm font-semibold text-slate-100"
                            >
                                <Info size={14} />
                                Email Support
                            </a>
                            <Link
                                href="/support"
                                className="inline-flex items-center gap-2 rounded-xl border border-[#3f7eff] px-4 py-2 text-sm font-semibold text-[#9dc0ff]"
                            >
                                Open Tickets
                            </Link>
                        </div>
                    </div>
                </section>
            </div>
        </DashboardLayout>
    );
}
