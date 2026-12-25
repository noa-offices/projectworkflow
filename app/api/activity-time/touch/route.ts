import { isWarehouseStaffRequest } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getBrowserUser } from "@/lib/auth-connector";

export async function POST() {
  if (await isWarehouseStaffRequest()) {
    return Response.json({ error: "Forbidden." }, { status: 403 });
  }
  const supabase = await createClient();
  const user = await getBrowserUser(supabase);

  if (!user) {
    return new Response(null, { status: 401 });
  }

  const { error } = await supabase.rpc("touch_projectworkflow_activity");
  if (error) {
    return new Response(null, { status: error.code === "42501" ? 403 : 503 });
  }

  return new Response(null, { status: 204 });
}
