"use client";

import { useState } from "react";
import type { MaterialGroupVisibilityGroupChoice } from "@/lib/products/material-group-visibility-choices";
import {
  materialGroupVisibilityTargetKey,
  normalizeMaterialGroupVisibilityTargets,
  type MaterialGroupVisibilityTarget,
} from "@/lib/products/material-group-visibility";

const kindLabel: Record<MaterialGroupVisibilityGroupChoice["kind"], string> = {
  base_model: "Base / Model",
  price_matrix: "Category / Matrix",
  modular: "Modular",
  workstation: "Workstation",
  accessory: "Accessory (shows when picked)",
};

/**
 * Product Setup > Materials & Finishes: "Show only for these variants" on one linked material group.
 * Sends visible_for_targets as JSON. Nothing ticked = the group shows for every variant.
 */
export function MaterialGroupVariantVisibilityField({
  choices,
  initialTargets,
}: {
  choices: MaterialGroupVisibilityGroupChoice[];
  initialTargets?: unknown;
}) {
  const [targets, setTargets] = useState<MaterialGroupVisibilityTarget[]>(() => normalizeMaterialGroupVisibilityTargets(initialTargets));
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(targets.filter((target) => target.row_id).map((target) => `${target.kind} ${target.group_id}`)));
  const keys = new Set(targets.map(materialGroupVisibilityTargetKey));
  const groupKey = (choice: MaterialGroupVisibilityGroupChoice) => `${choice.kind} ${choice.groupId}`;
  const known = new Set(choices.flatMap((choice) => [
    materialGroupVisibilityTargetKey({ kind: choice.kind, group_id: choice.groupId }),
    ...choice.rows.map((row) => materialGroupVisibilityTargetKey({ kind: choice.kind, group_id: choice.groupId, row_id: row.id })),
  ]));
  const unavailableCount = targets.filter((target) => !known.has(materialGroupVisibilityTargetKey(target))).length;

  const summary = targets.length
    ? targets.map((target) => {
        const choice = choices.find((entry) => entry.kind === target.kind && entry.groupId === target.group_id);
        if (!choice) return "Unavailable variant";
        if (!target.row_id) return choice.groupName;
        return `${choice.groupName} / ${choice.rows.find((row) => row.id === target.row_id)?.name ?? "Unavailable row"}`;
      })
    : [];

  function setWholeGroup(choice: MaterialGroupVisibilityGroupChoice, checked: boolean) {
    setTargets((current) => {
      const rest = current.filter((target) => !(target.kind === choice.kind && target.group_id === choice.groupId));
      return checked ? [...rest, { kind: choice.kind, group_id: choice.groupId }] : rest;
    });
  }

  function setRow(choice: MaterialGroupVisibilityGroupChoice, rowId: string, checked: boolean) {
    setTargets((current) => {
      const inGroup = current.filter((target) => target.kind === choice.kind && target.group_id === choice.groupId);
      const others = current.filter((target) => !(target.kind === choice.kind && target.group_id === choice.groupId));
      // Unticking one row of a whole group keeps the other rows.
      const rowIds = new Set(inGroup.some((target) => !target.row_id) ? choice.rows.map((row) => row.id) : inGroup.flatMap((target) => (target.row_id ? [target.row_id] : [])));
      if (checked) rowIds.add(rowId); else rowIds.delete(rowId);
      if (choice.rows.length && rowIds.size === choice.rows.length) return [...others, { kind: choice.kind, group_id: choice.groupId }];
      return [...others, ...[...rowIds].map((id) => ({ kind: choice.kind, group_id: choice.groupId, row_id: id }))];
    });
  }

  return (
    <div className="md:col-span-2 xl:col-span-4">
      <input type="hidden" name="visible_for_targets" value={JSON.stringify(targets)} />
      <div className="flex flex-wrap items-center gap-2 rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2">
        <span className="text-[11px] font-bold uppercase text-zinc-500">Show only for these variants</span>
        <span className="text-xs text-zinc-700">
          {targets.length ? `${summary.slice(0, 3).join(", ")}${summary.length > 3 ? ` +${summary.length - 3} more` : ""}` : "All variants"}
        </span>
        <button
          type="button"
          onClick={() => setOpen(true)}
          disabled={!choices.length}
          className="rounded border border-zinc-300 bg-white px-2 py-1 text-xs font-semibold text-emerald-900 hover:border-emerald-700 disabled:opacity-50"
        >
          Choose variants
        </button>
        {targets.length ? (
          <button type="button" onClick={() => setTargets([])} className="text-xs font-semibold text-zinc-500 hover:text-zinc-800">
            Show for all
          </button>
        ) : null}
        {!choices.length ? <span className="text-xs text-zinc-500">Save pricing groups first to limit this group to some variants.</span> : null}
        {unavailableCount ? (
          <span className="text-xs font-semibold text-amber-700">
            {unavailableCount} chosen variant{unavailableCount === 1 ? " is" : "s are"} no longer in the pricing. Update or clear this setting.
          </span>
        ) : null}
      </div>
      {open ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Show only for these variants"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-zinc-950/40 p-4"
          onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}
        >
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-xl bg-white p-4 shadow-xl">
            <div>
              <h3 className="font-semibold">Show only for these variants</h3>
              <p className="mt-1 text-xs text-zinc-500">Tick the variant groups (or single rows) where this material group should show. An accessory group shows the finishes once one of its accessories is picked. Nothing ticked = all variants. Press Save material group afterwards to keep it.</p>
            </div>
            <div className="mt-3 min-h-0 flex-1 space-y-1 overflow-y-auto border-y border-zinc-100 py-2">
              {choices.map((choice) => {
                const whole = keys.has(materialGroupVisibilityTargetKey({ kind: choice.kind, group_id: choice.groupId }));
                const pickedRows = choice.rows.filter((row) => whole || keys.has(materialGroupVisibilityTargetKey({ kind: choice.kind, group_id: choice.groupId, row_id: row.id })));
                const partial = !whole && pickedRows.length > 0;
                const key = groupKey(choice);
                return (
                  <div key={key} className="rounded p-1 hover:bg-zinc-50">
                    <div className="flex items-start gap-2">
                      <label className="flex flex-1 cursor-pointer items-start gap-2 p-1 text-sm">
                        <input
                          type="checkbox"
                          checked={whole}
                          ref={(element) => { if (element) element.indeterminate = partial; }}
                          onChange={(event) => setWholeGroup(choice, event.target.checked)}
                        />
                        <span>
                          <span className="block font-medium">{choice.groupName}</span>
                          <span className="block text-[10px] font-bold uppercase text-zinc-400">
                            {kindLabel[choice.kind]}{partial ? ` · ${pickedRows.length} of ${choice.rows.length} rows` : ""}
                          </span>
                        </span>
                      </label>
                      {choice.rows.length > 1 ? (
                        <button
                          type="button"
                          onClick={() => setExpanded((current) => { const next = new Set(current); if (!next.delete(key)) next.add(key); return next; })}
                          className="px-2 py-1 text-xs font-semibold text-zinc-500 hover:text-emerald-800"
                        >
                          {expanded.has(key) ? "Hide rows" : "Pick rows"}
                        </button>
                      ) : null}
                    </div>
                    {expanded.has(key) ? (
                      <div className="ml-7 grid gap-0.5 pb-1">
                        {choice.rows.map((row) => (
                          <label key={row.id} className="flex cursor-pointer items-center gap-2 px-1 text-xs text-zinc-700">
                            <input
                              type="checkbox"
                              checked={whole || pickedRows.some((entry) => entry.id === row.id)}
                              onChange={(event) => setRow(choice, row.id, event.target.checked)}
                            />
                            {row.name}
                          </label>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setTargets([])} className="rounded border border-zinc-300 px-3 py-2 text-sm font-semibold">Show for all</button>
              <button type="button" onClick={() => setOpen(false)} className="rounded bg-emerald-900 px-3 py-2 text-sm font-semibold text-white">Done</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
