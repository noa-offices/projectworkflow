"use client";

/* Short-lived private links and saved pictures are shown with a native image element. */
/* eslint-disable @next/next/no-img-element */

import { useMemo, useState } from "react";
import type { ProductTemplateDraft } from "@/lib/products/product-template-draft";
import { applyTemplateChangePatches, isRowChangePatch, templateChangeKey, type TemplateChangePatch } from "@/lib/products/template-change-patches";
import { isProductChangePatch, planProductChanges, type ProductChangeContext, type ProductChangePatch, type ProductChangePlan } from "@/lib/products/template-product-changes";
import { isApplicabilityPatch, planApplicabilityChanges, type ApplicabilityResult } from "@/lib/products/template-applicability-changes";
import type { SmartSetupReviewRoutingPlan } from "@/lib/products/smart-product-review-routing";
import { claudeRowImageTargets, claudeRowImageTicked, type ClaudeRowImage, type ClaudeRowImageTarget } from "@/lib/products/template-change-images";

export type ClaudeTemplateChanges = {
  title: string; patches: TemplateChangePatch[]; images: ClaudeRowImage[];
  /** @product-N photos uploaded to the draft (short-lived private links). */
  productPhotos?: ClaudeRowImage[];
  /** The form as it is: sub categories, which Image slots hold a photo, sub category photos. Without it, product-level changes are not shown. */
  productContext?: ProductChangeContext;
  /** Puts ticked sub categories and photos into the form (nothing is saved before Save Changes). */
  onApplyProduct?: (plan: ProductChangePlan, photoUrls: Record<string, string>) => Promise<{ placed: number; failed: number }>;
  /** Told once something from the draft was used, so Save Changes marks the draft applied (a save that used nothing leaves it open). */
  onUsed?: () => void;
};

/**
 * Edit in Smart Setup, opened from a Claude "changes" draft for a saved product: lists each change
 * (current and new) and each row photo (saved picture beside Claude's). The person ticks what to use
 * and presses Use ticked; that only changes this review. Nothing is saved until Save Changes.
 */
