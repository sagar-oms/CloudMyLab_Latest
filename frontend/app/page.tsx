import { DashboardLayout } from "@/components/layout/DashboardLayout";

export default function HomePage() {
  return (
    <DashboardLayout role="CUSTOMER">
      <div className="glass-card glow-primary max-w-2xl space-y-4 rounded-xl p-8">
        <h1 className="text-3xl font-bold tracking-tight">CloudMyLab Premium</h1>
        <p className="text-muted-foreground text-sm leading-relaxed">
          The layout shell is active: Persistent sidebar, sticky header, and role-based navigation are functional.
        </p>
        <div className="flex gap-4 pt-4">
          <button className="bg-primary text-primary-foreground px-6 py-2 rounded-lg font-medium hover:opacity-90 transition-opacity">
            Active Button
          </button>
          <div className="flex items-center gap-2 px-3 py-1 rounded-full border border-emerald-500/50 bg-emerald-500/10 text-emerald-500 text-sm">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            System Live
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
