import { createMcpHandler } from "@modelcontextprotocol/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { MCP_METADATA_URL } from "./config";
import { buildMcpServer, type McpUser } from "./tools";

export type McpDeps = {
  enabled: boolean;
  requireClientId: boolean;
  createClient: (token: string) => SupabaseClient;
};

function refuse(status: 401 | 403, message: string): Response {
  return Response.json({ error: message }, {
    status,
    headers: status === 401 ? { "WWW-Authenticate": `Bearer resource_metadata="${MCP_METADATA_URL}"` } : {},
  });
}

/** Only call this after Supabase has verified the token; it just reads the claims. */
function tokenClientId(token: string): string | null {
  try {
    const claims = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { client_id?: unknown };
    return typeof claims.client_id === "string" && claims.client_id ? claims.client_id : null;
  } catch {
    return null;
  }
}

export async function handleMcpRequest(request: Request, deps: McpDeps): Promise<Response> {
  if (!deps.enabled) return new Response("Not found", { status: 404 });

  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return refuse(401, "Sign in is required.");

  const client = deps.createClient(token);
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) return refuse(401, "The sign-in has expired or is not valid.");
  if (deps.requireClientId && !tokenClientId(token)) return refuse(401, "Only a connector sign-in is accepted here.");

  const { data: profile } = await client
    .from("profiles")
    .select("id,full_name,email,role,account_status")
    .eq("id", data.user.id)
    .maybeSingle();
  if (profile?.account_status !== "active") return refuse(403, "This ProjectWorkflow account is not active.");

  const user: McpUser = { id: data.user.id, name: profile.full_name ?? profile.email ?? "User", role: profile.role };
  return createMcpHandler(() => buildMcpServer(client, user)).fetch(request);
}
