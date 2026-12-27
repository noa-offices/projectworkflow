"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { hasUnsavedLocalQuotation, quotePicksSummary, runQuotePicks } from "@/components/quotations/quote-picks-runner";
import { replaceQuoteLineAction } from "@/app/quotations/claude-picks/actions";

/** Opened from Claude's link: adds the picks to this quotation, then opens the builder with a notice. */
export function ClaudePicksAutoAdd({ draftId, quotationId, quotationLabel, title, sections, addByHand, replaceLine = false }: {
  draftId: string; quotationId: string; quotationLabel: string; title: string;
  sections: Array<{ title: string; kind: string }>; addByHand: string[];
  /** The picks swap one existing line for another variant, size or finish. */
  replaceLine?: boolean;
}) {
  const router = useRouter();
  const started = useRef(false);
  const [status, setStatus] = useState("Checking this quotation...");
  const [blocked, setBlocked] = useState<"unsaved" | "error" | null>(null);
  const builder = `/quotations/${quotationId}/local-builder`;

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      if (await hasUnsavedLocalQuotation(quotationId)) {
        setBlocked("unsaved");
        setStatus("This quotation has builder changes in this browser that are not saved yet, so Claude's change was not made. Open the builder, press Save to Software, then open Claude's link again.");
        return;
      }
      try {
        if (replaceLine) {
          setStatus("Changing the lines...");
          const result = await replaceQuoteLineAction(draftId, quotationId);
          if (!result.ok) { setBlocked("error"); setStatus(`Nothing was changed. ${result.reason}`); return; }
          const message = result.many
            ? `Claude's changes: ${result.name}. Old lines are switched off, not deleted.${result.notes.length ? ` ${result.notes.join(" ")}` : ""}`
            : `Claude's change: ${result.name} replaces the old line (the old line is switched off, not deleted).${result.notes.length ? ` ${result.notes.join(" ")}` : ""}`;
          router.replace(`${builder}?message=${encodeURIComponent(message.slice(0, 900))}`);
          return;
        }
        const run = await runQuotePicks(draftId, quotationId, sections, setStatus);
        if (!run.finished) {
          setBlocked("error");
          setStatus(`Nothing was added. ${run.problems.map((problem) => `${problem.name}: ${problem.reason}`).join(" ") || "Please try again."}`);
          return;
        }
        router.replace(`${builder}?message=${encodeURIComponent(quotePicksSummary(run, addByHand))}`);
      } catch (error) {
        setBlocked("error");
        setStatus(error instanceof Error ? error.message : "Could not add Claude's picks.");
      }
    })();
  }, [addByHand, builder, draftId, quotationId, replaceLine, router, sections]);

  return (
    <div className="mx-auto mt-16 grid w-full max-w-xl gap-3 rounded-lg border border-zinc-200 bg-white p-6 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Claude&apos;s picks · {quotationLabel}</p>
      <h1 className="text-base font-semibold text-zinc-950">{title}</h1>
      <p role="status" className={blocked ? "text-sm text-amber-800" : "text-sm text-zinc-700"}>{status}</p>
      {blocked ? <div className="flex flex-wrap gap-3">
        <Link href={builder} className="inline-flex h-9 items-center rounded-md bg-emerald-800 px-4 text-sm font-semibold text-white">Open the builder</Link>
        <Link href={`/quotations/claude-picks/${draftId}`} className="inline-flex h-9 items-center text-sm font-semibold text-emerald-900">See the picks</Link>
      </div> : null}
    </div>
  );
}
