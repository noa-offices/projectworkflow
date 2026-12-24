"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  createEInvoiceCreditNote,
  refreshEInvoiceStatus,
  sendEInvoice,
  type SendEInvoiceResult,
} from "@/lib/invoices/wafeq-send-action";
import { creditNoteOnHold } from "@/lib/invoices/tax-invoice";

const STATUS_LABELS: Record<string, string> = {
  sending: "Sending: no answer yet",
  queued: "Queued for delivery",
  reporting_only: "Accepted: reporting to the FTA only",
  delivered: "Delivered",
  failed: "Delivery failed",
  rejected: "Rejected",
  refused: "Refused: not sent",
  reported: "Accepted by the FTA",
  withdrawn: "Withdrawn",
};

const TAX_LABELS: Record<string, string> = {
  not_reported: "Not reported yet",
  reporting: "Reporting",
  reported: "Accepted",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
  unresolved: "No answer yet",
};

const label = (labels: Record<string, string>, value: string) => labels[value] ?? value;

export function WafeqSendPanel({ invoiceId, finalised, status, taxStatus, documentId, creditNoteId, creditNoteStatus, lastError, configProblem }: {
  invoiceId: string;
  finalised: boolean;
  status: string | null;
  taxStatus: string | null;
  documentId: string | null;
  creditNoteId: string | null;
  creditNoteStatus: string | null;
  lastError: string | null;
  configProblem: string | null;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<SendEInvoiceResult | null>(null);
  const [reason, setReason] = useState("");

  function run(action: () => Promise<SendEInvoiceResult>, question?: string) {
    if (question && !window.confirm(question)) return;
    setResult(null);
    startTransition(async () => {
      try {
        setResult(await action());
        router.refresh();
      } catch {
        setResult({ ok: false, error: "Something went wrong. Reload the page to see the status." });
      }
    });
  }

  const button = "min-h-11 rounded-md px-4 text-sm font-semibold disabled:opacity-40";

  return (
    <section className="mt-3 rounded-lg border border-zinc-200 bg-white p-3 text-xs shadow-sm xl:p-5">
      <h2 className="text-sm font-semibold text-zinc-950">E-invoice (sandbox)</h2>
      <p className="mt-1 text-zinc-700">Wafeq status: <span className="font-semibold">{status ? label(STATUS_LABELS, status) : "Not sent"}</span></p>
      {taxStatus ? <p className="mt-1 text-zinc-700">FTA: <span className="font-semibold">{label(TAX_LABELS, taxStatus)}</span></p> : null}
      {documentId ? <p className="mt-1 break-all text-zinc-500">Document id: {documentId}</p> : null}
      {creditNoteStatus ? <p className="mt-2 text-zinc-700">Credit note: <span className="font-semibold">{label(STATUS_LABELS, creditNoteStatus)}</span></p> : null}
      {creditNoteId ? <p className="mt-1 break-all text-zinc-500">Credit note id: {creditNoteId}</p> : null}
      {lastError && (!result || result.ok) ? <p className="mt-2 rounded-md bg-red-50 px-3 py-2 text-red-800">{lastError}</p> : null}
      {result?.ok ? <p role="status" className="mt-2 rounded-md bg-emerald-50 px-3 py-2 text-emerald-900">{result.message}</p> : null}
      {result && !result.ok ? (
        <div role="alert" className="mt-2 rounded-md bg-red-50 px-3 py-2 text-red-800">
          <p>{result.error}</p>
          {result.details?.length ? <ul className="mt-1 list-disc pl-4">{result.details.map((detail, index) => <li key={index}>{detail}</li>)}</ul> : null}
        </div>
      ) : null}
      {configProblem ? <p className="mt-2 text-amber-800">{configProblem}</p> : null}

      {!configProblem ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {finalised && !documentId ? (
            <button type="button" disabled={isPending} className={`${button} bg-emerald-900 text-white`}
              onClick={() => run(() => sendEInvoice(invoiceId), "Send this invoice to the Wafeq sandbox?")}>
              {isPending ? "Sending..." : status === "sending" ? "Send again (same key)" : "Send e-invoice (sandbox)"}
            </button>
          ) : null}
          {documentId ? (
            <button type="button" disabled={isPending} className={`${button} border border-zinc-300 text-zinc-800`}
              onClick={() => run(() => refreshEInvoiceStatus(invoiceId))}>
              {isPending ? "Working..." : "Refresh status"}
            </button>
          ) : null}
        </div>
      ) : null}

      {!configProblem && finalised && documentId && !creditNoteId && !creditNoteOnHold(taxStatus, creditNoteStatus) ? (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-semibold text-red-700">Create credit note (cancels the invoice)</summary>
          <form
            className="mt-2 grid gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              run(() => createEInvoiceCreditNote(invoiceId, reason), "Send a credit note for the full amount? This cannot be undone.");
            }}
          >
            <label className="grid gap-1 font-semibold text-zinc-700">
              Reason
              <input required value={reason} onChange={(event) => setReason(event.target.value)} className="h-10 w-full rounded-md border border-zinc-300 px-3 text-sm font-normal" />
            </label>
            <button disabled={isPending || !reason.trim()} className={`${button} justify-self-start border border-red-300 text-red-700`}>
              {isPending ? "Sending..." : creditNoteStatus === "sending" ? "Send credit note again (same key)" : "Create credit note"}
            </button>
          </form>
        </details>
      ) : null}
    </section>
  );
}
