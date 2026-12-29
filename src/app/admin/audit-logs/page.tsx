import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { requireAdminSessionContext } from "@/lib/auth/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDhakaDisplay } from "@/lib/time/dhaka";
import { SetupRequired } from "@/components/setup-required";
import { AppShell } from "@/components/app-shell";

export default async function AdminAuditLogsPage() {
  if (!isSupabaseConfigured()) {
    return <SetupRequired />;
  }

  const { profile } = await requireAdminSessionContext();
  const admin = createAdminClient();
  const { data: logs } = await admin
    .from("admin_audit_logs")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(150);

  return (
    <AppShell profile={profile}>
      <div className="space-y-4">
        <div>
          <Link
            href="/admin"
            className="inline-flex items-center gap-1 text-xs text-[var(--muted)] hover:text-[var(--text)]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Admin Console</span>
          </Link>
          <h1 className="text-base font-semibold text-[var(--text)] mt-1">
            Immutable Admin Audit Logs
          </h1>
        </div>

        <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden text-xs tabular">
          <div className="divide-y divide-[var(--border-soft)]">
            {(logs ?? []).length === 0 ? (
              <div className="p-6 text-center text-[var(--muted)]">
                No admin actions logged yet.
              </div>
            ) : (
              (logs ?? []).map((log) => (
                <div key={log.id} className="p-3 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--text)]">
                      {log.action} ({log.target_table || "system"})
                    </span>
                    <span className="text-[var(--muted)]">
                      {formatDhakaDisplay(log.created_at)}
                    </span>
                  </div>
                  <div className="text-[var(--text-2)]">Reason: {log.reason}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
