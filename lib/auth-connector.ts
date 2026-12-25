import type { SupabaseClient, User } from "@supabase/supabase-js";

/**
 * Supabase OAuth (connector) access tokens carry a `client_id` claim; browser sign-ins never do.
 * Only call this after Supabase has verified the token: it just reads the claims.
 */
export function connectorClientId(token: string | null | undefined): string | null {
  try {
    const claims = JSON.parse(Buffer.from(token?.split(".")[1] ?? "", "base64url").toString("utf8")) as { client_id?: unknown };
    return typeof claims.client_id === "string" && claims.client_id ? claims.client_id : null;
  } catch {
    return null;
  }
}

/** True when the session behind this client's cookies was issued to an OAuth connector. */
export async function isConnectorSession(supabase: SupabaseClient): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  return connectorClientId(data.session?.access_token) !== null;
}

/**
 * The signed-in browser user, verified with Supabase, or null. A connector (OAuth) token found in a
 * cookie session is treated as signed out, so it cannot reach pages, server actions or API routes.
 */
export async function getBrowserUser(supabase: SupabaseClient): Promise<User | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  return (await isConnectorSession(supabase)) ? null : user;
}
