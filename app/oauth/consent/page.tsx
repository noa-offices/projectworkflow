import { notFound, redirect } from "next/navigation";
import { getProfileForUser, getRequestUser } from "@/lib/auth";
import { isAllowedRedirectUri, isAllowedRedirectUrl, mcpEnabled } from "@/lib/mcp/config";
import { createClient } from "@/lib/supabase/server";

type ConsentPageProps = { searchParams?: Promise<{ authorization_id?: string }> };

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-stone-50 px-6 py-12 text-zinc-900">
      <section className="w-full max-w-md rounded-lg border border-zinc-200 bg-white p-6 shadow-sm sm:p-8">
        <p className="text-sm font-medium text-emerald-900">ProjectWorkflow</p>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-zinc-950">{title}</h1>
        {children}
      </section>
    </main>
  );
}

const text = "mt-2 text-sm leading-6 text-zinc-500";

export default async function ConsentPage({ searchParams }: ConsentPageProps) {
  if (!mcpEnabled()) notFound();
  const authorizationId = (await searchParams)?.authorization_id;
  if (!authorizationId) {
    return <Panel title="Nothing to approve"><p className={text}>Start the connection from your AI app.</p></Panel>;
  }

  const user = await getRequestUser();
  if (!user) {
    const here = `/oauth/consent?authorization_id=${encodeURIComponent(authorizationId)}`;
    redirect(`/login?next=${encodeURIComponent(here)}`);
  }

  const supabase = await createClient();
  const deny = () => supabase.auth.oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true });

  const profile = await getProfileForUser(user.id);
  if (profile?.account_status !== "active") {
    await deny();
    return <Panel title="Not allowed"><p className={text}>This account is not active, so it cannot connect an AI app. The request was denied.</p></Panel>;
  }

  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
  if (error || !data) {
    return <Panel title="Request expired"><p className={text}>This sign-in request is no longer valid. Start again from your AI app.</p></Panel>;
  }

  const blocked = <Panel title="Not allowed"><p className={text}>Only Claude and ChatGPT can connect to ProjectWorkflow. The request was denied.</p></Panel>;
  // Already approved earlier: Supabase answers with the finished redirect.
  if ("redirect_url" in data) {
    if (!isAllowedRedirectUrl(data.redirect_url)) return blocked;
    redirect(data.redirect_url);
  }
  if (!isAllowedRedirectUri(data.redirect_uri)) {
    await deny();
    return blocked;
  }

  const appName = data.client.name || "This app";
  return (
    <Panel title={`Connect ${appName}`}>
      <p className={text}>
        <span className="font-medium text-zinc-900">{data.client.name}</span> is asking to use ProjectWorkflow as {profile.full_name ?? user.email}.
      </p>
      <p className="mt-2 break-all text-xs text-zinc-500">It will return to {data.redirect_uri}</p>
      <p className="mt-4 text-sm font-medium text-zinc-800">{appName} will be able to:</p>
      <ul className="mt-1 list-disc pl-5 text-sm leading-6 text-zinc-600">
        <li>Read quotations, projects, payments and products your role can see</li>
        <li>Check product JSON before you import it</li>
      </ul>
      <p className={text}>Nothing is changed or saved.</p>
      <form action="/api/oauth/decision" method="post" className="mt-6 flex gap-3">
        <input type="hidden" name="authorization_id" value={authorizationId} />
        <button type="submit" name="decision" value="approve" className="h-11 flex-1 rounded-md bg-emerald-900 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800">Approve</button>
        <button type="submit" name="decision" value="deny" className="h-11 flex-1 rounded-md border border-zinc-200 px-4 text-sm font-semibold text-zinc-800 transition hover:bg-zinc-50">Deny</button>
      </form>
    </Panel>
  );
}
