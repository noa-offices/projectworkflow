"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { DuplicateWarning } from "@/components/products/my-collection-shared";
import { saveSetup } from "@/lib/products/saved-setups/actions";
import { saveDuplicateMessage, type DuplicateInfo } from "@/lib/products/saved-setups/duplicates";
import { checkSetupDuplicate } from "@/lib/products/saved-setups/saved-setups-list-actions";
import type { SavedSetupPlainState } from "@/lib/products/saved-setups/recipe";

// Saves the CURRENT selections (ids + small overrides) as a private setup. Never sends a price or a line
// quantity. This is a plain button (type="button"), so it never submits the surrounding Add form.
export function SaveToMyCollectionButton({
  defaultName,
  state,
  templateId,
  blockedReason,
}: {
  defaultName: string;
  state: SavedSetupPlainState;
  templateId: string;
  /** When set, the setup is not complete (for example a linked screen with no stirrup kit): the button is off. */
  blockedReason?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(defaultName);
  // An empty name is sent as-is: the server's existing validation message is shown.
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  // "Already in your collection": the SERVER compares this setup with the caller's own and writes nothing when it finds one.
  const [duplicate, setDuplicate] = useState<DuplicateInfo | null>(null);

  function submit(anyway = false) {
    if (blockedReason) return;
    startTransition(async () => {
      if (!anyway) {
        const check = await checkSetupDuplicate({ templateId, state });
        if (check.ok && check.duplicate) {
          setDuplicate(check.duplicate);
          return;
        }
      }
      setDuplicate(null);
      const result = await saveSetup({ templateId, setupName: name, state });
      if (result.ok) {
        setMessage({ kind: "ok", text: "Saved to My Collection." });
        setOpen(false);
      } else {
        setMessage({ kind: "error", text: result.error });
      }
    });
  }

  return (
    <div className="mt-2">
      {open && !blockedReason ? (
        <div className="space-y-2 border border-zinc-200 bg-zinc-50 p-2">
          <input
            value={name}
            maxLength={120}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              // This sits inside the Add form in the server builder: Enter must never submit that form.
              if (event.key === "Enter") {
                event.preventDefault();
                if (!pending) submit();
              }
            }}
            aria-label="Setup name"
            placeholder="Setup name"
            className="h-9 w-full border border-zinc-300 bg-white px-2 text-xs outline-none focus:border-emerald-800"
          />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() => submit()}
              className="h-9 flex-1 bg-emerald-900 px-3 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-zinc-300"
            >
              {pending ? "Saving..." : "Save"}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => { setDuplicate(null); setOpen(false); }}
              className="h-9 border border-zinc-300 bg-white px-3 text-xs font-semibold text-zinc-700"
            >
              Cancel
            </button>
          </div>
          {duplicate ? (
            // A setup has no "update" path today, so the choices are to save a new one anyway or to cancel.
            <DuplicateWarning
              message={saveDuplicateMessage(duplicate)}
              busy={pending}
              choices={[
                { label: "Save as new anyway", onClick: () => submit(true), tone: "primary" },
                { label: "Cancel", onClick: () => setDuplicate(null), tone: "secondary" },
              ]}
            />
          ) : null}
        </div>
      ) : (
        <button
          type="button"
          disabled={Boolean(blockedReason)}
          title={blockedReason ?? undefined}
          onClick={() => {
            setMessage(null);
            // Start from the current main code (e.g. EV211); the user can extend, edit or clear it.
            setName(defaultName);
            setOpen(true);
          }}
          className="h-10 w-full border border-emerald-900 bg-white px-3 text-xs font-semibold text-emerald-900 transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:border-zinc-300 disabled:bg-zinc-100 disabled:text-zinc-400"
        >
          Save to My Collection
        </button>
      )}
      {message ? (
        <p className={`mt-1 text-xs ${message.kind === "ok" ? "text-emerald-800" : "text-amber-700"}`}>
          {message.text}{" "}
          {message.kind === "ok" ? (
            <Link href="/products/my-collection" className="font-semibold underline">
              Open My Collection
            </Link>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
