"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { applySupplierReviewedPrice, confirmSupplierBindings, removeSupplierBinding, saveSupplierDecision, setSupplierTemplateFamilies } from "@/app/products/price-updates/supplier-sources/actions";
import { filterAndOrderPriceLines, groupSharedLines, isPriceLineGroup, priceLineLimit, priceLinePageSize, priceLineStateLabels, summarizePriceLines, type PriceLine, type PriceLineFilter, type PriceLineGroup, type PriceLineState } from "@/lib/products/supplier-price-lines";
import { ConfirmAllSuggested, SupplierLinkButton, NotInProductGroup } from "./supplier-price-link-panel";
import { SupplierFamilyBar } from "@/components/products/supplier-family-bar";
import { useCoverageAccess } from "./supplier-coverage-popup";
import { supplierTemplatePriceLines, type PriceLinesResult } from "./supplier-price-lines-actions";
import { markTemplateSupplierPriceChecked } from "./supplier-template-check-actions";
import { supplierTemplateStatusPresentation } from "./supplier-template-status-actions";
import { evaluateTemplateCheck } from "@/lib/products/supplier-template-check";
import type { SupplierFamilyStatusPresentation } from "@/lib/products/supplier-family-status";

const money = (value: number | null, currency: string | null) => value === null ? "—" : `${currency ?? ""} ${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim();
const badgeClass: Record<PriceLineState, string> = {
  same: "border-emerald-200 bg-emerald-50 text-emerald-900",
  changed: "border-amber-300 bg-amber-100 text-amber-950",
  needs_mapping: "border-red-300 bg-red-100 text-red-900",
  ambiguous: "border-red-200 bg-red-50 text-red-900",
  not_in_supplier_list: "border-zinc-300 bg-zinc-100 text-zinc-800",
  shared: "border-sky-200 bg-sky-50 text-sky-900",
  covered: "border-emerald-200 bg-emerald-50 text-emerald-900",
};
const filters: Array<{ key: PriceLineFilter; label: string }> = [{ key: "all", label: "All" }, { key: "attention", label: "Needs attention" }, { key: "same", label: "Same" }];

type Pending = { kind: "map" | "remove" | "apply" | "share"; line: PriceLine };

/** Plain-words confirm step. Nothing is saved until the confirm button is clicked. */
function ConfirmStep({ pending, busy, error, onCancel, onConfirm }: { pending: Pending; busy: boolean; error: string; onCancel: () => void; onConfirm: () => void }) {
  const { line } = pending;
  const mapping = line.mapping;
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-zinc-950/50 p-4" onClick={(event) => event.stopPropagation()}>
      <div role="dialog" aria-modal="true" aria-label={pending.kind === "map" ? "Map this line" : pending.kind === "share" ? "Map as shared" : pending.kind === "apply" ? "Use supplier price" : "Remove mapping"} className="w-[min(520px,96vw)] rounded-2xl border border-zinc-300 bg-white p-5 shadow-2xl">
        <h4 className="text-base font-semibold text-zinc-950">{pending.kind === "map" ? "Map this line" : pending.kind === "share" ? "Map as shared" : pending.kind === "apply" ? "Use supplier price" : "Remove this mapping"}</h4>
        {pending.kind === "share" && line.shared ? (() => {
          const shared = line.shared, count = shared.targets.length, noun = new Set(shared.targets.map((item) => item.templateId)).size === count ? "products" : "price lines";
          return <>
            <p className="mt-2 text-sm text-zinc-700">These {count} {noun} will use this supplier line together. Product prices and saved quotations do not change. You can remove this mapping later.</p>
            <ul className="mt-2 space-y-1 text-sm">{shared.targets.map((item) => <li key={item.key} className="rounded border border-zinc-100 px-2 py-1"><span className="font-semibold text-zinc-900">{item.templateName}</span> — {item.label || "price"} · {money(item.price, item.currency)}</li>)}</ul>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-zinc-500">Model code</dt><dd className="font-semibold text-zinc-900">{shared.code}</dd>
              <dt className="text-zinc-500">Supplier price</dt><dd className="font-semibold text-zinc-900">{money(line.supplierPrice, line.supplierCurrency)}</dd>
              <dt className="text-zinc-500">Result after saving</dt><dd><span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-bold ${badgeClass[shared.preview]}`}>{priceLineStateLabels[shared.preview]}</span></dd>
            </dl>
          </>;
        })() : pending.kind === "apply" ? (
          <>
            <p className="mt-2 text-sm text-zinc-700">The product price will become the supplier price.</p>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-zinc-500">Model code</dt><dd className="font-semibold text-zinc-900">{line.code}</dd>
              <dt className="text-zinc-500">Price name</dt><dd className="font-semibold text-zinc-900">{line.field || "—"}</dd>
              <dt className="text-zinc-500">Your price now</dt><dd className="font-semibold text-zinc-900">{money(line.ourPrice, line.ourCurrency)}</dd>
              <dt className="text-zinc-500">Supplier price</dt><dd className="font-semibold text-zinc-900">{money(line.supplierPrice, line.supplierCurrency)}</dd>
              <dt className="text-zinc-500">Difference</dt><dd className="font-semibold text-zinc-900">{line.difference === null ? "—" : `${line.difference > 0 ? "+" : ""}${line.difference.toLocaleString("en-US", { minimumFractionDigits: 2 })}`}</dd>
            </dl>
          </>
        ) : pending.kind === "map" && mapping ? (
          <>
            <p className="mt-2 text-sm text-zinc-700">The supplier gives this price a tier name. Your product has one price only. Saving tells the system: this tier is your price.</p>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-zinc-500">Model code</dt><dd className="font-semibold text-zinc-900">{mapping.code}</dd>
              <dt className="text-zinc-500">Supplier tier name</dt><dd className="font-semibold text-zinc-900">{mapping.tierLabel || "—"}</dd>
              <dt className="text-zinc-500">Supplier price</dt><dd className="font-semibold text-zinc-900">{money(line.supplierPrice, line.supplierCurrency)}</dd>
              <dt className="text-zinc-500">Your price it will point to</dt><dd className="font-semibold text-zinc-900">{money(mapping.targetPrice, mapping.targetCurrency)}</dd>
              <dt className="text-zinc-500">Result after saving</dt><dd><span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-bold ${badgeClass[mapping.preview]}`}>{priceLineStateLabels[mapping.preview]}</span></dd>
            </dl>
          </>
        ) : (
          <p className="mt-2 text-sm text-zinc-700">Code {line.code} will need mapping again. Prices are not changed.</p>
        )}
        <p role="note" className="mt-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm font-medium text-amber-950">{pending.kind === "map" || pending.kind === "share" ? "This is saved for the whole brand and for future price lists." : pending.kind === "apply" ? "This changes the product price. Saved quotations do not change. The old price stays in the price history. There is no undo button; a price can be set back by hand." : "This is removed for the whole brand and for future price lists."}</p>
        {error ? <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900">{error}</p> : null}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={onCancel} className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-semibold text-zinc-700">Cancel</button>
          <button type="button" disabled={busy} onClick={onConfirm} className="rounded-md bg-emerald-800 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : pending.kind === "map" ? "Save mapping" : pending.kind === "share" ? "Save shared mapping" : pending.kind === "apply" ? "Use supplier price" : "Remove mapping"}</button>
        </div>
      </div>
    </div>
  );
}

/**
 * ONE card for one supplier line read by several product rows. Unclear case: one button that opens the existing "Map as shared" confirm step
 * (the same save as before, from the first line, which carries the matcher's targets). Mapped case: "Shared (N rows)" and the existing Remove.
 */
function SharedGroupCard({ group, canSave, onShare, onRemove }: { group: PriceLineGroup; canSave: boolean; onShare: (line: PriceLine) => void; onRemove: (line: PriceLine) => void }) {
  const { first } = group;
  const shared = first.shared;
  const rows = shared ? shared.targets.map((item) => ({ key: item.key, name: [[item.templateName, item.label].filter(Boolean).join(" — "), item.dimensionLabel].filter(Boolean).join(" · ") || "price", price: item.price, currency: item.currency }))
    : group.lines.map((line) => ({ key: line.key, name: line.field || "—", price: line.ourPrice, currency: line.ourCurrency }));
  const count = rows.length;
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-3" data-shared-group={group.kind}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-zinc-900">{first.code}</span>
        {shared?.tierLabel ? <span className="text-zinc-700" data-tier-label>· {shared.tierLabel} ·</span> : null}
        <span className="tabular-nums text-zinc-700">{money(first.supplierPrice, first.supplierCurrency)}</span>
        <span className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-bold ${badgeClass[group.kind === "mapped" ? "shared" : "ambiguous"]}`}>{group.kind === "mapped" ? `Shared (${count} rows)` : "Unclear match"}</span>
        {group.kind === "unmapped" ? <span className="text-xs text-zinc-600">shared by {count} rows</span> : null}
      </div>
      {group.kind === "unmapped" ? <p className="mt-1 text-sm text-zinc-700">One supplier price covers these {count} rows. They will share the same price.</p> : null}
      <ul className="mt-2 space-y-1 text-sm">
        {rows.map((row) => <li key={row.key} className="flex flex-wrap justify-between gap-2 rounded border border-zinc-100 px-2 py-1"><span className="text-zinc-800">{row.name}</span><span className="tabular-nums text-zinc-700">Your price {money(row.price, row.currency)}{first.supplierPrice !== null && row.price !== first.supplierPrice ? <span className="ml-2 text-xs font-semibold text-amber-800">differs from supplier price</span> : null}</span></li>)}
      </ul>
      <div className="mt-2">
        {group.kind === "unmapped" ? (canSave
          ? <button type="button" onClick={() => onShare(first)} className="rounded-md bg-emerald-800 px-3 py-1.5 text-xs font-semibold text-white">Map these {count} rows as shared</button>
          : <p className="text-xs text-zinc-600">Brand price approver permission required.</p>)
          : first.binding ? (canSave ? <button type="button" onClick={() => onRemove(first)} className="whitespace-nowrap text-xs font-semibold text-red-800 underline">Remove mapping</button> : null) : null}
      </div>
    </div>
  );
}

