# MCP connector (Claude), Phase 1: read-only

- Endpoint `app/api/mcp/route.ts` (stateless Streamable HTTP). Off unless `MCP_ENABLED=true`; the same switch hides the consent page, decision route and resource metadata.
- Auth: Supabase OAuth 2.1 access token. Database calls run as that user with the publishable key; never the service-role client. Outside `next dev`, only tokens with `client_id` are accepted.
- Consent `app/oauth/consent/page.tsx` + `app/api/oauth/decision/route.ts`; allowed redirect addresses are `ALLOWED_REDIRECT_URIS` in `lib/mcp/config.ts`.
- Tools and role gating: `lib/mcp/tools.ts` (helpers from `lib/auth.ts`). Warehouse staff and viewers get `whoami` only. Results: 25 rows, trimmed text; the setup guide is returned in parts.
- The token itself is not read-only. `supabase/proposed/mcp_connector_readonly.sql` (manual, not applied) blocks writes in the database.
- Local check: `lib/mcp/local-test.mjs`. Tests: `lib/mcp/mcp.test.mts`.
