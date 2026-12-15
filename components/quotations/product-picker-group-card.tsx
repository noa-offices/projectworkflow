"use client";

import { useState, type ReactNode } from "react";
import { groupPictures } from "@/lib/quotations/product-picker-groups";

export function ProductPickerGroupCard<T>({
  entries,
  name,
  subtitle,
  label,
  summary,
  coverSize = 72,
  getPictureSource,
  renderPicture,
  renderEntries,
}: {
  entries: readonly T[];
  name: string;
  subtitle: string;
  label: "versions" | "setups" | "configurations";
  summary?: ReactNode;
  coverSize?: number;
  getPictureSource: (entry: T) => string | null | undefined;
  renderPicture: (entry: T, size: number) => ReactNode;
  renderEntries: () => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const { cover, extras, remaining } = groupPictures(entries, getPictureSource);
  const count = `${entries.length} ${label}`;

  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-lg border border-zinc-200 bg-white p-3 shadow-sm">
      <div className="flex min-w-0 items-start gap-3">
        {cover !== undefined ? renderPicture(cover, coverSize) : null}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="min-w-0 break-words text-sm font-bold leading-snug text-zinc-900">{name}</p>
            <span className="shrink-0 rounded-full border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[10px] font-semibold text-zinc-600">{count}</span>
          </div>
          {subtitle ? <p className="mt-1 truncate text-xs text-zinc-500" title={subtitle}>{subtitle}</p> : null}
          {summary}
        </div>
      </div>
      {extras.length ? (
        <div className="flex flex-wrap items-center gap-1">
          {extras.map(({ key, entry }) => <div key={key}>{renderPicture(entry, 28)}</div>)}
          {remaining ? <span className="px-1 text-xs font-semibold text-zinc-600" aria-label={`${remaining} more pictures`}>+{remaining}</span> : null}
        </div>
      ) : null}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="self-start rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-semibold text-emerald-900 transition hover:border-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-800"
      >
        {open ? "Hide" : "Show"} {count}
      </button>
      {open ? renderEntries() : null}
    </li>
  );
}
