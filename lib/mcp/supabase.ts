import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/** A client that runs as the token's user, so RLS applies. Publishable key only; no cookies, nothing stored. */
export function createTokenClient(token: string): SupabaseClient {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}
