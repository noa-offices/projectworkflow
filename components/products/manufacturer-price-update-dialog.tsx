"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { compareManufacturerUpdate, type ManufacturerPriceDifference, type ManufacturerUpdateDiff, type ManufacturerUpdateWorkspace } from "@/lib/products/manufacturer-update-diff";
import { manufacturerPricePatchKey } from "@/lib/products/manufacturer-price-patches";
import { defaultManufacturerPriceSelection, formatManufacturerPrice, manufacturerPriceNeedsReview, manufacturerReviewContext, manufacturerReviewTitle, selectedManufacturerPricePatches } from "@/lib/products/manufacturer-price-review";
import { parseSmartProductJsonImport, type SmartProductJsonImportResult } from "@/lib/products/smart-product-json-import";
import { buildPriceUpdateKit, PRICE_UPDATE_KIT_FORM_NOTE } from "@/lib/products/price-update-kit";
import type { ProductTemplatePricingIdGaps } from "@/lib/products/product-template-form-smart-workspace";
import { getManualPriceCheckReleaseAction } from "@/components/products/manual-price-check-actions";
import { pricesOnlyCheckDefaultReason } from "@/lib/products/prices-only-check-selection";

type ApplyResult = { ok: true } | { ok: false; message: string };

const sectionClass = "rounded-lg border border-zinc-200 bg-white p-4";
const priceFieldLabel = (field: ManufacturerPriceDifference["field"]) => field === "default_price" ? "Default Price" : field === "additional_price" ? "Additional Price" : "Price";

function validationMessage(result: SmartProductJsonImportResult | null) {
  if (!result || result.kind === "valid") return null;
  if (result.kind === "validation") return result.validation.errors.map((issue) => `${issue.path}: ${issue.message}`).join(" ");
  return result.message;
}

function countFields(diff: ManufacturerUpdateDiff) {
  const counts = new Map<string, number>();
  Object.values(diff.sections).flatMap((section) => section.matchedItems).flatMap((item) => item.nonPriceDifferences).forEach((item) => counts.set(item.field, (counts.get(item.field) ?? 0) + 1));
  return [...counts.entries()];
}

