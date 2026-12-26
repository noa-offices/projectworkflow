/** Fixed settings for the MCP connector. No secrets here (the repository is public). */
export const MCP_RESOURCE_URL = "https://erp.noaoffices.com/api/mcp";
export const MCP_METADATA_URL = "https://erp.noaoffices.com/.well-known/oauth-protected-resource";

/**
 * The only places an approved sign-in may be sent back to. Add Claude Code here later: it uses
 * http://localhost/callback and http://127.0.0.1/callback on a port that changes each time, so
 * that will also need a port-insensitive rule in isAllowedRedirectUri.
 */
export const ALLOWED_REDIRECT_URIS = [
  "https://claude.ai/api/mcp/auth_callback",
  "https://claude.com/api/mcp/auth_callback",
  // ChatGPT's stable address, used when the authorization server supports RFC 9207 issuer identification.
  "https://chatgpt.com/connector_platform_oauth_redirect",
] as const;

/**
 * ChatGPT's other address: https://chatgpt.com/connector/oauth/{callback_id}, with an id it shows on the
 * connector's own page. One path segment of plain id characters only, nothing after it.
 */
const CHATGPT_CALLBACK_URI = /^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]{1,128}$/;

/** Exact match, for the address a client registered. */
export function isAllowedRedirectUri(uri: string): boolean {
  return (ALLOWED_REDIRECT_URIS as readonly string[]).includes(uri) || CHATGPT_CALLBACK_URI.test(uri);
}

/** For the finished redirect, which carries ?code= and ?state= on top of the registered address. */
export function isAllowedRedirectUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return !url.username && !url.password && isAllowedRedirectUri(url.origin + url.pathname);
  } catch {
    return false;
  }
}

/** Kill switch: off unless the variable is exactly "true". */
export function mcpEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.MCP_ENABLED === "true";
}

/** Browser-session tokens (no client_id) are accepted only by `next dev`; preview and production builds refuse them. */
export function requireConnectorToken(env: Record<string, string | undefined> = process.env): boolean {
  return env.NODE_ENV !== "development";
}
