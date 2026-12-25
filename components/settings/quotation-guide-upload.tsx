"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { uploadQuotationGuideAction } from "@/app/settings/quotation-guide/actions";

const input = "h-9 rounded-md border border-zinc-200 bg-white px-3 text-sm outline-none focus:border-emerald-800";

/** Upload a new version of the quotation guide (Markdown). The newest version is what Claude reads. */
export function QuotationGuideUpload() {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const upload = async () => {
    const file = fileRef.current?.files?.[0];
    if (busy) return;
    if (!file) { setMessage("Choose the guide file (.md or .txt)."); return; }
    if (file.size > 1_000_000) { setMessage("The file is too large."); return; }
    setBusy(true); setMessage("Saving...");
    try {
      const { version } = await uploadQuotationGuideAction({ text: await file.text(), filename: file.name, note });
      setMessage(`Version ${version} saved. Claude uses it from the next quotation.`);
      setNote(""); if (fileRef.current) fileRef.current.value = "";
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The upload failed.");
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-2 rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-xs font-semibold text-zinc-700">Guide file<input ref={fileRef} type="file" accept=".md,.txt,text/markdown,text/plain" className="text-xs" /></label>
        <label className="grid gap-1 text-xs font-semibold text-zinc-700">What changed (optional)<input value={note} maxLength={300} onChange={(event) => setNote(event.target.value)} placeholder="Updated quantities from Excel quotes" className={`${input} w-72`} /></label>
        <button type="button" disabled={busy} onClick={() => void upload()} className="h-9 rounded-md bg-emerald-800 px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Saving..." : "Upload new version"}</button>
      </div>
      {message ? <p className="text-sm font-semibold text-zinc-800">{message}</p> : null}
    </div>
  );
}
