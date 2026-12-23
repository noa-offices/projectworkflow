"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cancelTaxInvoice } from "@/lib/invoices/tax-invoice-actions";

export function TaxInvoiceCancelForm({ invoiceId, orderNo }: { invoiceId: string; orderNo: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  function cancel(event: React.FormEvent) {
    event.preventDefault();
    if (!window.confirm("Cancel this invoice? This cannot be undone.")) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await cancelTaxInvoice({ invoiceId, orderNo, reason });
        if (result.ok) router.refresh();
        else setError(result.error);
      } catch {
        setError("Something went wrong. Check your connection, reload and try again.");
      }
    });
  }

  return (
    <details className="mt-3 rounded-lg border border-zinc-200 bg-white p-3 shadow-sm xl:p-5">
      <summary className="cursor-pointer text-sm font-semibold text-red-700">Cancel invoice</summary>
      <form onSubmit={cancel} className="mt-3 grid gap-3">
        <label className="grid gap-1 text-xs font-semibold text-zinc-700">
          Reason
          <input required value={reason} onChange={(e) => setReason(e.target.value)} className="h-10 w-full rounded-md border border-zinc-300 px-3 text-sm font-normal" />
        </label>
        <p className="text-xs text-zinc-500">The invoice stays on record as cancelled and its number is never used again.</p>
        {error ? <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-800">{error}</p> : null}
        <button disabled={isPending || !reason.trim()} className="min-h-11 justify-self-start rounded-md border border-red-300 px-4 text-sm font-semibold text-red-700 disabled:opacity-40">
          {isPending ? "Cancelling..." : "Cancel invoice"}
        </button>
      </form>
    </details>
  );
}
