"use server";

import { revalidatePath } from "next/cache";
import { canViewClientPayments, requireActiveUser } from "@/lib/auth";
import { formatSafeActionError, logServerActionError } from "@/lib/action-errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient as createSupabaseClient } from "@/lib/supabase/server";
import { creditNoteOnHold, type TaxInvoiceLineRow, type TaxInvoiceRow } from "@/lib/invoices/tax-invoice";
import { WAFEQ_API_BASE, wafeqApiHeaders, wafeqConfigProblem } from "@/lib/wafeq";
import {
  buildWafeqInvoice,
  readWafeqSubmit,
  vatMismatchAfterSend,
  vatMismatchBeforeSend,
  wafeqBuyerProblems,
  wafeqMessages,
  type WafeqSubmitOutcome,
} from "@/lib/wafeq-invoice";
import { buildWafeqCreditNote, creditNoteStatus, keepStatus, readWafeqDocument } from "@/lib/wafeq-status";

export type SendEInvoiceResult = { ok: true; message: string } | { ok: false; error: string; details?: string[] };

async function callWafeq(path: string, init: RequestInit) {
  const response = await fetch(`${WAFEQ_API_BASE}${path}`, { ...init, cache: "no-store", signal: AbortSignal.timeout(30_000) });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: response.status, ok: response.ok, body };
}

/** The checks and data every Wafeq action needs. */
async function wafeqContext(invoiceId: string) {
  const { user, profile } = await requireActiveUser();
  if (!canViewClientPayments(profile?.role)) return { error: "Forbidden." } as const;
  const configProblem = wafeqConfigProblem();
  if (configProblem) return { error: configProblem } as const;
  // Checked before anything is sent: without it Wafeq's answer could not be saved.
  const admin = createAdminClient();
  if (!admin.client) return { error: "The server admin key is not configured, so the result could not be saved." } as const;
  const adminClient = admin.client;

  const supabase = await createSupabaseClient();
  const [invoiceResult, linesResult, connectionResult] = await Promise.all([
    supabase.from("tax_invoices").select("*").eq("id", invoiceId).maybeSingle<TaxInvoiceRow>(),
    supabase.from("tax_invoice_lines").select("*").eq("invoice_id", invoiceId).order("line_no").returns<TaxInvoiceLineRow[]>(),
    supabase.from("wafeq_connections").select("taxpayer_id, grant_id").eq("environment", "sandbox")
      .maybeSingle<{ taxpayer_id: string; grant_id: string }>(),
  ]);
  const invoice = invoiceResult.data;
  const lines = linesResult.data ?? [];
  if (!invoice || linesResult.error || !lines.length) return { error: "Could not load the invoice. Reload and try again." } as const;
  if (!connectionResult.data) return { error: "Wafeq is not connected. Connect it under Company Profile." } as const;

  async function save(values: Record<string, string | null>) {
    const { error } = await adminClient.from("tax_invoices")
      .update({ ...values, updated_at: new Date().toISOString() } as never)
      .eq("id", invoiceId);
    if (error) logServerActionError("SAVE WAFEQ RESULT ERROR", error, { action: "save_wafeq_result", recordId: invoiceId });
    revalidatePath(`/projects/invoices/${invoiceId}`);
    revalidatePath(`/projects/orders/${encodeURIComponent(invoice!.order_no)}`);
    return !error;
  }

  return { error: null, user, supabase, invoice, lines, headers: wafeqApiHeaders(connectionResult.data), save } as const;
}

type Context = Extract<Awaited<ReturnType<typeof wafeqContext>>, { error: null }>;

/** Validates (unless an earlier send is unanswered), saves the key, then submits. */
async function submitDocument(
  { supabase, invoice, headers }: Context,
  path: "/invoices" | "/credit-notes",
  body: string,
  unanswered: boolean,
): Promise<WafeqSubmitOutcome | { kind: "stopped"; error: string; details?: string[] }> {
  // Wafeq may already hold this number after an unanswered send, so it is repeated with the same key, unchecked.
  if (!unanswered) {
    let validation;
    try {
      validation = await callWafeq(`${path}/validate`, { method: "POST", headers, body });
    } catch {
      return { kind: "stopped", error: "Wafeq did not answer the check. Nothing was sent. Try again." };
    }
    if (!validation.ok || validation.body.valid !== true) {
      return { kind: "stopped", error: `Not sent. Wafeq's check failed (status ${validation.status}).`, details: wafeqMessages(validation.body) };
    }
  }

  // Saves the Idempotency-Key and marks the document "sending" before Wafeq is called.
  const { data: key, error } = await supabase.rpc("begin_wafeq_submission", {
    p_invoice_id: invoice.id,
    p_credit_note: path === "/credit-notes",
  });
  if (error || typeof key !== "string") {
    logServerActionError("BEGIN WAFEQ SUBMISSION ERROR", error, { action: "begin_wafeq_submission", recordId: invoice.id });
    return { kind: "stopped", error: formatSafeActionError("Nothing was sent", error) };
  }

  try {
    const sent = await callWafeq(path, { method: "POST", headers: { ...headers, "Idempotency-Key": key, Prefer: "respond-async" }, body });
    return readWafeqSubmit(sent.status, sent.body);
  } catch {
    return { kind: "unknown", message: "Wafeq did not answer. Send again; the same key prevents a duplicate." };
  }
}

