import { createClient } from "@supabase/supabase-js";
import { getSupabasePublicEnv, getSupabaseServiceRoleKey } from "./env";

/**
 * Server-only privileged client. Never import in Client Components.
 */
export function createAdminClient() {
  const { url } = getSupabasePublicEnv();
  const serviceKey = getSupabaseServiceRoleKey();
  return createClient(url, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