export function ClaudeTemplateChangesPanel({ changes, draft, plan, savedPictures, onUse }: {
  changes: ClaudeTemplateChanges;
  draft: ProductTemplateDraft;
  plan: SmartSetupReviewRoutingPlan | null;
  savedPictures: Readonly<Record<string, { previewUrl: string | null }>>;
  onUse: (nextDraft: ProductTemplateDraft | null, images: ClaudeRowImageTarget[], rules: ApplicabilityResult[]) => Promise<{ placed: number; failed: number }>;
}) {
  // Current and new values come from the review as it opened (the saved product).
  const [openedDraft] = useState(draft);
  const rowPatches = useMemo(() => changes.patches.filter(isRowChangePatch), [changes.patches]);
  const productPatches = useMemo(() => changes.patches.filter((patch): patch is ProductChangePatch => isProductChangePatch(patch)), [changes.patches]);
  const rulePatches = useMemo(() => changes.patches.filter(isApplicabilityPatch), [changes.patches]);
  const [openedPlan] = useState(plan);
  const rulePreview = useMemo(() => rulePatches.length && openedPlan ? planApplicabilityChanges(openedDraft, openedPlan.routes, rulePatches) : { lines: [], refused: [], results: [] }, [openedDraft, openedPlan, rulePatches]);
  const [openedContext] = useState(changes.productContext);
  const rowPreview = useMemo(() => applyTemplateChangePatches(structuredClone(openedDraft) as unknown as Record<string, unknown>, rowPatches), [openedDraft, rowPatches]);
  const productPreview = useMemo(() => openedContext && productPatches.length ? planProductChanges(productPatches, openedContext) : { lines: [], refused: productPatches.length ? ["Sub category and photo changes can't be shown here; open the product from its draft link again."] : [] }, [openedContext, productPatches]);
  const preview = useMemo(() => ({ lines: [...productPreview.lines, ...rowPreview.lines, ...rulePreview.lines], refused: [...productPreview.refused, ...rowPreview.refused, ...rulePreview.refused] }), [productPreview, rowPreview, rulePreview]);
  const photoUrls = useMemo(() => Object.fromEntries((changes.productPhotos ?? []).map((photo) => [photo.rowId, photo.url])), [changes.productPhotos]);
  const placement = useMemo(() => claudeRowImageTargets(openedDraft, changes.images, savedPictures), [openedDraft, changes.images, savedPictures]);
  const [lineChoices, setLineChoices] = useState<Record<string, boolean>>({});
  const [imageChoices, setImageChoices] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const lineTicked = (key: string) => lineChoices[key] ?? true;
  const tickedLines = preview.lines.filter((line) => lineTicked(line.key));
  const tickedImages = placement.targets.filter((target) => claudeRowImageTicked(target, imageChoices));
  const replacing = placement.targets.filter((target) => target.savedUrl).length;
  const setAllImages = (value: boolean) => setImageChoices(Object.fromEntries(placement.targets.map((target) => [target.rowId, value])));

  const use = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const keys = new Set(tickedLines.map((line) => line.key));
      const patches = rowPatches.filter((patch) => keys.has(templateChangeKey(patch)));
      const productTicked = productPatches.filter((patch) => keys.has(templateChangeKey(patch)));
      let nextDraft: ProductTemplateDraft | null = null;
      if (patches.length) {
        const body = structuredClone(draft) as unknown as Record<string, unknown>;
        applyTemplateChangePatches(body, patches);
        nextDraft = body as unknown as ProductTemplateDraft;
      }
      const rules = rulePreview.results.filter((result) => keys.has(`rules:${result.groupId}`));
      const result = await onUse(nextDraft, tickedImages, rules);
      // Product-level changes go to the form (sub categories, photos); a sub category photo on an unticked photo is left out.
      const product = productTicked.length && openedContext && changes.onApplyProduct ? await changes.onApplyProduct(planProductChanges(productTicked, openedContext).plan, photoUrls) : { placed: 0, failed: 0 };
      const used = patches.length + productTicked.length + rules.length;
      const placed = result.placed + product.placed; const failed = result.failed + product.failed;
      if (used || placed) changes.onUsed?.();
      setDone(`Used ${used} change${used === 1 ? "" : "s"} and ${placed} photo${placed === 1 ? "" : "s"}${failed ? ` (${failed} photo${failed === 1 ? "" : "s"} could not be loaded)` : ""}. Look them over below and in the form (sub categories, product photos), then press Save Changes. Nothing is saved before that.`);
    } finally {
      setBusy(false);
    }
  };

  return <section className="rounded-lg border-2 border-emerald-500 bg-white p-4" data-testid="claude-template-changes">
    <h3 className="text-sm font-semibold text-emerald-950">Changes from Claude: {changes.title}</h3>
    <p className="mt-1 text-xs text-zinc-600">Tick what to use, press Use ticked, check the review, then press Save Changes. Nothing is deleted. A row that already has a picture keeps it unless you tick its new photo.</p>
    {preview.refused.length ? <ul className="mt-2 list-disc pl-5 text-xs text-amber-800">{preview.refused.slice(0, 20).map((reason) => <li key={reason}>{reason} (left out)</li>)}</ul> : null}
    {preview.lines.length ? <div className="mt-3 overflow-x-auto"><table className="min-w-full text-xs"><thead><tr className="text-left text-zinc-500"><th className="py-1 pr-2">Use</th><th className="py-1 pr-2">Where</th><th className="py-1 pr-2">What</th><th className="py-1 pr-2">Current</th><th className="py-1">New</th></tr></thead><tbody>{preview.lines.map((line) => <tr key={line.key} className="border-t border-zinc-100 align-top"><td className="py-1 pr-2"><input type="checkbox" aria-label={`Use ${line.what} for ${line.where}`} checked={lineTicked(line.key)} disabled={Boolean(done)} onChange={(event) => setLineChoices((current) => ({ ...current, [line.key]: event.target.checked }))} /></td><td className="py-1 pr-2 text-zinc-700">{line.where}</td><td className="py-1 pr-2 font-medium">{line.what}</td><td className="max-w-[260px] py-1 pr-2 text-zinc-500">{line.current ?? "(empty)"}</td><td className="max-w-[260px] py-1 font-medium text-emerald-900">{line.new && photoUrls[line.new] ? <img src={photoUrls[line.new]} alt="New product photo from Claude" className="h-14 w-20 object-contain" /> : line.new ?? "(empty)"}</td></tr>)}</tbody></table></div> : null}
    {placement.targets.length ? <div className="mt-4">
      <div className="flex flex-wrap items-center gap-3 text-xs"><span className="font-semibold text-zinc-800">Row photos: {placement.targets.length}{replacing ? `, ${replacing} would replace a saved picture` : ""}</span><button type="button" disabled={Boolean(done)} onClick={() => setAllImages(true)} className="font-semibold text-emerald-800 disabled:opacity-50">Tick all</button><button type="button" disabled={Boolean(done)} onClick={() => setAllImages(false)} className="font-semibold text-zinc-600 disabled:opacity-50">Untick all</button></div>
      <div className="mt-2 grid max-h-[420px] grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-4 lg:grid-cols-6">{placement.targets.map((target) => <label key={target.rowId} className="flex flex-col gap-1 rounded-md border border-zinc-200 p-2 text-[11px]"><span className="flex items-start gap-1"><input type="checkbox" checked={claudeRowImageTicked(target, imageChoices)} disabled={Boolean(done)} onChange={(event) => setImageChoices((current) => ({ ...current, [target.rowId]: event.target.checked }))} /><span className="line-clamp-2 text-zinc-700">{target.label}</span></span><span className="flex gap-1">{target.savedUrl ? <span className="flex w-1/2 flex-col items-center"><img src={target.savedUrl} alt="Current picture" className="h-14 w-full object-contain" /><span className="text-[9px] text-zinc-500">Current</span></span> : null}<span className={`flex flex-col items-center ${target.savedUrl ? "w-1/2" : "w-full"}`}><img src={target.url} alt="New photo from Claude" className="h-14 w-full object-contain" /><span className="text-[9px] text-emerald-800">New</span></span></span></label>)}</div>
    </div> : null}
    {placement.notPlaced.length ? <p className="mt-2 text-xs text-amber-800">{placement.notPlaced.length} photo{placement.notPlaced.length === 1 ? "" : "s"} match no single row of this product and are left out.</p> : null}
    {!preview.lines.length && !placement.targets.length ? <p className="mt-2 text-xs text-zinc-600">This draft has no changes or photos yet.</p> : null}
    {!done ? <p className="mt-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900" role="note">Not used yet. If you press Save Changes before Use ticked, none of Claude&apos;s changes are saved and the draft stays open.</p> : null}
    {done ? <p className="mt-3 rounded-md border border-emerald-400 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-950" role="status">{done}</p> : <button type="button" disabled={busy || (!tickedLines.length && !tickedImages.length)} onClick={() => { void use(); }} className="mt-3 rounded-md bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{busy ? "Loading photos..." : `Use ticked (${tickedLines.length} change${tickedLines.length === 1 ? "" : "s"}, ${tickedImages.length} photo${tickedImages.length === 1 ? "" : "s"})`}</button>}
  </section>;
}
