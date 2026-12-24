import { NextResponse, type NextRequest } from "next/server";
import { canViewClientPayments, requireActiveUser } from "@/lib/auth";
import { createClient as createSupabaseClient } from "@/lib/supabase/server";
import { exchangeWafeqCode } from "@/lib/wafeq";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const { user, profile } = await requireActiveUser();
  if (!canViewClientPayments(profile?.role)) return new Response("Forbidden.", { status: 403 });

  const finish = (type: "success" | "error", message: string) => {
    const response = NextResponse.redirect(new URL(`/settings/company?${new URLSearchParams({ messageScope: "settings", messageType: type, message })}`, request.url));
    // One use only.
    response.cookies.set("wafeq_state", "", { path: "/api/wafeq", maxAge: 0 });
    response.cookies.set("wafeq_verifier", "", { path: "/api/wafeq", maxAge: 0 });
    return response;
  };

  const query = request.nextUrl.searchParams;
  const state = request.cookies.get("wafeq_state")?.value;
  const verifier = request.cookies.get("wafeq_verifier")?.value;
  if (!state || !verifier || query.get("state") !== state) {
    return finish("error", "The Wafeq connection expired or did not match. Press Connect again.");
  }
  const code = query.get("code");
  if (!code) return finish("error", `Wafeq did not connect (${query.get("error")?.slice(0, 60) || "no code returned"}).`);

  try {
    const connection = await exchangeWafeqCode(code, verifier);
    const supabase = await createSupabaseClient();
    const { error } = await supabase
      .from("wafeq_connections")
      .upsert({ environment: "sandbox", ...connection, connected_at: new Date().toISOString(), connected_by: user.id });
    if (error) {
      console.error("WAFEQ CONNECTION SAVE ERROR", error.message);
      return finish("error", "Wafeq connected, but the connection could not be saved. Press Connect again.");
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error.";
    console.error("WAFEQ CONNECT ERROR", message);
    return finish("error", message);
  }
  return finish("success", "Wafeq sandbox connected.");
}
