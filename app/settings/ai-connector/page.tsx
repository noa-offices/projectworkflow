import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ErpAppShell } from "@/components/layout/erp-app-shell";
import { CopyTextButton } from "@/components/settings/copy-text-button";
import { requireActiveUser } from "@/lib/auth";
import { MCP_RESOURCE_URL } from "@/lib/mcp/config";
import { canSeeConnectGuide } from "@/lib/mcp/connect-guide";

function Card({ title, children }: { title: string; children: ReactNode }) {
  return <section className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
    <h2 className="text-sm font-semibold text-zinc-950">{title}</h2>
    <div className="mt-2 text-sm leading-6 text-zinc-700">{children}</div>
  </section>;
}

const steps = (items: ReactNode[]) => <ol className="list-decimal space-y-1 pl-5">{items.map((item, index) => <li key={index}>{item}</li>)}</ol>;
const b = (text: string) => <span className="font-semibold text-zinc-900">{text}</span>;

export default async function AiConnectorPage() {
  const { user, profile, displayName } = await requireActiveUser();
  if (!canSeeConnectGuide(profile?.role)) redirect("/dashboard");

  return <ErpAppShell eyebrow="COMPANY" title="Connect AI assistant" description="Connect Claude or ChatGPT to ProjectWorkflow, so it can look things up and prepare work for you." role={profile?.role ?? null} userDisplayName={displayName} userEmail={user.email} userAvatarUrl={profile?.avatar_url ?? null} userRole={profile?.role ?? null}>
    <div className="mx-auto grid w-full min-w-0 max-w-3xl gap-5 px-4 py-6 sm:px-8">
      <Link href="/settings" className="inline-flex text-sm font-semibold text-emerald-900">Back to settings</Link>

      <Card title="Server address">
        <p>Paste this address when your AI app asks for the server or connector URL.</p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <code className="select-all break-all rounded-md bg-zinc-50 px-2 py-1 font-mono text-sm text-zinc-900">{MCP_RESOURCE_URL}</code>
          <CopyTextButton value={MCP_RESOURCE_URL} label="Copy address" />
        </div>
        <p className="mt-2 text-xs text-zinc-500">Sign-in type: OAuth. You sign in with your own ProjectWorkflow login; no password or key is shared with the AI app.</p>
      </Card>

      <Card title="Connect in Claude">
        {steps([
          <>Open Claude (web or desktop) and go to {b("Settings")} then {b("Connectors")}.</>,
          <>Choose {b("Add custom connector")}, name it {b("ProjectWorkflow")} and paste the server address.</>,
          <>Press {b("Connect")}, sign in to ProjectWorkflow, check the page says Claude, then press {b("Approve")}.</>,
          <>In a chat, ask something like &quot;who am I in ProjectWorkflow?&quot; to check it works.</>,
        ])}
        <p className="mt-2 text-xs text-zinc-500">Custom connectors depend on your Claude plan. On a work account, an admin may need to allow them first.</p>
      </Card>

      <Card title="Connect in ChatGPT">
        {steps([
          <>Open ChatGPT on the web (not the phone app) and go to {b("Plugins")}. Developer mode may need to be turned on in settings first.</>,
          <>Press {b("+")}, choose {b("Add custom MCP server")}, name it {b("ProjectWorkflow")} and paste the server address.</>,
          <>Set authentication to {b("OAuth")}, read the warning, and create it. Install it if ChatGPT asks.</>,
          <>Sign in to ProjectWorkflow, check the page says ChatGPT, then press {b("Approve")}.</>,
          <>In a chat, ask something like &quot;who am I in ProjectWorkflow?&quot; to check it works.</>,
        ])}
        <p className="mt-2 text-xs text-zinc-500">Which ChatGPT plans can add custom servers can change; check your ChatGPT settings. In a ChatGPT workspace, an admin may need to allow it.</p>
      </Card>

      <Card title="What the assistant can and can't do">
        <ul className="list-disc space-y-1 pl-5">
          <li>It works as you: it sees only what your role can see in ProjectWorkflow.</li>
          <li>It can read quotations, projects, payments, products and price lists, and check product JSON.</li>
          <li>It can save drafts (products, price updates, quote picks) that you open and apply in ProjectWorkflow.</li>
          <li>A few changes, like applying a price check or editing a draft quotation, happen only after you say yes in the chat. Each one is logged and can be undone.</li>
          <li>It never deletes anything, and it cannot do e-invoicing, payments, sending, approvals or role changes.</li>
          <li>Anything you ask about goes to the AI company (Anthropic or OpenAI) under your plan&apos;s terms.</li>
        </ul>
        <p className="mt-2 text-xs text-zinc-500">To stop, remove the connector in your AI app. New tools appear after you disconnect and connect again.</p>
      </Card>
    </div>
  </ErpAppShell>;
}
