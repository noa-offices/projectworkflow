"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { sendEInvoice, type SendEInvoiceResult } from "@/lib/invoices/wafeq-send-action";

const STATUS_LABELS: Record<string, string> = {
  sending: "Sending: no answer yet",
  queued: "Queued for delivery",
  reporting_only: "Accepted: reporting to the FTA only",
  delivered: "Delivered",
  failed: "Reported, delivery failed",
  refused: "Refused: not sent",
};

export function WafeqSendPanel({ invoiceId, status, documentId, lastError, configProblem }: {
  invoiceId: string;
  status: string | null;
  documentId: string | null;
  lastError: string | null;
  configProblem: string | null;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<SendEInvoiceResult | null>(null);

  function send() {
    if (!window.confirm("Send this invoice to the Wafeq sandbox?")) return;
    setResult(null);
    startTransition(async () => {
      try {
        setResult(await sendEInvoice(invoiceId));
        router.refresh();
      } catch {
        setResult({ ok: false, error: "Something went wrong. Reload the page to see the status." });
      }
    });
  }

  return (
    <section className="mt-3 rounded-lg border border-zinc-200 bg-white p-3 text-xs shadow-sm xl:p-5">
      <h2 className="text-sm font-semibold text-zinc-950">E-invoice (sandbox)</h2>
      <p className="mt-1 text-zinc-700">Wafeq status: <span className="font-semibold">{status ? STATUS_LABELS[status] ?? status : "Not sent"}</span></p>
      {documentId ? <p className="mt-1 break-all text-zinc-500">Document id: {documentId}</p> : null}
      {lastError && !result ? <p className="mt-2 rounded-md bg-red-50 px-3 py-2 text-red-800">{lastError}</p> : null}
      {result?.ok ? <p role="status" className="mt-2 rounded-md bg-emerald-50 px-3 py-2 text-emerald-900">{result.message}</p> : null}
      {result && !result.ok ? (
        <div role="alert" className="mt-2 rounded-md bg-red-50 px-3 py-2 text-red-800">
          <p>{result.error}</p>
          {result.details?.length ? <ul className="mt-1 list-disc pl-4">{result.details.map((detail, index) => <li key={index}>{detail}</li>)}</ul> : null}
        </div>
      ) : null}
      {configProblem ? <p className="mt-2 text-amber-800">{configProblem}</p> : null}
      {!documentId && !configProblem ? (
        <button type="button" onClick={send} disabled={isPending} className="mt-3 min-h-11 rounded-md bg-emerald-900 px-4 text-sm font-semibold text-white disabled:opacity-40">
          {isPending ? "Sending..." : status === "sending" ? "Send again (same key)" : "Send e-invoice (sandbox)"}
        </button>
      ) : null}
    </section>
  );
}
