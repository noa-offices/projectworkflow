"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createQuotationForPicksAction, type PickSectionResult } from "@/app/quotations/claude-picks/actions";
import { quotePicksSummary, runQuotePicks } from "@/components/quotations/quote-picks-runner";
import type { QuotePickNewQuote } from "@/lib/products/quote-picks-draft";

type Person = { id: string; label: string };

/** Claude's picks for a new quotation: check the client, reference and sales person, then one press creates the Draft quotation and adds the picks. */
export function QuotePicksNewQuote({ draftId, sections, newQuote, salespeople, defaultSalespersonId, addByHand }: {
  draftId: string;
  sections: Array<{ title: string; kind: string }>;
  newQuote: QuotePickNewQuote;
  salespeople: Person[];
  defaultSalespersonId: string;
  addByHand: string[];
}) {
  const [clientName, setClientName] = useState(newQuote.client_name);
  const [reference, setReference] = useState(newQuote.reference);
  const [salespersonId, setSalespersonId] = useState(defaultSalespersonId);
  const [contactName, setContactName] = useState(newQuote.contact_person ?? "");
  const [contactPhone, setContactPhone] = useState(newQuote.phone ?? "");
  const [contactEmail, setContactEmail] = useState(newQuote.email ?? "");
  const [location, setLocation] = useState(newQuote.location ?? newQuote.city ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState<PickSectionResult["failed"]>([]);
  const [quotationId, setQuotationId] = useState("");
  const router = useRouter();

  const create = async () => {
    if (busy || quotationId) return;
    if (!reference.trim()) { setMessage("Enter the project or reference name."); return; }
    if (!salespersonId) { setMessage("Choose the sales person."); return; }
    setBusy(true); setFailed([]); setMessage(newQuote.client_id ? "Creating the quotation..." : "Creating the client and the quotation...");
    try {
      const created = await createQuotationForPicksAction(draftId, {
        clientId: newQuote.client_id, clientName, reference, salespersonId, contactName, contactPhone, contactEmail, location, city: newQuote.city,
      });
      if ("error" in created) { setMessage(created.error); return; }
      setQuotationId(created.quotationId);
      const run = await runQuotePicks(draftId, created.quotationId, sections, setMessage);
      setFailed(run.problems);
      if (!run.finished) { setMessage("The quotation was created, but no product could be added. The reasons are below."); return; }
      router.push(`/quotations/${created.quotationId}/local-builder?message=${encodeURIComponent(quotePicksSummary(run, addByHand))}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not create the quotation.");
    } finally { setBusy(false); }
  };

  const input = "h-9 rounded-md border border-zinc-200 bg-white px-3 text-sm";
  return (
    <div className="space-y-3 rounded-lg border border-emerald-200 bg-white p-4 shadow-sm">
      <h3 className="text-sm font-semibold text-zinc-950">New quotation for these picks</h3>
      <p className="text-xs text-zinc-500">{newQuote.client_id ? "Existing client." : "New client: if a client with this exact name already exists, that client is used instead."} The quotation is created as a Draft with the app&apos;s own number.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="grid gap-1 text-xs font-semibold text-zinc-700">Client
          <input value={clientName} onChange={(event) => setClientName(event.target.value)} disabled={busy || Boolean(newQuote.client_id) || Boolean(quotationId)} className={input} />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-zinc-700">Project / Reference Name
          <input value={reference} onChange={(event) => setReference(event.target.value)} disabled={busy || Boolean(quotationId)} className={input} />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-zinc-700">Sales Person
          <select value={salespersonId} onChange={(event) => setSalespersonId(event.target.value)} disabled={busy || Boolean(quotationId)} className={input}>
            <option value="">Select Sales Manager</option>
            {salespeople.map((person) => <option key={person.id} value={person.id}>{person.label}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-semibold text-zinc-700">Attention / Contact
          <input value={contactName} onChange={(event) => setContactName(event.target.value)} disabled={busy || Boolean(quotationId)} className={input} />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-zinc-700">Phone / Mobile
          <input value={contactPhone} onChange={(event) => setContactPhone(event.target.value)} disabled={busy || Boolean(quotationId)} className={input} />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-zinc-700">Email
          <input value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} disabled={busy || Boolean(quotationId)} className={input} />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-zinc-700">Location
          <input value={location} onChange={(event) => setLocation(event.target.value)} disabled={busy || Boolean(quotationId)} className={input} />
        </label>
      </div>
      <button type="button" disabled={busy || Boolean(quotationId)} onClick={() => void create()} className="h-9 rounded-md bg-emerald-800 px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Working..." : "Create quotation and add"}</button>
      {message ? <p className="text-sm font-semibold text-zinc-800">{message}</p> : null}
      {failed.length ? <ul className="list-disc pl-5 text-xs text-red-700">{failed.map((item, index) => <li key={index}>{item.name}: {item.reason}</li>)}</ul> : null}
      {quotationId && !busy ? <a href={`/quotations/${quotationId}/local-builder`} className="inline-flex text-sm font-semibold text-emerald-900">Open the quotation</a> : null}
    </div>
  );
}
