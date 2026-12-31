"use client";

import { useState } from "react";
import { formatCm, readWidthCheck, widthCheckProblems, type WidthCheck } from "@/lib/products/cabinet-width-check";

type Row = { id?: string; variant_name?: string; display_name?: string; item_name?: string; is_active?: boolean };
type SourceGroup = { id?: string; group_name?: string; items?: Row[] };
type RawWidthCheck = { sum_group_ids?: unknown; span_mm?: unknown; required_span_mm?: unknown };
export type WidthCheckEditorGroup = { id?: string; group_name?: string; items?: Row[]; width_check?: unknown };

const rowName = (row: Row) => row.display_name?.trim() || row.variant_name?.trim() || row.item_name?.trim() || row.id || "Unnamed";
const asMap = (value: unknown): Record<string, number> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, number> : {};
const asIds = (value: unknown): string[] => Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];

/**
 * Smart Product Setup editor for a top group's cabinet width check (warning only). The person picks the groups whose
 * cabinet widths are added up, types each cabinet's width and the width each top is made for, in mm. Nothing is read
 * from labels. Empty means no width check (the group behaves exactly as before).
 */
export function WidthCheckEditor({ group, sources, onChange }: {
  group: WidthCheckEditorGroup;
  /** Every other pricing / option group of the product: Base / Model, Price Matrix, Modular and accessory groups. */
  sources: ReadonlyArray<{ kind: string; group: SourceGroup }>;
  onChange: (widthCheck: RawWidthCheck | undefined) => void;
}) {
  const raw = group.width_check && typeof group.width_check === "object" ? group.width_check as RawWidthCheck : undefined;
  const [open, setOpen] = useState(false);
  const saved = readWidthCheck(raw);
  const groupId = group.id ?? "";
  const ownItems = (group.items ?? []).filter((item) => item.id && item.is_active !== false);
  const candidates = sources.filter((source) => source.group.id && source.group.id !== groupId);
  if (!raw) {
    return (
      <div className="mt-3 flex items-center justify-between gap-2 rounded-md border border-zinc-200 bg-white px-3 py-2">
        <p className="text-[11px] text-zinc-600"><span className="font-semibold text-zinc-800">Cabinet width check</span> · for a top that spans a run of cabinets. Warns only, never blocks.</p>
        <button type="button" onClick={() => { onChange({ sum_group_ids: [], span_mm: {}, required_span_mm: {} }); setOpen(true); }} className="text-xs font-semibold text-emerald-800">Add width check</button>
      </div>
    );
  }
  const sumIds = asIds(raw.sum_group_ids);
  const spans = asMap(raw.span_mm);
  const required = asMap(raw.required_span_mm);
  const update = (patch: Partial<WidthCheck>) => onChange({ sum_group_ids: sumIds, span_mm: spans, required_span_mm: required, ...patch });
  const setMm = (field: "span_mm" | "required_span_mm", id: string, value: string) => {
    const next = { ...(field === "span_mm" ? spans : required) };
    const mm = Number(value);
    if (value.trim() && Number.isFinite(mm) && mm > 0) next[id] = mm; else delete next[id];
    update({ [field]: next });
  };
  const rowsByGroup = new Map<string, Set<string>>([
    ...candidates.map((source) => [source.group.id!, new Set((source.group.items ?? []).flatMap((row) => row.id ? [row.id] : []))] as const),
    [groupId, new Set(ownItems.map((item) => item.id!))],
  ]);
  const problems = widthCheckProblems(raw, rowsByGroup, groupId, new Set(ownItems.map((item) => item.id!)));
  const chosen = candidates.filter((source) => sumIds.includes(source.group.id!));
  return (
    <div className="mt-3 rounded-md border border-zinc-200 bg-white p-3" data-width-check-editor={groupId}>
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => setOpen(!open)} className="text-left text-xs font-semibold text-zinc-900">
          {open ? "▾" : "▸"} Cabinet width check <span className="font-normal text-zinc-500">· warns when the chosen cabinets don&apos;t fill the chosen top; never blocks, never on client documents</span>
        </button>
        <button type="button" onClick={() => onChange(undefined)} className="text-xs font-semibold text-red-700">Remove width check</button>
      </div>
      {!open && saved ? <p className="mt-1 text-[11px] text-zinc-600">Adds {sumIds.length} group{sumIds.length === 1 ? "" : "s"} · {Object.keys(spans).length} cabinet widths · {Object.keys(required).length} tops</p> : null}
      {open ? <>
        <p className="mt-3 text-[11px] font-semibold text-zinc-700">Groups whose cabinet widths are added up (main product + additional cabinets)</p>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
          {candidates.map((source) => (
            <label key={source.group.id} className="flex items-center gap-1 text-xs text-zinc-700">
              <input type="checkbox" checked={sumIds.includes(source.group.id!)} onChange={(event) => update({ sum_group_ids: event.target.checked ? [...sumIds, source.group.id!] : sumIds.filter((id) => id !== source.group.id) })} />
              {source.group.group_name || source.group.id} <span className="text-[10px] text-zinc-400">({source.kind})</span>
            </label>
          ))}
        </div>
        {chosen.map((source) => (
          <div key={source.group.id} className="mt-3">
            <p className="text-[11px] font-semibold text-zinc-700">{source.group.group_name || source.group.id}: cabinet width (mm)</p>
            <div className="mt-1 grid gap-1 sm:grid-cols-2">
              {(source.group.items ?? []).filter((row) => row.id && row.is_active !== false).map((row) => (
                <label key={row.id} className="flex items-center justify-between gap-2 text-xs text-zinc-700">
                  <span className="min-w-0 truncate">{rowName(row)}</span>
                  <input type="number" min={1} step={1} value={spans[row.id!] ?? ""} onChange={(event) => setMm("span_mm", row.id!, event.target.value)} className="h-7 w-24 border border-zinc-300 bg-white px-2 outline-none focus:border-emerald-800" />
                </label>
              ))}
            </div>
          </div>
        ))}
        <p className="mt-3 text-[11px] font-semibold text-zinc-700">{group.group_name || "This group"}: width of cabinets each top is made for (mm)</p>
        <div className="mt-1 grid gap-1 sm:grid-cols-2">
          {ownItems.map((item) => (
            <label key={item.id} className="flex items-center justify-between gap-2 text-xs text-zinc-700">
              <span className="min-w-0 truncate">{rowName(item)}{required[item.id!] ? <span className="ml-1 text-[10px] text-zinc-500">({formatCm(required[item.id!])} cm)</span> : null}</span>
              <input type="number" min={1} step={1} value={required[item.id!] ?? ""} onChange={(event) => setMm("required_span_mm", item.id!, event.target.value)} className="h-7 w-24 border border-zinc-300 bg-white px-2 outline-none focus:border-emerald-800" />
            </label>
          ))}
        </div>
      </> : null}
      {problems.length ? <ul className="mt-2 list-disc pl-4 text-[11px] text-amber-800">{problems.slice(0, 6).map((problem) => <li key={problem}>{problem}</li>)}</ul> : null}
    </div>
  );
}
