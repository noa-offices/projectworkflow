"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { BrandPriceCheckProduct } from "@/lib/products/brand-price-check-draft";
import { applyBrandPriceCheckProductAction, finishBrandPriceCheckAction } from "@/components/products/brand-price-check-actions";

type ReviewProduct = Pick<BrandPriceCheckProduct, "templateId" | "name" | "result" | "changes" | "note">;
type Outcome = { name: string; ok: boolean; message: string };

const money = (value: number, currency: string) => `${currency} ${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Claude's price check for a whole brand: a summary, and one button that saves the new prices and marks the products checked. */
export function BrandPriceCheckReview({ draftId, title, releaseEffectiveFrom, products, canManage }: { draftId: string; title: string; releaseEffectiveFrom: string; products: ReviewProduct[]; canManage: boolean }) {
  const router = useRouter();
  const changed = products.filter((item) => item.result === "changed");
  const matches = products.filter((item) => item.result === "matches");
  const notFound = products.filter((item) => item.result === "not_found");
  const toApply = [...changed, ...matches];
  const priceCount = changed.reduce((sum, item) => sum + item.changes.length, 0);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const [finished, setFinished] = useState(false);
  const [open, setOpen] = useState<"changed" | "matches" | "not_found" | null>(changed.length ? "changed" : null);

  const run = async () => {
    if (busy || !toApply.length) return;
    if (!window.confirm(`Save ${priceCount} new price${priceCount === 1 ? "" : "s"} and mark ${toApply.length} product${toApply.length === 1 ? "" : "s"} as checked for the price list of ${releaseEffectiveFrom}?`)) return;
    setBusy(true); setOutcomes([]);
    const results: Outcome[] = [];
    for (const [index, product] of toApply.entries()) {
      setProgress(`Working on ${index + 1} of ${toApply.length}: ${product.name}`);
      try {
        const outcome = await applyBrandPriceCheckProductAction(draftId, product.templateId);
        results.push({ name: product.name, ok: outcome.ok, message: outcome.message });
      } catch (error) {
        results.push({ name: product.name, ok: false, message: error instanceof Error ? error.message : "Could not finish this product." });
      }
    }
    setOutcomes(results);
    const failed = results.filter((item) => !item.ok).length;
    if (!failed) {
      try { await finishBrandPriceCheckAction(draftId); setFinished(true); } catch (error) { results.push({ name: "Price check", ok: false, message: error instanceof Error ? error.message : "Could not close the price check." }); setOutcomes([...results]); }
    }
    setProgress(failed ? `${results.length - failed} done, ${failed} need a look (listed below). Fix them with Update prices, then press the button again; finished products are only marked again.` : `All ${results.length} products are done.`);
    setBusy(false);
    router.refresh();
  };

  const section = (key: "changed" | "matches" | "not_found", label: string, count: number) => (
    <button type="button" onClick={() => setOpen(open === key ? null : key)} className="flex w-full items-center justify-between rounded-md border border-zinc-200 bg-white px-3 py-2 text-left text-sm font-semibold text-zinc-800 hover:border-emerald-600">
      <span>{label}</span><span className="text-xs font-normal text-zinc-500">{count} {open === key ? "▲" : "▼"}</span>
    </button>
  );

  return (
    <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-4 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">Price check from Claude</p>
      <p className="mt-1 text-base font-semibold text-zinc-950">{title}</p>
      <p className="mt-1 text-sm text-zinc-700">Claude compared each product with the price list of {releaseEffectiveFrom}. Nothing is saved until you press the button.</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        <div className="rounded-md bg-white p-3"><p className="text-2xl font-semibold text-zinc-950">{matches.length}</p><p className="text-xs text-zinc-600">Prices match</p></div>
        <div className="rounded-md bg-white p-3"><p className="text-2xl font-semibold text-amber-700">{changed.length}</p><p className="text-xs text-zinc-600">New prices ({priceCount} lines)</p></div>
        <div className="rounded-md bg-white p-3"><p className="text-2xl font-semibold text-red-700">{notFound.length}</p><p className="text-xs text-zinc-600">Not found, check by hand</p></div>
      </div>
      <div className="mt-3 space-y-2">
        {section("changed", "New prices", changed.length)}
        {open === "changed" ? <div className="max-h-96 overflow-auto rounded-md border border-zinc-200 bg-white"><table className="w-full text-xs"><thead className="sticky top-0 bg-zinc-50 text-left text-zinc-600"><tr><th className="p-2">Product</th><th className="p-2">Price</th><th className="p-2 text-right">Old</th><th className="p-2 text-right">New</th></tr></thead><tbody>
          {changed.flatMap((product) => product.changes.map((change) => <tr key={product.templateId + change.key} className="border-t border-zinc-100"><td className="p-2 font-medium text-zinc-900">{change.row}</td><td className="p-2 text-zinc-600">{change.column}</td><td className="p-2 text-right text-zinc-500">{money(change.oldPrice, change.currency)}</td><td className={`p-2 text-right font-semibold ${change.newPrice > change.oldPrice ? "text-red-700" : "text-emerald-800"}`}>{money(change.newPrice, change.currency)}</td></tr>))}
        </tbody></table></div> : null}
        {section("not_found", "Not found in the price list", notFound.length)}
        {open === "not_found" ? <ul className="max-h-72 space-y-1 overflow-auto rounded-md border border-zinc-200 bg-white p-3 text-xs">{notFound.map((product) => <li key={product.templateId}><b>{product.name}</b>{product.note ? `: ${product.note}` : ""}</li>)}</ul> : null}
        {section("matches", "Prices match", matches.length)}
        {open === "matches" ? <p className="max-h-72 overflow-auto rounded-md border border-zinc-200 bg-white p-3 text-xs text-zinc-700">{matches.map((product) => product.name).join(", ")}</p> : null}
      </div>
      {canManage && !finished ? <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy || !toApply.length} onClick={() => void run()} className="rounded-md bg-emerald-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Working..." : `Save ${priceCount} new prices and mark ${toApply.length} products checked`}</button>
        <span className="text-xs text-zinc-600">Not found products stay due.</span>
      </div> : null}
      {!canManage ? <p className="mt-3 text-xs text-zinc-600">Only brand price approvers can save these prices.</p> : null}
      {progress ? <p className="mt-3 text-sm font-semibold text-zinc-800">{progress}</p> : null}
      {outcomes.some((item) => !item.ok) ? <ul className="mt-2 space-y-1 text-xs text-red-800">{outcomes.filter((item) => !item.ok).map((item) => <li key={item.name}><b>{item.name}</b>: {item.message}</li>)}</ul> : null}
    </div>
  );
}
