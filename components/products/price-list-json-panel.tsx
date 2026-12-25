"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { parsePriceListJson, PRICE_LIST_JSON_CHUNK } from "@/lib/products/price-list-json";
import { addPriceListJsonRecordsAction, deletePriceListJsonFileAction, finishPriceListJsonUploadAction, startPriceListJsonUploadAction } from "@/components/products/price-list-json-actions";

export type PriceListJsonFileRow = { id: string; brandName: string; title: string; listDate: string | null; recordCount: number; status: string; createdAt: string };

const input = "h-9 rounded-md border border-zinc-200 bg-white px-3 text-sm outline-none focus:border-emerald-800";

/** Upload a PDF Extractor JSON for one brand price list, so Claude can read it through the connector. PDFs are not uploaded. */
export function PriceListJsonPanel({ brands, files, canManage }: { brands: Array<{ id: string; name: string }>; files: PriceListJsonFileRow[]; canManage: boolean }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [brandId, setBrandId] = useState("");
  const [title, setTitle] = useState("");
  const [listDate, setListDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [open, setOpen] = useState(false);

  const upload = async () => {
    const file = fileRef.current?.files?.[0];
    if (busy || !file || !brandId || !title.trim()) { setMessage("Choose the brand, a title and the JSON file."); return; }
    setBusy(true); setMessage("Reading the file...");
    let fileId = "";
    try {
      const parsed = parsePriceListJson(await file.text());
      if (!parsed.ok) { setMessage(parsed.message); return; }
      ({ fileId } = await startPriceListJsonUploadAction({ brandId, title, listDate, filename: file.name }));
      let stored = 0;
      for (let start = 0; start < parsed.items.length; start += PRICE_LIST_JSON_CHUNK) {
        setMessage(`Storing ${Math.min(start + PRICE_LIST_JSON_CHUNK, parsed.items.length)} of ${parsed.items.length} items...`);
        stored += (await addPriceListJsonRecordsAction(fileId, start, parsed.items.slice(start, start + PRICE_LIST_JSON_CHUNK))).stored;
      }
      const { recordCount } = await finishPriceListJsonUploadAction(fileId);
      setMessage(`${recordCount} items stored${parsed.skipped ? `, ${parsed.skipped} empty or unreadable items left out` : ""}. Claude can now read this price list.`);
      setTitle(""); setListDate(""); if (fileRef.current) fileRef.current.value = "";
      router.refresh();
    } catch (error) {
      if (fileId) { try { await deletePriceListJsonFileAction(fileId); } catch { /* the half upload stays marked as uploading */ } }
      setMessage(error instanceof Error ? error.message : "The upload failed.");
    } finally { setBusy(false); }
  };

  const remove = async (row: PriceListJsonFileRow) => {
    if (!window.confirm(`Delete the price list JSON "${row.title}" (${row.recordCount} items)? Products and prices are not changed.`)) return;
    try { await deletePriceListJsonFile(row.id); } catch (error) { setMessage(error instanceof Error ? error.message : "Could not delete."); }
  };
  const deletePriceListJsonFile = async (id: string) => { await deletePriceListJsonFileAction(id); router.refresh(); };

  return (
    <section className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center justify-between text-left">
        <span><span className="block text-sm font-semibold text-zinc-950">Price list JSON for Claude</span><span className="block text-xs text-zinc-500">Upload the JSON from PDF Extractor; Claude reads it through the connector. PDFs are not uploaded.</span></span>
        <span className="text-xs font-semibold text-emerald-900">{files.length} file{files.length === 1 ? "" : "s"} {open ? "▲" : "▼"}</span>
      </button>
      {open ? <div className="mt-3 space-y-3">
        {canManage ? <div className="flex flex-wrap items-end gap-2 rounded-md bg-zinc-50 p-3">
          <label className="grid gap-1 text-xs font-semibold text-zinc-700">Brand<select value={brandId} onChange={(event) => setBrandId(event.target.value)} className={input}><option value="">Choose</option>{brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}</select></label>
          <label className="grid gap-1 text-xs font-semibold text-zinc-700">Title<input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Chairs price list 2026" className={`${input} w-56`} /></label>
          <label className="grid gap-1 text-xs font-semibold text-zinc-700">List date<input type="date" value={listDate} onChange={(event) => setListDate(event.target.value)} className={input} /></label>
          <label className="grid gap-1 text-xs font-semibold text-zinc-700">JSON file<input ref={fileRef} type="file" accept="application/json,.json" className="text-xs" /></label>
          <button type="button" disabled={busy} onClick={() => void upload()} className="h-9 rounded-md bg-emerald-800 px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Uploading..." : "Upload"}</button>
        </div> : null}
        {message ? <p className="text-sm font-semibold text-zinc-800">{message}</p> : null}
        {files.length ? <table className="w-full text-xs"><thead className="text-left text-zinc-500"><tr><th className="py-1">Brand</th><th>Title</th><th>List date</th><th className="text-right">Items</th><th /></tr></thead><tbody>
          {files.map((row) => <tr key={row.id} className="border-t border-zinc-100"><td className="py-1.5 font-medium text-zinc-900">{row.brandName}</td><td>{row.title}{row.status !== "ready" ? " (unfinished)" : ""}</td><td>{row.listDate ?? "-"}</td><td className="text-right">{row.recordCount}</td><td className="text-right">{canManage ? <button type="button" onClick={() => void remove(row)} className="text-red-700 hover:underline">Delete</button> : null}</td></tr>)}
        </tbody></table> : <p className="text-xs text-zinc-500">No price list JSON uploaded yet.</p>}
      </div> : null}
    </section>
  );
}
