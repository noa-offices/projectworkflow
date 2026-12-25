"use client";

import { useState } from "react";
import Link from "next/link";
import { addMaterialBatchStepAction, finishMaterialBatchAction, type MaterialBatchStep } from "@/app/products/materials/claude/actions";

/** Adds Claude's materials to the library a few at a time, then opens the group. */
export function MaterialBatchApply({ draftId, count }: { draftId: string; count: number }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [skipped, setSkipped] = useState<MaterialBatchStep["skipped"]>([]);
  const [groupId, setGroupId] = useState("");

  const apply = async () => {
    if (busy || groupId) return;
    setBusy(true); setSkipped([]);
    let offset: number | null = 0;
    let added = 0;
    let group = "";
    const notAdded: MaterialBatchStep["skipped"] = [];
    try {
      while (offset !== null) {
        setMessage(`Adding materials ${offset + 1} to ${Math.min(offset + 20, count)} of ${count}...`);
        const step: MaterialBatchStep = await addMaterialBatchStepAction(draftId, offset);
        group = step.groupId; added += step.added; notAdded.push(...step.skipped); offset = step.next;
      }
      if (added) await finishMaterialBatchAction(draftId, group);
      setSkipped(notAdded);
      setGroupId(added ? group : "");
      setMessage(added ? `${added} material${added === 1 ? "" : "s"} added, marked Needs review.` : "Nothing was added. The reasons are below.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not add the materials.");
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
      <button type="button" disabled={busy || Boolean(groupId)} onClick={() => void apply()} className="h-9 rounded-md bg-emerald-800 px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Adding..." : "Add to library"}</button>
      {message ? <p className="text-sm font-semibold text-zinc-800">{message}</p> : null}
      {skipped.length ? <ul className="list-disc pl-5 text-xs text-amber-800">{skipped.map((item, index) => <li key={index}>{item.name}: {item.reason}</li>)}</ul> : null}
      {groupId ? <Link href={`/products/materials/groups/${groupId}`} className="inline-flex text-sm font-semibold text-emerald-900">Open the group</Link> : null}
    </div>
  );
}
