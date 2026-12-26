import Link from "next/link";
import { ErpAppShell } from "@/components/layout/erp-app-shell";
import { QuotePicksApply } from "@/components/quotations/quote-picks-apply";
import { QuotePicksNewQuote } from "@/components/quotations/quote-picks-new-quote";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireRecordsManager } from "@/lib/auth";
import { parseQuotePicksPayload, pickSectionPlacement, type QuotePicksPayload } from "@/lib/products/quote-picks-draft";
import { createClient } from "@/lib/supabase/server";

const money = (value: number) => value.toLocaleString("en-GB", { maximumFractionDigits: 0 });

export default async function ClaudeQuotePicksPage({ params }: { params: Promise<{ draftId: string }> }) {
  const { draftId } = await params;
  const { user, profile, displayName } = await requireRecordsManager();
  const supabase = await createClient();
  const { data: draft } = await supabase.from("mcp_drafts").select("id,kind,status,title,payload,created_at,applied_record_id").eq("id", draftId).maybeSingle<{ id: string; kind: string; status: string; title: string; payload: unknown; created_at: string; applied_record_id: string | null }>();
  const payload = draft?.kind === "quote_picks" ? parseQuotePicksPayload(draft.payload) : null;
  const { data: quotations } = await supabase.from("quotations").select("id,quotation_no,title,revision_no,updated_at").eq("is_active", true).eq("status", "draft").order("updated_at", { ascending: false }).limit(40);
  // Sales managers for a new quotation, as on the Quotations page (active sales_designer profiles).
  const admin = payload?.new_quote ? createAdminClient().client : null;
  const { data: salesRows } = admin
    ? await admin.from("profiles").select("id,full_name,email").eq("role", "sales_designer").eq("account_status", "active").order("full_name", { ascending: true })
    : { data: [] };
  const salespeople = ((salesRows ?? []) as Array<{ id: string; full_name: string | null; email: string | null }>).map((row) => ({ id: row.id, label: row.full_name ?? row.email ?? row.id }));
  const total = payload ? payload.sections.flatMap((section) => section.items).reduce((sum, item) => sum + (item.unit_price_aed ?? 0) * item.qty, 0)
    + payload.sections.flatMap((section) => section.custom ?? []).reduce((sum, item) => sum + (item.currency === "AED" ? item.unit_price * item.qty : 0), 0)
    + payload.sections.flatMap((section) => section.history ?? []).reduce((sum, item) => sum + (item.currency === "AED" ? (item.unit_price ?? 0) * (item.qty ?? 1) : 0), 0) : 0;
  const discountText = (discount?: { type: string; value: number }) => discount ? `less ${discount.type === "percent" ? `${discount.value}%` : discount.value}` : "";

  return <ErpAppShell eyebrow="QUOTATIONS" title="Quote picks from Claude" description="Products Claude picked in chat. Nothing is in a quotation until you add them." role={profile?.role ?? null} userDisplayName={displayName} userEmail={user.email} userAvatarUrl={profile?.avatar_url ?? null} userRole={profile?.role ?? null}>
    <div className="mx-auto grid w-full min-w-0 max-w-5xl gap-5 px-4 py-6 sm:px-8">
      {!draft || !payload ? <p role="alert" className="rounded-lg border border-red-200 bg-white p-4 text-sm text-red-700">These picks were not found.</p> : <>
        <section className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
          <h2 className="text-base font-semibold text-zinc-950">{payload.title}</h2>
          <p className="mt-1 text-xs text-zinc-500">{payload.budget ? `${payload.budget} range · ` : ""}{payload.sections.length} sections · about AED {money(total)} before discount and VAT{draft.status !== "pending" ? ` · ${draft.status}` : ""}</p>
          <div className="mt-3 space-y-3">
            {payload.sections.map((section, index) => <div key={index}>
              <h3 className={section.kind === "main" ? "text-sm font-bold uppercase text-zinc-900" : "pl-3 text-sm font-semibold text-zinc-800"}>{section.title}</h3>
              {section.items.length || section.custom?.length || section.history?.length ? <table className="mt-1 w-full text-xs"><thead className="text-left text-zinc-500"><tr><th className="py-1">Product</th><th>Choice</th><th className="text-right">Qty</th><th className="text-right">Unit (approx AED)</th></tr></thead><tbody>
                {section.items.map((item, itemIndex) => <tr key={itemIndex} className="border-t border-zinc-100"><td className="py-1.5 font-medium text-zinc-900">{item.name}{item.note ? <span className="block font-normal text-zinc-500">{item.note}</span> : null}</td><td>{[item.variant_row_id, item.category_row_id, item.price_column, item.workstation_size_id, ...Object.entries(item.modular_quantities ?? {}).filter(([, qty]) => qty > 0).map(([id, qty]) => `${id} × ${qty}`), ...(item.linked ?? []).map((link) => `+ ${link.variant_row_id ?? link.category_row_id ?? "linked"} × ${link.qty}`), ...(item.finishes ?? []).map((finish) => `${finish.group ?? "Finish"}: ${[finish.code, finish.name].filter(Boolean).join(" ") || finish.material_id}`), discountText(item.discount), item.history_id ? "as quoted before" : ""].filter(Boolean).join(" · ") || "-"}</td><td className="text-right">{item.qty}</td><td className="text-right">{item.unit_price_aed ? money(item.unit_price_aed) : item.unit_price ?? "-"}</td></tr>)}
                {(section.history ?? []).map((item, itemIndex) => <tr key={`h${itemIndex}`} className="border-t border-zinc-100"><td className="py-1.5 font-medium text-zinc-900">{item.name}{item.note ? <span className="block font-normal text-zinc-500">{item.note}</span> : null}</td><td>From this client&apos;s history (old price, discount and picture)</td><td className="text-right">{item.qty ?? "as before"}</td><td className="text-right">{item.unit_price ? `${item.currency ?? ""} ${money(item.unit_price)}` : "-"}</td></tr>)}
                {(section.custom ?? []).map((item, itemIndex) => <tr key={`c${itemIndex}`} className="border-t border-zinc-100"><td className="py-1.5 font-medium text-zinc-900">{item.name}{item.note ? <span className="block font-normal text-zinc-500">{item.note}</span> : null}</td><td>{["Manual item", item.brand, item.code, item.size, discountText(item.discount)].filter(Boolean).join(" · ")}</td><td className="text-right">{item.qty}</td><td className="text-right">{item.currency} {money(item.unit_price)}</td></tr>)}
              </tbody></table> : null}
            </div>)}
          </div>
          {payload.skipped?.length ? <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-3">
            <h3 className="text-sm font-semibold text-amber-900">Add these by hand ({payload.skipped.length})</h3>
            <p className="text-xs text-amber-800">Claude picked these but they could not be priced, so they are not added and not in the total.</p>
            <ul className="mt-1 list-disc pl-5 text-xs text-amber-900">{payload.skipped.map((item, index) => <li key={index}>{item.section}: {item.name} × {item.qty}. {item.reason}{item.note ? ` (${item.note})` : ""}</li>)}</ul>
          </div> : null}
        </section>
        {draft.status === "pending" && payload.new_quote ? <QuotePicksNewQuote draftId={draft.id} sections={payload.sections.map((section) => ({ title: section.title, kind: pickSectionPlacement(section) }))} newQuote={payload.new_quote} salespeople={salespeople} defaultSalespersonId={defaultSalesperson(payload, salespeople, user.id)} addByHand={(payload.skipped ?? []).map((item) => `${item.name} × ${item.qty}`)} /> : null}
        {draft.status === "pending" ? <QuotePicksApply draftId={draft.id} sections={payload.sections.map((section) => ({ title: section.title, kind: pickSectionPlacement(section) }))} quotations={((quotations ?? []) as Array<{ id: string; quotation_no: string | null; title: string | null; revision_no: number | null }>).map((row) => ({ id: row.id, label: [row.quotation_no, row.title].filter(Boolean).join(" · ") || "Untitled quotation" }))} /> : <div className="flex flex-wrap items-center gap-3"><p className="text-sm text-zinc-500">These picks were already {draft.status}.</p>{draft.status === "applied" && draft.applied_record_id ? <Link href={`/quotations/${draft.applied_record_id}/local-builder`} className="inline-flex h-9 items-center rounded-md bg-emerald-800 px-4 text-sm font-semibold text-white">Open quotation</Link> : null}</div>}
      </>}
    </div>
  </ErpAppShell>;
}

/** The sales person named in chat, else the signed-in person when they are a sales manager, else none. */
function defaultSalesperson(payload: QuotePicksPayload, people: Array<{ id: string; label: string }>, userId: string): string {
  const named = payload.new_quote?.salesperson?.trim().toLowerCase();
  const byName = named ? people.find((person) => person.label.toLowerCase() === named) ?? people.find((person) => person.label.toLowerCase().includes(named)) : null;
  return byName?.id ?? people.find((person) => person.id === userId)?.id ?? "";
}
