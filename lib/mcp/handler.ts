import { createMcpHandler, isLegacyRequest, WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { connectorClientId } from "@/lib/auth-connector";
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

export async function handleMcpRequest(request: Request, deps: McpDeps): Promise<Response> {
  if (!deps.enabled) return new Response("Not found", { status: 404 });

  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return refuse(401, "Sign in is required.");

  const client = deps.createClient(token);
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) return refuse(401, "The sign-in has expired or is not valid.");
  if (deps.requireClientId && !connectorClientId(token)) return refuse(401, "Only a connector sign-in is accepted here.");

  const { data: profile } = await client
    .from("profiles")
    .select("id,full_name,email,role,account_status")
    .eq("id", data.user.id)
    .maybeSingle();
  if (profile?.account_status !== "active") return refuse(403, "This ProjectWorkflow account is not active.");

  const user: McpUser = { id: data.user.id, name: profile.full_name ?? profile.email ?? "User", role: profile.role };
  // Stateless server: there is no server-to-client stream to listen on. Without this, a GET held the
  // function open until Vercel's 300-second limit. The MCP spec allows 405 here.
  if (request.method === "GET") return new Response("Method not allowed", { status: 405, headers: { Allow: "POST, DELETE" } });
  const factory = () => buildMcpServer(client, user);
  // Plain JSON responses, never an SSE stream: on Vercel an SSE response could keep the function running until the
  // 300-second limit after the answer was already sent. Our tools send no progress messages, so nothing is lost.
  if (await isLegacyRequest(request)) {
    const server = factory();
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    try {
      return await transport.handleRequest(request);
    } finally {
      await transport.close().catch(() => {});
      await server.close().catch(() => {});
    }
  }
  return createMcpHandler(factory, { legacy: "reject", responseMode: "json", keepAliveMs: 0 }).fetch(request);
}