type Source = PriceLinesResult["sources"][number];
/** Which Supplier family or families this product belongs to, inside the popup. One save call, then the lines reload. */
function FamilyBar({ source, templateId, onDone }: { source: Source; templateId: string; onDone: (message: string) => void }) {
  const save = async (names: string[]) => {
    await setSupplierTemplateFamilies(source.definitionId, templateId, names);
    onDone(`Family saved: ${names.join(", ")}.`);
  };
  return <SupplierFamilyBar families={source.families} chosen={source.chosen} missing={source.missing} onSave={save} />;
}

const checkedDate = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(iso));
type StatusListener = (templateId: string, presentation: SupplierFamilyStatusPresentation | null) => void;

/**
 * "Mark prices as checked" for ONE product against ONE price list. Shown only when every line matches (the same rules the server
 * enforces again). One click opens a confirm step; only the confirm button writes, through markTemplateSupplierPriceChecked.
 */
function CheckBar({ source, templateId, templateName, onDone, onStatus }: { source: Source; templateId: string; templateName: string; onDone: (message: string) => void; onStatus?: StatusListener }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const verdict = evaluateTemplateCheck(source);
  if (source.check?.valid) return <p className="mt-3 text-sm font-semibold text-emerald-900">Checked on {checkedDate(source.check.checkedAt)}{source.check.checkedByName ? ` by ${source.check.checkedByName}` : ""}</p>;
  if (!verdict.ok) return null;
  const confirm = async () => {
    if (busy) return;
    setBusy(true); setError("");
    try {
      await markTemplateSupplierPriceChecked(templateId, source.sourceId);
    } catch (reason) {
      setError(`${reason instanceof Error ? reason.message : "Something went wrong."} Nothing was saved.`);
      setBusy(false);
      return;
    }
    // Saved. Now refresh the badge without a page reload; if that read fails the check is still saved.
    let note = "";
    try { onStatus?.(templateId, await supplierTemplateStatusPresentation(templateId)); } catch { note = " Reload the page to update the badge."; }
    setBusy(false); setOpen(false);
    onDone(`Marked as checked: all ${verdict.lineCount} lines match the supplier list.${note}`);
  };
  return (
    <div className="mt-3">
      {source.check ? <p className="mb-1 text-sm font-medium text-amber-900">Prices changed since the last check</p> : null}
      <button type="button" onClick={() => { setError(""); setOpen(true); }} className="rounded-md bg-emerald-800 px-3 py-1.5 text-sm font-semibold text-white">Mark prices as checked</button>
      {open ? <div className="fixed inset-0 z-[90] flex items-center justify-center bg-zinc-950/50 p-4" onClick={(event) => event.stopPropagation()}>
        <div role="dialog" aria-modal="true" aria-label="Mark prices as checked" className="w-[min(520px,96vw)] rounded-2xl border border-zinc-300 bg-white p-5 shadow-2xl">
          <h4 className="text-base font-semibold text-zinc-950">Mark prices as checked</h4>
          <p className="mt-2 text-sm text-zinc-700">All {verdict.lineCount} lines match the supplier list. This marks {templateName} as checked against {source.title}. Product prices do not change.</p>
          {error ? <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900">{error}</p> : null}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" disabled={busy} onClick={() => setOpen(false)} className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-semibold text-zinc-700">Cancel</button>
            <button type="button" disabled={busy} onClick={() => void confirm()} className="rounded-md bg-emerald-800 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : "Mark prices as checked"}</button>
          </div>
        </div>
      </div> : null}
    </div>
  );
}

function SourceLines({ source, brandId, templateId, templateName, onDone, onStatus, canSave = true }: { source: Source; brandId: string; templateId: string; templateName: string; onDone: (message: string) => void; onStatus?: StatusListener; /** False hides the save/remove buttons of shared groups. The server checks the role again. */ canSave?: boolean }) {
  const [filter, setFilter] = useState<PriceLineFilter>("all");
  const [visible, setVisible] = useState(priceLinePageSize);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const hasActions = source.lines.some((line) => line.mapping || line.link || line.shared || line.binding || line.apply || line.applyHint || line.familyHint);
  // Writes happen only here, from the confirm button. Each uses the existing Price Updates action (role re-checked on the server).
  const confirm = async () => {
    if (!pending || busy) return;
    setBusy(true); setError("");
    try {
      if (pending.kind === "map" && pending.line.mapping) {
        const mapping = pending.line.mapping;
        await confirmSupplierBindings(brandId, [{ code: mapping.code, price_field: mapping.priceField, source_dimension: mapping.sourceDimension, kind: "alias", target_keys: [mapping.targetKey], expected_targets: [{ key: mapping.targetKey, pricing_version: mapping.pricingVersion, price: mapping.targetPrice, currency: mapping.targetCurrency }] }]);
        onDone(`Mapping saved for code ${mapping.code}.`);
      } else if (pending.kind === "share" && pending.line.shared) {
        const shared = pending.line.shared;
        await confirmSupplierBindings(brandId, [{ code: shared.code, price_field: shared.priceField, source_dimension: shared.sourceDimension, kind: "shared", target_keys: shared.targets.map((item) => item.key), expected_targets: shared.targets.map((item) => ({ key: item.key, pricing_version: item.pricingVersion, price: item.price, currency: item.currency })) }]);
        onDone(`Shared mapping saved for code ${shared.code}.`);
      } else if (pending.kind === "apply" && pending.line.apply?.batchId) {
        const { batchId, matchKey } = pending.line.apply;
        // The review mark first, then the price: the existing review code needs both, in this order.
        await saveSupplierDecision(batchId, matchKey, "reviewed", "");
        try { await applySupplierReviewedPrice(batchId, matchKey); }
        catch (reason) { throw Error(`${reason instanceof Error ? reason.message : "Something went wrong."} The product price was not changed.`); }
        onDone(`Product price changed for code ${pending.line.code}.`);
      } else if (pending.kind === "remove" && pending.line.binding) {
        await removeSupplierBinding(brandId, pending.line.binding.id);
        onDone(`Mapping removed for code ${pending.line.code}.`);
      }
      setPending(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save. Nothing was changed.");
    } finally { setBusy(false); }
  };
  const summary = summarizePriceLines(source.lines);
  const attention = summary.changed + summary.needsMapping + summary.other;
  const shown = groupSharedLines(filterAndOrderPriceLines(source.lines, filter)); // display only: counts above still come from the lines
  const counts: Record<PriceLineFilter, number> = { all: source.lines.filter((line) => !line.link?.notInProduct).length, attention, same: summary.same };
  const tiles = [
    { label: "Same", value: summary.same, tone: "border-emerald-200 bg-emerald-50 text-emerald-900", note: summary.shared ? `includes ${summary.shared} shared` : "" },
    { label: "Changed", value: summary.changed, tone: "border-amber-300 bg-amber-100 text-amber-950", note: "" },
    { label: "Needs mapping", value: summary.needsMapping, tone: "border-red-300 bg-red-100 text-red-900", note: "" },
    { label: "Other", value: summary.other, tone: "border-zinc-300 bg-zinc-100 text-zinc-800", note: "" },
  ];
  return (
    <section className="mb-8">
      <h4 className="text-sm font-semibold text-zinc-900">{source.definitionName} — {source.title}</h4>
      {source.effectiveFrom ? <p className="text-xs text-zinc-500">Price list valid from {source.effectiveFrom}</p> : null}
      <FamilyBar source={source} templateId={templateId} onDone={onDone} />
      <CheckBar source={source} templateId={templateId} templateName={templateName} onDone={onDone} onStatus={onStatus} />
      {source.lines.length === 0 ? <p className="mt-3 text-sm text-zinc-600">This price list has no lines for this product.</p> : (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {tiles.map((tile) => <div key={tile.label} className={`rounded-lg border px-3 py-2 ${tile.tone}`}><p className="text-xl font-bold leading-6">{tile.value}</p><p className="text-xs font-medium">{tile.label}</p>{tile.note ? <p className="text-[11px] text-zinc-500">{tile.note}</p> : null}</div>)}
          </div>
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Show lines">
            {filters.map((item) => <button key={item.key} type="button" aria-pressed={filter === item.key} onClick={() => { setFilter(item.key); setVisible(priceLinePageSize); }} className={`rounded-full border px-3 py-1 text-xs font-semibold ${filter === item.key ? "border-emerald-800 bg-emerald-800 text-white" : "border-zinc-300 bg-white text-zinc-700 hover:border-zinc-500"}`}>{item.label} ({counts[item.key]})</button>)}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2"><ConfirmAllSuggested lines={source.lines} brandId={brandId} onDone={onDone} /></div>
          <div className="mt-3 max-h-[52vh] overflow-auto rounded-lg border border-zinc-200">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="sticky top-0 z-10 bg-zinc-100 text-xs font-semibold text-zinc-700">
                <tr><th className="px-3 py-2">Model code</th><th className="px-3 py-2">Price name</th><th className="px-3 py-2 text-right">Your price</th><th className="px-3 py-2 text-right">Supplier price</th><th className="px-3 py-2 text-right">Difference</th><th className="px-3 py-2">Status</th>{hasActions ? <th className="px-3 py-2">Action</th> : null}</tr>
              </thead>
              <tbody>
                {shown.length === 0 ? <tr><td colSpan={hasActions ? 7 : 6} className="px-3 py-4 text-sm text-zinc-600">No lines in this view.</td></tr> : shown.slice(0, visible).map((item) => isPriceLineGroup(item) ? (
                  <tr key={item.key} className="border-t border-zinc-100 align-top"><td colSpan={hasActions ? 7 : 6} className="px-3 py-2"><SharedGroupCard group={item} canSave={canSave} onShare={(line) => { setError(""); setPending({ kind: "share", line }); }} onRemove={(line) => { setError(""); setPending({ kind: "remove", line }); }} /></td></tr>
                ) : ((line) => (
                  <tr key={line.key} className="border-t border-zinc-100 align-top">
                    <td className="px-3 py-2 font-semibold text-zinc-900">{line.code}</td>
                    <td className="px-3 py-2 text-zinc-600">{line.field || "—"}{line.linkedTiers?.length ? <span className="block text-xs">Linked to {line.linkedTiers.join(", ")}</span> : null}{line.parts?.length ? <span className="block text-xs">Parts: {line.parts.map((part) => `${part.code} x ${part.quantity}${part.price === null ? (part.found === "missing" ? " (not in list)" : " (unclear)") : ` (${money(part.price, part.currency)})`}`).join(" + ")}</span> : null}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{money(line.ourPrice, line.ourCurrency)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{money(line.supplierPrice, line.supplierCurrency)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{line.difference === null ? "—" : `${line.difference > 0 ? "+" : ""}${line.difference.toLocaleString("en-US", { minimumFractionDigits: 2 })}`}</td>
                    <td className="px-3 py-2"><span className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-bold ${badgeClass[line.state]}`}>{priceLineStateLabels[line.state]}</span>{line.matchHint ? <span className="mt-1 block max-w-64 text-xs text-zinc-600">{line.matchHint}</span> : null}</td>
                    {hasActions ? <td className="px-3 py-2">
                      {line.link ? <SupplierLinkButton line={line} brandId={brandId} onDone={onDone} /> : null}
                      {line.mapping ? <button type="button" onClick={() => { setError(""); setPending({ kind: "map", line }); }} className="whitespace-nowrap text-xs font-semibold text-emerald-800 underline">Map this line</button> : null}
                      {line.familyHint === "choose_family" ? <span className="block max-w-48 text-xs text-zinc-600">Choose a family first.</span> : null}
                      {line.apply?.batchId ? <button type="button" onClick={() => { setError(""); setPending({ kind: "apply", line }); }} className="whitespace-nowrap text-xs font-semibold text-emerald-800 underline">Use supplier price</button> : null}
                      {line.apply && !line.apply.batchId ? <span className="block max-w-48 text-xs text-zinc-600">Start the review for this price list first.</span> : null}
                      {line.applyHint === "set_by_hand" ? <span className="block max-w-48 text-xs text-zinc-600">This price is empty. Set it by hand in Edit Template.</span> : null}
                      {line.applyHint === "other_product" ? <span className="block max-w-48 text-xs text-zinc-600">This supplier line also matches a row in another product in the Price updates review. Apply it from Price updates.</span> : null}
                      {line.applyHint === "old_review" ? <span className="block max-w-48 text-xs text-zinc-600">The review is out of date. Start a new review for this price list.</span> : null}
                      {line.binding ? <button type="button" onClick={() => { setError(""); setPending({ kind: "remove", line }); }} className="whitespace-nowrap text-xs font-semibold text-red-800 underline">Remove mapping</button> : null}
                    </td> : null}
                  </tr>
                ))(item))}
              </tbody>
            </table>
          </div>
          {shown.length > visible ? <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-zinc-600"><span>Showing {visible} of {shown.length} rows.</span><button type="button" onClick={() => setVisible((count) => count + priceLinePageSize)} className="rounded-md border border-zinc-300 bg-white px-2 py-1 font-semibold text-zinc-800 hover:border-zinc-500">Show {Math.min(priceLinePageSize, shown.length - visible)} more</button><button type="button" onClick={() => setVisible(shown.length)} className="font-semibold text-emerald-800 underline">Show all</button></div> : null}
        </>
      )}
      <NotInProductGroup lines={source.lines} brandId={brandId} onDone={onDone} />
      {pending ? <ConfirmStep pending={pending} busy={busy} error={error} onCancel={() => { setPending(null); setError(""); }} onConfirm={() => void confirm()} /> : null}
      {source.truncated ? <p className="mt-2 text-xs text-amber-800">Only the first {priceLineLimit} lines are shown, so this product cannot be marked as checked.</p> : null}
    </section>
  );
}

/** Read-only view of this Product's Supplier price lines. Allowed roles only; it never navigates and writes nothing. */
export function SupplierPriceLinesAction({ templateId, templateName, onSupplierStatus }: { templateId: string; templateName: string; onSupplierStatus?: StatusListener }) {
  const allowed = useCoverageAccess();
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<PriceLinesResult | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  if (allowed !== true) return null;

  const load = (message = "") => {
    setOpen(true); setError(""); setResult(null); setLoading(true); setNotice(message);
    supplierTemplatePriceLines(templateId)
      .then(setResult)
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load the price lines."))
      .finally(() => setLoading(false));
  };

  return (
    <>
      <button type="button" onClick={(event) => { event.stopPropagation(); load(); }} className="mt-2 inline-flex max-w-full items-center justify-center justify-self-start whitespace-normal break-words rounded-md px-3 py-1.5 text-center text-sm font-semibold transition border border-emerald-700 bg-white text-emerald-900 hover:bg-emerald-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800">View price lines</button>
      {open && typeof document !== "undefined" ? createPortal(
        <div className="fixed inset-0 z-[80] flex items-stretch justify-center bg-zinc-950/45 sm:items-center sm:px-4 sm:py-6" onClick={(event) => event.stopPropagation()}>
          <div role="dialog" aria-modal="true" aria-label="Supplier price lines" className="flex h-full w-full flex-col bg-white shadow-2xl sm:h-auto sm:max-h-[92vh] sm:w-[min(1180px,96vw)] sm:rounded-2xl sm:border sm:border-zinc-300">
            <div className="flex items-start justify-between gap-3 border-b border-zinc-200 px-4 py-3 sm:px-6 sm:py-4">
              <div><h3 className="text-base font-semibold text-zinc-950">Supplier price lines</h3><p className="text-sm text-zinc-600">{templateName}</p></div>
              <button type="button" onClick={() => setOpen(false)} className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-semibold text-zinc-800 hover:border-zinc-500">Close</button>
            </div>
            <p className="border-b border-zinc-100 bg-zinc-50 px-4 py-2 text-xs font-medium text-zinc-600 sm:px-6">Read only. Nothing is saved here.</p>
            <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
              {loading ? <p className="text-sm text-zinc-500">Loading price lines… this can take a few seconds.</p> : null}
              {error ? <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900">{error}</p> : null}
              {result && result.sources.length === 0 ? <p className="text-sm text-zinc-600">No current Supplier price list covers this product yet, so there is nothing to show.</p> : null}
              {notice ? <p role="status" className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-900">{notice}</p> : null}
              {result?.sources.map((source) => <SourceLines key={`${source.definitionName}|${source.title}`} source={source} brandId={result.brandId} templateId={templateId} templateName={templateName} onDone={load} onStatus={onSupplierStatus} canSave={allowed === true} />)}
            </div>
          </div>
        </div>,
        document.body,
      ) : null}
    </>
  );
}
