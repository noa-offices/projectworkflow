"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { addPickSectionAction, finishQuotePicksAction, type PickSectionResult } from "@/app/quotations/claude-picks/actions";

type Option = { id: string; label: string };

/** Choose one of your draft quotations and add Claude's picks to it, section by section. */
export function QuotePicksApply({ draftId, sections, quotations }: { draftId: string; sections: Array<{ title: string; kind: string }>; quotations: Option[] }) {
  const [quotationId, setQuotationId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState<PickSectionResult["failed"]>([]);
  const [doneId, setDoneId] = useState("");
  const router = useRouter();

  const apply = async () => {
    if (busy || !quotationId) { setMessage("Choose a quotation first."); return; }
    if (!window.confirm(`Add ${sections.length} section${sections.length === 1 ? "" : "s"} of products to this quotation? Close the quotation in the builder first.`)) return;
    setBusy(true); setFailed([]);
    const problems: PickSectionResult["failed"] = [];
    let added = 0;
    let parent: string | null = null;
    try {
      for (let index = 0; index < sections.length; index += 1) {
        setMessage(`Adding section ${index + 1} of ${sections.length}: ${sections[index].title}...`);
        const result = await addPickSectionAction(draftId, quotationId, index, sections[index].kind === "sub" ? parent : null);
        if (sections[index].kind === "main") parent = result.sectionId;
        added += result.added;
        problems.push(...result.failed);
      }
      if (!added) {
        setMessage("Nothing was added to the quotation, so these picks stay open. The reasons are below.");
        setFailed(problems);
        return;
      }
      await finishQuotePicksAction(draftId, quotationId);
      setMessage(`${added} product${added === 1 ? "" : "s"} added.${problems.length ? " Some need your attention:" : " Opening the quotation..."}`);
      setFailed(problems);
      setDoneId(quotationId);
      // Straight to the builder when everything went in; stay here when something needs adding by hand.
      if (!problems.length) router.push(`/quotations/${quotationId}/local-builder`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not add the picks.");
      setFailed(problems);
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-xs font-semibold text-zinc-700">Add to quotation
          <select value={quotationId} onChange={(event) => setQuotationId(event.target.value)} disabled={busy || Boolean(doneId)} className="h-9 min-w-72 rounded-md border border-zinc-200 bg-white px-3 text-sm">
            <option value="">Choose a draft quotation</option>
            {quotations.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
        </label>
        <button type="button" disabled={busy || Boolean(doneId)} onClick={() => void apply()} className="h-9 rounded-md bg-emerald-800 px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Adding..." : "Add to this quotation"}</button>
        <Link href="/quotations" className="text-xs font-semibold text-emerald-900">Create a new quotation first</Link>
      </div>
      {message ? <p className="text-sm font-semibold text-zinc-800">{message}</p> : null}
      {failed.length ? <ul className="list-disc pl-5 text-xs text-red-700">{failed.map((item, index) => <li key={index}>{item.name}: {item.reason}</li>)}</ul> : null}
      {doneId ? <Link href={`/quotations/${doneId}/local-builder`} className="inline-flex text-sm font-semibold text-emerald-900">Open the quotation</Link> : null}
    </div>
  );
}
