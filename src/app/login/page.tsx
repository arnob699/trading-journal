import { redirect } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { getOptionalSessionContext } from "@/lib/auth/session";
import { SetupRequired } from "@/components/setup-required";
import { LoginForm } from "@/components/auth/login-form";

export default async function LoginPage() {
  if (!isSupabaseConfigured()) {
    return <SetupRequired />;
  }

  const ctx = await getOptionalSessionContext();
  if (ctx) {
    redirect("/");
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--bg)]">
      <div className="w-full max-w-sm border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-5 space-y-4">
        <div className="border-b border-[var(--border-soft)] pb-3">
          <div className="text-sm font-semibold tracking-tight text-[var(--text)]">
            LEDGER<span className="text-[var(--accent)]">.R</span>
          </div>
          <h1 className="text-base font-semibold text-[var(--text)] mt-1">
            Sign in to your journal
          </h1>
          <p className="text-xs text-[var(--muted)] mt-0.5">
            All locks and trading days follow Asia/Dhaka (UTC+6).
          </p>
        </div>

        <LoginForm />
      </div>
    </div>
  );
}
