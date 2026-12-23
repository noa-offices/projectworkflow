"use server";

import { revalidatePath } from "next/cache";
import { canViewClientPayments, requireActiveUser } from "@/lib/auth";
import { formatSafeActionError, logServerActionError } from "@/lib/action-errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient as createSupabaseClient } from "@/lib/supabase/server";
import type { TaxInvoiceLineRow, TaxInvoiceRow } from "@/lib/invoices/tax-invoice";
import { WAFEQ_API_BASE, wafeqApiHeaders, wafeqConfigProblem } from "@/lib/wafeq";
import {
  buildWafeqInvoice,
  readWafeqSubmit,
  vatMismatchAfterSend,
  vatMismatchBeforeSend,
  wafeqBuyerProblems,
  wafeqMessages,
} from "@/lib/wafeq-invoice";

export type SendEInvoiceResult = { ok: true; message: string } | { ok: false; error: string; details?: string[] };

async function callWafeq(path: string, init: RequestInit) {
  const response = await fetch(`${WAFEQ_API_BASE}${path}`, { ...init, cache: "no-store", signal: AbortSignal.timeout(30_000) });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: response.status, ok: response.ok, body };
}

export async function sendEInvoice(invoiceId: string): Promise<SendEInvoiceResult> {
  const { profile } = await requireActiveUser();
  if (!canViewClientPayments(profile?.role)) return { ok: false, error: "Forbidden." };
  const configProblem = wafeqConfigProblem();
  if (configProblem) return { ok: false, error: configProblem };
  // Checked before anything is sent: without it Wafeq's answer could not be saved.
  const admin = createAdminClient();
  if (!admin.client) return { ok: false, error: "The server admin key is not configured, so the result could not be saved." };

  const supabase = await createSupabaseClient();
  const [invoiceResult, linesResult, connectionResult] = await Promise.all([
    supabase.from("tax_invoices").select("*").eq("id", invoiceId).maybeSingle<TaxInvoiceRow>(),
    supabase.from("tax_invoice_lines").select("*").eq("invoice_id", invoiceId).order("line_no").returns<TaxInvoiceLineRow[]>(),
    supabase.from("wafeq_connections").select("taxpayer_id, grant_id").eq("environment", "sandbox")
      .maybeSingle<{ taxpayer_id: string; grant_id: string }>(),
  ]);
  const invoice = invoiceResult.data;
  const lines = linesResult.data ?? [];
  if (!invoice || linesResult.error || !lines.length) return { ok: false, error: "Could not load the invoice. Reload and try again." };
  if (invoice.status !== "finalised") return { ok: false, error: "Only a finalised invoice can be sent." };
  if (invoice.wafeq_document_id) return { ok: false, error: "This invoice was already sent." };
  if (!connectionResult.data) return { ok: false, error: "Wafeq is not connected. Connect it under Company Profile." };

  const problems = wafeqBuyerProblems(invoice);
  if (problems.length) return { ok: false, error: "Not sent. The invoice is missing buyer details:", details: problems };
  const mismatch = vatMismatchBeforeSend(invoice, lines);
  if (mismatch) return { ok: false, error: mismatch };

  const headers = wafeqApiHeaders(connectionResult.data);
  const body = JSON.stringify(buildWafeqInvoice(invoice, lines));

  // After an unanswered send, repeat it with the same key without validating: Wafeq may already hold this number.
  if (invoice.wafeq_status !== "sending") {
    let validation;
    try {
      validation = await callWafeq("/invoices/validate", { method: "POST", headers, body });
    } catch {
      return { ok: false, error: "Wafeq did not answer the check. Nothing was sent. Try again." };
    }
    if (!validation.ok || validation.body.valid !== true) {
      const details = wafeqMessages(validation.body);
      return { ok: false, error: `Not sent. Wafeq's check failed (status ${validation.status}).`, details };
    }
  }

  // Saves the Idempotency-Key and marks the invoice "sending" before Wafeq is called.
  const { data: key, error: keyError } = await supabase.rpc("begin_wafeq_submission", { p_invoice_id: invoiceId });
  if (keyError || typeof key !== "string") {
    logServerActionError("BEGIN WAFEQ SUBMISSION ERROR", keyError, { action: "begin_wafeq_submission", recordId: invoiceId });
    return { ok: false, error: formatSafeActionError("Nothing was sent", keyError) };
  }

  async function save(values: Record<string, string | null>) {
    const { error } = await admin.client!.from("tax_invoices")
      .update({ ...values, updated_at: new Date().toISOString() } as never)
      .eq("id", invoiceId);
    if (error) logServerActionError("SAVE WAFEQ RESULT ERROR", error, { action: "save_wafeq_result", recordId: invoiceId });
    revalidatePath(`/projects/invoices/${invoiceId}`);
    return !error;
  }

  let outcome;
  try {
    const sent = await callWafeq("/invoices", {
      method: "POST",
      headers: { ...headers, "Idempotency-Key": key, Prefer: "respond-async" },
      body,
    });
    outcome = readWafeqSubmit(sent.status, sent.body);
  } catch {
    outcome = { kind: "unknown" as const, message: "Wafeq did not answer. Send again; the same key prevents a duplicate." };
  }

  if (outcome.kind !== "accepted") {
    await save({ wafeq_status: outcome.kind === "refused" ? "refused" : "sending", wafeq_last_error: outcome.message });
    return { ok: false, error: outcome.message };
  }

  const accepted = {
    wafeq_document_id: outcome.documentId,
    wafeq_status: outcome.status,
    wafeq_last_error: outcome.message,
    einvoice_submitted_at: new Date().toISOString(),
  };
  if (!(await save(accepted))) {
    return { ok: false, error: `Wafeq accepted it as ${outcome.documentId}, but it could not be saved. Press Send again.` };
  }

  // Totals are only returned when the document is read back.
  let after: string | null | undefined;
  try {
    const read = await callWafeq(`/invoices/${encodeURIComponent(outcome.documentId)}`, { method: "GET", headers });
    after = read.ok ? vatMismatchAfterSend(invoice, read.body) : undefined;
  } catch {
    after = undefined;
  }
  if (after) {
    await save({ wafeq_last_error: after });
    return { ok: false, error: after };
  }
  return {
    ok: true,
    message: after === null ? "Sent. Wafeq's VAT and total match." : "Sent. Wafeq's totals could not be read, so VAT is not confirmed.",
  };
}
