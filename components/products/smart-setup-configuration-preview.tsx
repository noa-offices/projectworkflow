"use client";

import { useMemo, useState } from "react";
import type { ProductTemplateDraft } from "@/lib/products/product-template-draft";
import type { SmartSetupReviewRoutingPlan } from "@/lib/products/smart-product-review-routing";
import { smartSetupConfigurationPreview, smartSetupPreviewModels, type PreviewGroup } from "@/lib/products/smart-setup-configuration-preview";

const selectClass = "h-8 rounded-md border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-700";
const money = (value: number, currency: string | null) => `${currency ?? ""} ${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}`.trim();

/** Smart Setup preview: pick a model and finish, see its required and optional accessories and the total. Nothing is saved. */
export function SmartSetupConfigurationPreview({ draft, plan }: { draft: ProductTemplateDraft; plan: SmartSetupReviewRoutingPlan }) {
  const models = useMemo(() => smartSetupPreviewModels(draft, plan), [draft, plan]);
  const [modelKey, setModelKey] = useState("");
  const [columnId, setColumnId] = useState("");
  const [picks, setPicks] = useState<Record<string, string[]>>({});
  const activeKey = models.some((model) => model.key === modelKey) ? modelKey : models[0]?.key ?? "";
  const preview = useMemo(() => activeKey ? smartSetupConfigurationPreview(draft, plan, { modelKey: activeKey, columnId, picks }) : null, [draft, plan, activeKey, columnId, picks]);
  if (!models.length) return null;
  const groupNames = [...new Set(models.map((model) => model.groupName))];
  const setPick = (groupId: string, ids: string[]) => setPicks((current) => ({ ...current, [groupId]: ids }));
  const groupRow = (group: PreviewGroup) => {
    const selectedIds = group.selected.map(({ item }) => item.id);
    const lineTotal = group.selected.reduce((sum, { item, quantity }) => sum + item.unitPrice * quantity, 0);
    return <li key={group.groupId} className="rounded border border-zinc-200 bg-white p-2">
      <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold text-zinc-800">{group.groupName}{group.fixedQuantity && group.fixedQuantity > 1 ? ` × ${group.fixedQuantity}` : ""}</span>{selectedIds.length ? <span className="text-zinc-700">{money(lineTotal, preview?.currency ?? null)}</span> : null}</div>
      {group.exactlyOne || group.required ? (
        <select aria-label={`${group.groupName} item`} value={selectedIds[0] ?? ""} onChange={(event) => setPick(group.groupId, event.target.value ? [event.target.value] : [])} className={`${selectClass} mt-1 w-full`}>
          {group.required ? null : <option value="">None</option>}
          {group.items.map((item) => <option key={item.id} value={item.id}>{item.label} ({money(item.unitPrice, item.currency)}{item.categoryLabel ? `, ${item.categoryLabel}` : ""})</option>)}
        </select>
      ) : (
        <div className="mt-1 space-y-1">{group.items.map((item) => <label key={item.id} className="flex items-center gap-2"><input type="checkbox" checked={selectedIds.includes(item.id)} onChange={(event) => setPick(group.groupId, event.target.checked ? [...selectedIds, item.id] : selectedIds.filter((id) => id !== item.id))} /><span>{item.label} ({money(item.unitPrice, item.currency)}{item.categoryLabel ? `, ${item.categoryLabel}` : ""})</span></label>)}</div>
      )}
    </li>;
  };
  return <details className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs" data-testid="smart-setup-configuration-preview">
    <summary className="cursor-pointer font-semibold text-sky-900">Try a configuration (preview before saving)</summary>
    <p className="mt-1 text-zinc-600">Pick a model and finish to see the accessories the rules require or offer, and the total. Preview only: nothing is saved.</p>
    <div className="mt-2 flex flex-wrap gap-2">
      <select aria-label="Preview model" value={activeKey} onChange={(event) => { setModelKey(event.target.value); setPicks({}); }} className={`${selectClass} min-w-64`}>
        {groupNames.map((name) => <optgroup key={name} label={name}>{models.filter((model) => model.groupName === name).map((model) => <option key={model.key} value={model.key}>{model.label}</option>)}</optgroup>)}
      </select>
      {preview?.model.columns.length ? <select aria-label="Preview finish" value={preview.column?.id ?? ""} onChange={(event) => setColumnId(event.target.value)} className={selectClass}>{preview.model.columns.map((column) => <option key={column.id} value={column.id}>{column.label}</option>)}</select> : null}
    </div>
    {preview ? <div className="mt-3 space-y-3">
      <p className="font-semibold text-zinc-800">{preview.model.label}{preview.column ? ` · ${preview.column.label}` : ""}: {preview.modelPrice === null ? "no price" : money(preview.modelPrice, preview.currency)}</p>
      <div><p className="font-semibold uppercase text-zinc-500">Required accessories</p>{preview.required.length ? <ul className="mt-1 space-y-1">{preview.required.map(groupRow)}</ul> : <p className="text-zinc-600">None for this model.</p>}</div>
      <div><p className="font-semibold uppercase text-zinc-500">Optional accessories</p>{preview.optional.length ? <ul className="mt-1 space-y-1">{preview.optional.map(groupRow)}</ul> : <p className="text-zinc-600">None for this model.</p>}</div>
      <p className="text-sm font-semibold text-zinc-900">Total: {money(preview.total, preview.currency)}{preview.otherCurrencyLines ? <span className="ml-1 text-xs font-normal text-amber-700">({preview.otherCurrencyLines} item{preview.otherCurrencyLines === 1 ? "" : "s"} in another currency not added)</span> : null}</p>
      {preview.problems.length ? <ul className="list-disc pl-4 text-amber-800">{preview.problems.map((problem) => <li key={problem}>{problem}</li>)}</ul> : null}
    </div> : null}
  </details>;
}
