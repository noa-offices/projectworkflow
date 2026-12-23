"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateTaxInvoiceDraft } from "@/lib/invoices/tax-invoice-actions";
import { withLpoReference, type TaxInvoiceLineRow, type TaxInvoiceRow } from "@/lib/invoices/tax-invoice";

type LineState = { description: string; qty: string; price: string; vatRate: "5" | "0"; includesVat: boolean };

const INPUT = "h-10 w-full rounded-md border border-zinc-300 px-3 text-sm font-normal";
const LABEL = "grid gap-1 text-xs font-semibold text-zinc-700";

export function TaxInvoiceDraftEditor({ invoice, lines }: { invoice: TaxInvoiceRow; lines: TaxInvoiceLineRow[] }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [invoiceDate, setInvoiceDate] = useState(invoice.invoice_date);
  const [doNumber, setDoNumber] = useState(invoice.do_number ?? "");
  const [lpoNumber, setLpoNumber] = useState(invoice.lpo_number ?? "");
  const [lpoDate, setLpoDate] = useState(invoice.lpo_date ?? "");
  const [rows, setRows] = useState<LineState[]>(() =>
    lines.map((line) => ({
      description: line.description,
      qty: String(Number(line.qty)),
      price: String(line.price_includes_vat ? line.net_total : line.unit_price),
      vatRate: Number(line.vat_rate) === 0 ? "0" : "5",
      includesVat: line.price_includes_vat,
    })),
  );

  const change = (index: number, patch: Partial<LineState>) =>
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  function save(event: React.FormEvent) {
    event.preventDefault();
    setMessage(null);
    startTransition(async () => {
      const result = await updateTaxInvoiceDraft({
        invoiceId: invoice.id,
        orderNo: invoice.order_no,
        invoiceDate,
        doNumber,
        lpoNumber,
        lpoDate,
        lines: rows.map((row) => {
          const base = { description: row.description, vat_rate: row.vatRate === "0" ? (0 as const) : (5 as const) };
          return row.includesVat ? { ...base, gross_amount: row.price } : { ...base, qty: row.qty, unit_price: row.price };
        }),
      });
      setMessage(result.ok ? { ok: true, text: "Draft saved." } : { ok: false, text: result.error });
      if (result.ok) router.refresh();
    });
  }

  return (
    <form onSubmit={save} className="mt-3 rounded-lg border border-zinc-200 bg-white p-3 shadow-sm xl:p-5">
      <h2 className="text-base font-semibold text-zinc-950">Edit draft</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className={LABEL}>Invoice date<input required type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} className={INPUT} /></label>
        <label className={LABEL}>DO number<input value={doNumber} onChange={(e) => setDoNumber(e.target.value)} className={INPUT} /></label>
        <label className={LABEL}>LPO number<input value={lpoNumber} onChange={(e) => setLpoNumber(e.target.value)} className={INPUT} /></label>
        <label className={LABEL}>LPO date<input type="date" value={lpoDate} onChange={(e) => setLpoDate(e.target.value)} className={INPUT} /></label>
      </div>

      <div className="mt-4 space-y-3">
        {rows.map((row, index) => (
          <fieldset key={index} className="rounded-md border border-zinc-200 p-3">
            <legend className="px-1 text-xs font-semibold text-zinc-500">Line {index + 1}</legend>
            <label className={LABEL}>Description<textarea required rows={2} value={row.description} onChange={(e) => change(index, { description: e.target.value })} className="rounded-md border border-zinc-300 px-3 py-2 text-sm font-normal" /></label>
            <div className="mt-2 grid gap-3 sm:grid-cols-3">
              {row.includesVat ? (
                <label className={`${LABEL} sm:col-span-2`}>Stage amount including VAT (AED)<input required type="number" min="0" step="0.01" value={row.price} onChange={(e) => change(index, { price: e.target.value })} className={INPUT} /></label>
              ) : (
                <>
                  <label className={LABEL}>Qty<input required type="number" min="0.001" step="0.001" value={row.qty} onChange={(e) => change(index, { qty: e.target.value })} className={INPUT} /></label>
                  <label className={LABEL}>Unit price before VAT (AED)<input required type="number" min="0" step="0.01" value={row.price} onChange={(e) => change(index, { price: e.target.value })} className={INPUT} /></label>
                </>
              )}
              <label className={LABEL}>VAT<select value={row.vatRate} onChange={(e) => change(index, { vatRate: e.target.value as "5" | "0" })} className={`${INPUT} bg-white`}><option value="5">5%</option><option value="0">0%</option></select></label>
            </div>
            <div className="mt-2 flex flex-wrap gap-3 text-xs font-semibold">
              {index === 0 ? <button type="button" onClick={() => change(index, { description: withLpoReference(row.description, lpoNumber, lpoDate) })} className="text-emerald-800 underline">Add LPO to description</button> : null}
              {rows.length > 1 ? <button type="button" onClick={() => setRows(rows.filter((_, i) => i !== index))} className="text-red-700 underline">Remove line</button> : null}
            </div>
          </fieldset>
        ))}
      </div>

      {message ? <p role="alert" className={`mt-3 rounded-md px-3 py-2 text-xs ${message.ok ? "bg-emerald-50 text-emerald-900" : "bg-red-50 text-red-800"}`}>{message.text}</p> : null}
      <div className="mt-4 flex flex-wrap justify-between gap-3">
        <button type="button" onClick={() => setRows([...rows, { description: "", qty: "1", price: "", vatRate: "5", includesVat: false }])} className="min-h-11 rounded-md border border-zinc-300 px-4 text-sm font-semibold text-zinc-700">Add line</button>
        <button disabled={isPending} className="min-h-11 rounded-md bg-emerald-900 px-6 text-sm font-semibold text-white disabled:opacity-60">{isPending ? "Saving..." : "Save draft"}</button>
      </div>
      <p className="mt-2 text-xs text-zinc-500">Totals above update when you save. Saving also re-copies the client’s details from the client record.</p>
    </form>
  );
}