export async function sendEInvoice(invoiceId: string): Promise<SendEInvoiceResult> {
  const context = await wafeqContext(invoiceId);
  if (context.error !== null) return { ok: false, error: context.error };
  const { invoice, lines, headers, save } = context;
  if (invoice.status !== "finalised") return { ok: false, error: "Only a finalised invoice can be sent." };
  if (invoice.wafeq_document_id) return { ok: false, error: "This invoice was already sent." };

  const problems = wafeqBuyerProblems(invoice);
  if (problems.length) return { ok: false, error: "Not sent. The invoice is missing buyer details:", details: problems };
  const mismatch = vatMismatchBeforeSend(invoice, lines);
  if (mismatch) return { ok: false, error: mismatch };

  const outcome = await submitDocument(context, "/invoices", JSON.stringify(buildWafeqInvoice(invoice, lines)), invoice.wafeq_status === "sending");
  if (outcome.kind === "stopped") return { ok: false, error: outcome.error, details: outcome.details };
  if (outcome.kind !== "accepted") {
    await save({ wafeq_status: outcome.kind === "refused" ? "refused" : "sending", wafeq_last_error: outcome.message });
    return { ok: false, error: outcome.message };
  }

  const saved = await save({
    wafeq_document_id: outcome.documentId,
    wafeq_status: outcome.status,
    wafeq_last_error: outcome.message,
    einvoice_submitted_at: new Date().toISOString(),
  });
  if (!saved) return { ok: false, error: `Wafeq accepted it as ${outcome.documentId}, but it could not be saved. Press Send again.` };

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

async function readDocument(documentId: string, headers: Record<string, string>) {
  const id = encodeURIComponent(documentId);
  const [document, reports] = await Promise.all([
    callWafeq(`/invoices/${id}`, { method: "GET", headers }),
    callWafeq(`/invoices/${id}/reports`, { method: "GET", headers }),
  ]);
  if (!document.ok) throw new Error(`Wafeq answered ${document.status}. ${wafeqMessages(document.body).join(" ")}`);
  return { body: document.body, state: readWafeqDocument(document.body, reports.ok ? reports.body : {}) };
}

export async function refreshEInvoiceStatus(invoiceId: string): Promise<SendEInvoiceResult> {
  const context = await wafeqContext(invoiceId);
  if (context.error !== null) return { ok: false, error: context.error };
  const { invoice, headers, save } = context;
  if (!invoice.wafeq_document_id) return { ok: false, error: "This invoice has not been sent." };

  try {
    const original = await readDocument(invoice.wafeq_document_id, headers);
    const credit = invoice.wafeq_credit_note_id ? await readDocument(invoice.wafeq_credit_note_id, headers) : null;
    const problems = [
      vatMismatchAfterSend(invoice, original.body),
      original.state.problem,
      credit?.state.problem ? `Credit note: ${credit.state.problem}` : null,
    ].filter(Boolean).join(" ");
    const saved = await save({
      wafeq_status: keepStatus(invoice.wafeq_status, original.state.status),
      wafeq_tax_status: original.state.taxStatus ?? invoice.wafeq_tax_status,
      wafeq_last_error: problems || null,
      ...(credit ? { wafeq_credit_note_status: creditNoteStatus(invoice.wafeq_credit_note_status, credit.state) } : {}),
    });
    return saved ? { ok: true, message: "Status refreshed." } : { ok: false, error: "The status could not be saved." };
  } catch (error) {
    return { ok: false, error: `Could not refresh. ${error instanceof Error ? error.message : ""}`.trim() };
  }
}

/** Cancels a sent invoice in full. It is marked cancelled once Wafeq accepts the credit note. */
export async function createEInvoiceCreditNote(invoiceId: string, reason: string): Promise<SendEInvoiceResult> {
  if (!reason.trim()) return { ok: false, error: "A reason is required." };
  const context = await wafeqContext(invoiceId);
  if (context.error !== null) return { ok: false, error: context.error };
  const { user, invoice, lines, save } = context;
  if (invoice.status !== "finalised" || !invoice.wafeq_document_id) return { ok: false, error: "Only a sent invoice can have a credit note." };
  if (invoice.wafeq_credit_note_id) return { ok: false, error: "The credit note was already sent." };
  if (creditNoteOnHold(invoice.wafeq_tax_status, invoice.wafeq_credit_note_status)) {
    return { ok: false, error: "A credit note cannot be sent while the FTA has the report as rejected. Press Refresh status." };
  }

  // The date is fixed on the first attempt, so a repeated send has exactly the same content.
  const unanswered = invoice.wafeq_credit_note_status === "sending";
  const startedAt = (unanswered && invoice.wafeq_credit_note_submitted_at) || new Date().toISOString();
  if (!(await save({ wafeq_credit_note_submitted_at: startedAt }))) return { ok: false, error: "Nothing was sent: the invoice could not be updated." };
  const issueDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(new Date(startedAt));

  const body = JSON.stringify(buildWafeqCreditNote(invoice, lines, issueDate));
  const outcome = await submitDocument(context, "/credit-notes", body, unanswered);
  if (outcome.kind === "stopped") return { ok: false, error: outcome.error, details: outcome.details };
  if (outcome.kind !== "accepted") {
    const message = `Credit note: ${outcome.message}`;
    await save({ wafeq_credit_note_status: outcome.kind === "refused" ? "refused" : "sending", wafeq_last_error: message });
    return { ok: false, error: message };
  }

  const saved = await save({
    wafeq_credit_note_id: outcome.documentId,
    wafeq_credit_note_status: outcome.status,
    wafeq_last_error: outcome.message,
    status: "cancelled",
    cancel_reason: `${reason.trim()} (credit note CN-${invoice.invoice_number})`,
    cancelled_at: new Date().toISOString(),
    cancelled_by: user.id,
  });
  return saved
    ? { ok: true, message: "Credit note sent. The invoice is now cancelled." }
    : { ok: false, error: `Wafeq accepted the credit note as ${outcome.documentId}, but it could not be saved. Press the button again.` };
}
