import Link from "next/link";
import { ErpAppShell } from "@/components/layout/erp-app-shell";
import { QuotationGuideUpload } from "@/components/settings/quotation-guide-upload";
import { requireSettingsManager } from "@/lib/auth";
import { quotationGuideSections } from "@/lib/quotations/quotation-guide";
import { createClient } from "@/lib/supabase/server";

type GuideRow = { id: string; version: number; body: string; source_filename: string | null; note: string | null; created_at: string; profiles: { full_name: string | null } | null };

const when = (value: string) => new Date(value).toLocaleString("en-GB", { timeZone: "Asia/Dubai", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export default async function QuotationGuidePage() {
  const { user, profile, displayName } = await requireSettingsManager();
  const supabase = await createClient();
  const { data, error } = await supabase.from("quotation_guides").select("id,version,body,source_filename,note,created_at,created_by").order("version", { ascending: false }).limit(20);
  const rows = (data ?? []) as unknown as Array<Omit<GuideRow, "profiles"> & { created_by: string }>;
  const people = rows.length ? (await supabase.from("profiles").select("id,full_name").in("id", [...new Set(rows.map((row) => row.created_by))])).data ?? [] : [];
  const nameOf = (id: string) => people.find((person) => person.id === id)?.full_name ?? "";
  const current = rows[0];
  const sections = current ? quotationGuideSections(current.body) : [];

  return <ErpAppShell eyebrow="COMPANY" title="Quotation Guide for Claude" description="How NOA builds a quotation. Claude reads the newest version through the connector before it makes a quote." role={profile?.role ?? null} userDisplayName={displayName} userEmail={user.email} userAvatarUrl={profile?.avatar_url ?? null} userRole={profile?.role ?? null}>
    <div className="mx-auto grid w-full min-w-0 max-w-4xl gap-5 px-4 py-6 sm:px-8">
      <Link href="/settings" className="inline-flex text-sm font-semibold text-emerald-900">Back to settings</Link>
      {error ? <p role="alert" className="rounded-lg border border-red-200 bg-white p-4 text-sm text-red-700">The guide could not be loaded. Please try again.</p> : null}
      <QuotationGuideUpload />
      {current ? <section className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-zinc-950">In use: version {current.version}</h2>
        <p className="mt-1 text-xs text-zinc-500">{when(current.created_at)}{nameOf(current.created_by) ? ` by ${nameOf(current.created_by)}` : ""} · {current.body.length.toLocaleString("en-GB")} characters · {sections.filter((section) => section.number !== null).length} sections</p>
        <details className="mt-3"><summary className="cursor-pointer text-sm font-semibold text-emerald-900">Read the guide</summary><pre className="mt-2 max-h-[32rem] overflow-auto whitespace-pre-wrap rounded-md bg-zinc-50 p-3 text-xs leading-relaxed text-zinc-800">{current.body}</pre></details>
      </section> : !error ? <p className="text-sm text-zinc-500">No guide uploaded yet.</p> : null}
      {rows.length > 1 ? <section className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-semibold text-zinc-950">Earlier versions</h2>
        <table className="mt-2 w-full text-xs"><thead className="text-left text-zinc-500"><tr><th className="py-1">Version</th><th>Uploaded</th><th>File</th><th>What changed</th></tr></thead><tbody>
          {rows.slice(1).map((row) => <tr key={row.id} className="border-t border-zinc-100"><td className="py-1.5 font-medium text-zinc-900">{row.version}</td><td>{when(row.created_at)}{nameOf(row.created_by) ? ` · ${nameOf(row.created_by)}` : ""}</td><td>{row.source_filename ?? "-"}</td><td>{row.note ?? "-"}</td></tr>)}
        </tbody></table>
      </section> : null}
    </div>
  </ErpAppShell>;
}
