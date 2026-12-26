"use client";

import { useState } from "react";

/** One-click copy for a short value, with a select-to-copy fallback when the clipboard is blocked. */
export function CopyTextButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => {
    try {
      if (!navigator.clipboard) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(value);
      setState("copied");
      window.setTimeout(() => setState("idle"), 2000);
    } catch {
      setState("failed");
    }
  };
  return <span className="inline-flex flex-wrap items-center gap-2">
    <button type="button" onClick={copy} className="rounded-md bg-emerald-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-800">{state === "copied" ? "Copied" : label}</button>
    {state === "failed" ? <span role="status" className="text-xs text-zinc-600">Copy is blocked here. Select the address and copy it by hand.</span> : null}
  </span>;
}
