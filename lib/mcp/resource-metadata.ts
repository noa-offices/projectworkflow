import { MCP_RESOURCE_URL, mcpEnabled } from "./config";

/** RFC 9728: tells Claude which authorization server signs people in for this MCP endpoint. */
export function resourceMetadataResponse(): Response {
  if (!mcpEnabled()) return new Response("Not found", { status: 404 });
  return Response.json({
    resource: MCP_RESOURCE_URL,
    authorization_servers: [`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1`],
    bearer_methods_supported: ["header"],
    // Not "openid": it needs asymmetric signing keys and the connector has no use for an ID token.
    scopes_supported: ["email"],
  }, { headers: { "Access-Control-Allow-Origin": "*" } });
}
