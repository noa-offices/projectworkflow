import { NextResponse, type NextRequest } from "next/server";
import { canViewClientPayments, requireActiveUser } from "@/lib/auth";
import { buildAuthorizeUrl, randomToken, wafeqConfigProblem } from "@/lib/wafeq";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const { profile } = await requireActiveUser();
  if (!canViewClientPayments(profile?.role)) return new Response("Forbidden.", { status: 403 });

  const fail = (message: string) =>
    NextResponse.redirect(new URL(`/settings/company?${new URLSearchParams({ messageScope: "settings", messageType: "error", message })}`, request.url));
  const problem = wafeqConfigProblem();
  if (problem) return fail(problem);

  // The cookies below only come back if the app is opened on the same host as the callback.
  const redirectUri = process.env.WAFEQ_REDIRECT_URI!;
  const callback = new URL(redirectUri);
  if (callback.host !== request.headers.get("host")) return fail(`Open the app at ${callback.origin} to connect Wafeq.`);

  const state = randomToken();
  const verifier = randomToken();
  const response = NextResponse.redirect(buildAuthorizeUrl({ clientId: process.env.WAFEQ_CLIENT_ID!, redirectUri, state, verifier }));
  const cookie = { httpOnly: true, secure: callback.protocol === "https:", sameSite: "lax", path: "/api/wafeq", maxAge: 600 } as const;
  response.cookies.set("wafeq_state", state, cookie);
  response.cookies.set("wafeq_verifier", verifier, cookie);
  return response;
}