export function ManufacturerPriceUpdateDialog({ current, historyBrandId, initialRawJson, onApply, onClose }: { initialRawJson?: string; current: ManufacturerUpdateWorkspace & { idGaps?: ProductTemplatePricingIdGaps }; historyBrandId?: string; onApply: (patches: ManufacturerPriceDifference[], checkRelease: string | null) => ApplyResult; onClose: () => void }) {
  const [rawJson, setRawJson] = useState(initialRawJson ?? "");
  const [result, setResult] = useState<SmartProductJsonImportResult | null>(null);
  const [diff, setDiff] = useState<ReturnType<typeof compareManufacturerUpdate> | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [checkChoice, setCheckChoice] = useState<boolean | null>(null);
  const [manualRelease, setManualRelease] = useState<{ id: string; effectiveFrom: string; brandId: string } | null>(null);
  useEffect(() => {
    if (!historyBrandId) return;
    let active = true;
    void getManualPriceCheckReleaseAction(historyBrandId).then((release) => {
      if (active) setManualRelease(release ? { ...release, brandId: historyBrandId } : null);
    }).catch((error: unknown) => {
      console.error("Could not load the manual price release", error);
    });
    return () => { active = false; };
  }, [historyBrandId]);
  const [applyError, setApplyError] = useState("");
  const [copyResult, setCopyResult] = useState<{ kit: ReturnType<typeof buildPriceUpdateKit>; copied: boolean } | null>(null);
  const fallbackRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (copyResult && !copyResult.copied) {
      fallbackRef.current?.focus();
      fallbackRef.current?.select();
    }
  }, [copyResult]);

  async function copyPriceUpdateKit() {
    const kit = buildPriceUpdateKit(current.draft, { templateName: current.draft.template.templateName, idGaps: current.idGaps });
    try {
      await navigator.clipboard.writeText(kit.text);
      setCopyResult({ kit, copied: true });
    } catch {
      setCopyResult({ kit, copied: false });
    }
  }
  const changedRows = useMemo(() => diff ? Object.values(diff.sections).flatMap((section) => section.matchedItems).flatMap((item) => item.priceFields.filter((field) => field.priceChanged).map((field) => ({ item, field }))) : [], [diff]);
  const flaggedSelected = changedRows.filter(({ field }) => manufacturerPriceNeedsReview(field) && selected.has(manufacturerPricePatchKey(field))).length;
  const unselectedRed = changedRows.filter(({ field }) =>
    field.warnings?.some(({ tone }) => tone === "red") && !selected.has(manufacturerPricePatchKey(field))).length;
  const release = manualRelease?.brandId === historyBrandId ? manualRelease : null;
  const checkReason = diff ? pricesOnlyCheckDefaultReason(diff.coverage.unmatched, diff.summary.notFoundInImportedSource, unselectedRed) : null;
  const markChecked = checkChoice ?? !checkReason;
  const validate = () => {
    const next = parseSmartProductJsonImport(rawJson, { pricesOnly: true }); setResult(next); setApplyError("");
    setCheckChoice(null);
    if (next.kind !== "valid" || !next.validation.draft) { setDiff(null); setSelected(new Set()); return; }
    const comparison = compareManufacturerUpdate(current, next.validation.draft);
    setDiff(comparison);
    setSelected(defaultManufacturerPriceSelection(comparison));
  };
  const initialValidated = useRef(false);
  // A price draft from Claude arrives pasted: show its old-vs-new review straight away. Nothing applies until the person chooses.
  useEffect(() => { if (initialValidated.current || !initialRawJson) return; initialValidated.current = true; validate(); });
  const apply = () => {
    const patches = diff ? selectedManufacturerPricePatches(diff, selected) : [];
    const response = onApply(patches, markChecked && release ? release.id : null);
    if (!response.ok) { setApplyError(response.message); return; }
    onClose();
  };
  return <div role="dialog" aria-modal="true" aria-label="Manufacturer Prices Only update" className="fixed inset-0 z-[80] flex items-center justify-center bg-zinc-950/50 p-3 sm:p-4">
    <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-zinc-50 shadow-xl">
      <div className="flex items-start justify-between gap-3 border-b border-zinc-200 bg-white p-5"><div><h2 className="text-lg font-semibold">Manufacturer Price Update</h2><p className="mt-1 text-xs text-zinc-500">Scope: Prices Only · Nothing is saved automatically.</p></div><button type="button" onClick={onClose} className="text-sm font-semibold text-zinc-700">Cancel</button></div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
        <section className={`${sectionClass} mb-4 space-y-2 text-sm`}>
          <button type="button" aria-label="Copy for AI price update" className="rounded border border-zinc-300 px-3 py-2 text-sm font-semibold" onClick={copyPriceUpdateKit}>Copy for AI price update</button>
          <p className="text-xs text-zinc-600">{PRICE_UPDATE_KIT_FORM_NOTE}</p>
          <p className="text-xs text-zinc-600">The template default unit price is outside Prices Only. Edit it directly in the template form.</p>
          {copyResult ? <>
            <p role="status" className="text-xs text-zinc-700">
              {copyResult.copied ? "Copied." : "Copy the selected text to use the kit."}{" "}
              {copyResult.kit.stats.rows.toLocaleString()} rows, {copyResult.kit.stats.priceCells.toLocaleString()} prices, {copyResult.kit.stats.characters.toLocaleString()} JSON characters
            </p>
            {copyResult.kit.warnings.filter((warning) => warning !== PRICE_UPDATE_KIT_FORM_NOTE).map((warning) =>
              <p key={warning} className="text-xs text-amber-900">{warning}</p>
            )}
            {!copyResult.copied ? (
              <textarea ref={fallbackRef} readOnly value={copyResult.kit.text} aria-label="AI price update kit" className="h-32 w-full rounded-md border border-zinc-300 bg-zinc-50 p-3 font-mono text-xs" />
            ) : null}
          </> : null}
        </section>
        {!diff ? <><textarea value={rawJson} onChange={(event) => { setRawJson(event.target.value); setResult(null); setApplyError(""); }} aria-label="Manufacturer price update JSON" className="min-h-72 w-full rounded-md border border-zinc-300 bg-white p-3 font-mono text-xs" />{validationMessage(result) ? <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900">{validationMessage(result)}</p> : null}<button type="button" onClick={validate} className="mt-3 rounded-md bg-emerald-900 px-3 py-2 text-sm font-semibold text-white">Validate and Compare</button></> : <div className="space-y-3">
          <section className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950">
            <p className="font-semibold">Prices Only comparison</p>
            <p className="mt-1 text-xs">{diff.coverage.total} considered &middot; {diff.coverage.changed} changed prices &middot; {diff.coverage.unchanged} unchanged prices &middot; {diff.coverage.unmatched} unmatched &middot; {diff.coverage.ignored} ignored</p>
          </section>
          <details className={sectionClass}>
            <summary className="cursor-pointer text-sm font-semibold">Price Changes ({changedRows.length})</summary>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="rounded border border-zinc-300 px-2 py-1 text-xs font-semibold" onClick={() => setSelected(defaultManufacturerPriceSelection(diff))}>Select all price changes</button>
              <button type="button" className="rounded border border-zinc-300 px-2 py-1 text-xs font-semibold" onClick={() => setSelected(defaultManufacturerPriceSelection(diff, true))}>Select all including flagged</button>
              <button type="button" onClick={() => setSelected(new Set())} className="rounded border border-zinc-300 px-2 py-1 text-xs font-semibold">Clear all</button>
            </div>
            <div className="mt-3 space-y-2">
              {changedRows.map(({ item, field }) => {
                const key = manufacturerPricePatchKey(field);
                const supported = !field.currencyChanged;
                return <label key={key} className={`flex items-start gap-3 rounded-md border p-3 ${supported ? "border-zinc-200" : "border-amber-200 bg-amber-50"}`}>
                  <input type="checkbox" checked={supported && selected.has(key)} disabled={!supported} onChange={(event) => setSelected((current) => { const next = new Set(current); if (event.target.checked) next.add(key); else next.delete(key); return next; })} />
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold">{manufacturerReviewTitle(item.existing.supplierCode ?? item.incoming.referenceCode, item.existing.displayName)}</span>
                    <span className="block text-xs text-zinc-500">{manufacturerReviewContext(item.existing.groupName, item.existing.subgroupName, field.columnLabel ?? priceFieldLabel(field.field))}</span>
                    <span className="mt-1 block text-sm">{formatManufacturerPrice(field.currentValue, field.currentCurrency)} &rarr; {formatManufacturerPrice(field.incomingValue, field.incomingCurrency)}</span>
                    {field.warnings?.map(({ label, tone, reason }) => <span key={label} className="mt-1 block text-xs"><span className={`rounded px-1.5 py-0.5 font-semibold ${tone === "red" ? "bg-red-100 text-red-900" : "bg-amber-100 text-amber-900"}`}>{label}</span> {reason}</span>)}
                    {field.currencyChanged ? <span className="mt-1 block text-xs font-semibold text-amber-800">Currency differs. Prices Only skips this price.</span> : null}
                  </span>
                </label>;
              })}
              {!changedRows.length ? <p className="text-sm text-zinc-500">No price changes detected.</p> : null}
            </div>
          </details>
          {diff.notApplied.length ? <details className={sectionClass} open>
            <summary className="cursor-pointer text-sm font-semibold">Not matched - not applied ({diff.notApplied.length})</summary>
            <ul className="mt-3 space-y-2 text-xs">
              {diff.notApplied.map(({ label, reason }, index) => <li key={index}><span className="font-semibold">{label}</span> &middot; {reason}</li>)}
            </ul>
          </details> : null}
          <details className={sectionClass}><summary className="cursor-pointer text-sm font-semibold">Other Differences Ignored — {diff.summary.nonPriceDifferences + diff.summary.structuralDifferences}</summary><div className="mt-3 space-y-1 text-xs">{countFields(diff).map(([field, count]) => <p key={field}>{count} {field} difference{count === 1 ? "" : "s"}</p>)}{Object.values(diff.sections).flatMap((section) => section.structuralDifferences).map((item, index) => <p key={`${item.pricingType}-${item.incomingGroupId}-${index}`} className="text-amber-800">Structural difference: {item.detail} Manual review required.</p>)}{diff.deferredSections.map((item) => <p key={item.section}>{item.count} material suggestion{item.count === 1 ? "" : "s"} deferred.</p>)}</div></details>
        </div>}
      </div>
      {diff ? <div className="flex items-center justify-between gap-3 border-t border-zinc-200 bg-white p-4"><div><p className="text-xs text-zinc-600">{selected.size} selected, {flaggedSelected} flagged selected · normal Save Template/Add Template is still required.</p>{release ? <div className="mt-2 space-y-1"><label className="flex items-start gap-2 text-xs text-zinc-800"><input type="checkbox" checked={markChecked} onChange={(event) => setCheckChoice(event.target.checked)} /> Also mark this product as price-checked for release {release.effectiveFrom} when I save</label>{checkReason ? <p className="text-xs text-zinc-600">{checkReason}</p> : null}</div> : null}{applyError ? <p role="alert" className="mt-1 text-xs font-semibold text-red-700">{applyError}</p> : null}</div><div className="flex gap-2"><button type="button" onClick={() => { setDiff(null); setResult(null); setSelected(new Set()); setApplyError(""); }} className="rounded-md border border-zinc-300 px-3 py-2 text-sm font-semibold">Back</button><button type="button" disabled={!selected.size} onClick={apply} className="rounded-md bg-emerald-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Apply Selected Prices ({selected.size})</button></div></div> : null}
    </div>
  </div>;
}
