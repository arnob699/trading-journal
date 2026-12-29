import { AlertTriangle } from "lucide-react";

export function SetupRequired() {
  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--bg)] text-[var(--text)]">
      <div className="w-full max-w-lg border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-5 space-y-4">
        <div className="flex items-start gap-2.5 text-[var(--warn)]">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <h1 className="text-base font-semibold text-[var(--text)]">
              Supabase Setup Required
            </h1>
            <p className="text-xs text-[var(--text-2)] mt-1">
              Add your Supabase credentials to <code className="px-1 py-0.5 rounded bg-[var(--subtle)]">.env.local</code> and run the SQL migrations in <code className="px-1 py-0.5 rounded bg-[var(--subtle)]">supabase/migrations/</code>.
            </p>
          </div>
        </div>

        <div className="border border-[var(--border-soft)] bg-[var(--subtle)] rounded-[4px] p-3 text-xs space-y-1 font-mono text-[var(--text-2)]">
          <div>NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co</div>
          <div>NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key</div>
          <div>SUPABASE_SERVICE_ROLE_KEY=your-service-role-key</div>
        </div>

        <p className="text-xs text-[var(--muted)]">
          After saving <code className="px-1 py-0.5 rounded bg-[var(--subtle)]">.env.local</code>, restart the Next.js server and reload this page.
        </p>
      </div>
    </div>
  );
}
