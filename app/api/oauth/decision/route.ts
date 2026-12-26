import { NextResponse } from "next/server";
import { getProfileForUser, getRequestUser } from "@/lib/auth";
import { isAllowedRedirectUri, isAllowedRedirectUrl, mcpEnabled } from "@/lib/mcp/config";
import { createClient } from "@/lib/supabase/server";

const refuse = (message: string, status: number) => new Response(message, { status });

function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return Boolean(origin && host && new URL(origin).host === host);
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  if (!mcpEnabled()) return refuse("Not found", 404);
  if (!isSameOrigin(request)) return refuse("Cross-site request refused.", 403);

  const form = await request.formData();
  const authorizationId = String(form.get("authorization_id") ?? "");
  const approve = form.get("decision") === "approve";
  if (!authorizationId) return refuse("Missing authorization_id.", 400);

  const user = await getRequestUser();
  const profile = user ? await getProfileForUser(user.id) : null;
  if (profile?.account_status !== "active") return refuse("Not allowed.", 403);

  const supabase = await createClient();
  // Read the request again: nothing from the form is trusted except its id and the button.
  const details = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
  if (details.error || !details.data) return refuse("This sign-in request is no longer valid. Start again from your AI app.", 400);

  let target: string;
  if ("redirect_url" in details.data) {
    target = details.data.redirect_url;
  } else {
    if (!isAllowedRedirectUri(details.data.redirect_uri)) {
      await supabase.auth.oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true });
      return refuse("This app is not allowed to connect.", 403);
    }
    const decision = approve
      ? await supabase.auth.oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true })
      : await supabase.auth.oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true });
    if (decision.error || !decision.data) return refuse("The decision could not be saved. Start again from your AI app.", 400);
    target = decision.data.redirect_url;
  }

  if (!isAllowedRedirectUrl(target)) return refuse("This app is not allowed to connect.", 403);
  return NextResponse.redirect(target, 303);
}
