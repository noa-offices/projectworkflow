import { mcpEnabled, requireConnectorToken } from "@/lib/mcp/config";
import { handleMcpRequest } from "@/lib/mcp/handler";
import { createTokenClient } from "@/lib/mcp/supabase";

export const dynamic = "force-dynamic";

function handle(request: Request) {
  return handleMcpRequest(request, { enabled: mcpEnabled(), requireClientId: requireConnectorToken(), createClient: createTokenClient });
}

export { handle as DELETE, handle as GET, handle as POST };
