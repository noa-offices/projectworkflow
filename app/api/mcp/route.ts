import { mcpEnabled, requireConnectorToken } from "@/lib/mcp/config";
import { handleMcpRequest } from "@/lib/mcp/handler";
import { createTokenClient } from "@/lib/mcp/supabase";

export const dynamic = "force-dynamic";
// No MCP call needs long: cap a stuck request at 60 seconds instead of Vercel's 300.
export const maxDuration = 60;

function handle(request: Request) {
  return handleMcpRequest(request, { enabled: mcpEnabled(), requireClientId: requireConnectorToken(), createClient: createTokenClient });
}

export { handle as DELETE, handle as GET, handle as POST };
