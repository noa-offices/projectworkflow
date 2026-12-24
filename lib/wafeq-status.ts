// Reading Wafeq's document states, webhook events and webhook signatures, and building the credit note. Server only.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { TaxInvoiceLineRow, TaxInvoiceRow } from "./invoices/tax-invoice";
import { buildWafeqInvoice } from "./wafeq-invoice";

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value : null);
const record = (value: unknown) => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});

/** Our status for Wafeq's "status" / "delivery_status" words. Never returns "sending": that means we have no answer. */
export function deliveryStatus(...words: unknown[]) {
  const has = (...list: string[]) => words.some((word) => typeof word === "string" && list.includes(word));
  if (has("rejected")) return "rejected";
  if (has("failed", "attention_required")) return "failed";
  if (has("delivered", "forwarded", "delivered_confirmed", "received_by_ap")) return "delivered";
  if (has("issued")) return "reporting_only";
  if (has("queued", "sending", "retrying", "sent")) return "queued";
  return null;
}

/** An older event must not move a finished delivery back to "queued". */
export function keepStatus(current: string | null, next: string | null) {
  if (!next) return current;
  return next === "queued" && ["delivered", "rejected", "failed", "reporting_only", "reported", "withdrawn"].includes(current ?? "") ? current : next;
}

const TAX_EVENTS: Record<string, string> = { REPORTED: "reported", NOT_COMPLIANT: "rejected", WITHDRAWN: "withdrawn" };

export type DocumentState = { status: string | null; taxStatus: string | null; problem: string | null };

const FTA_REJECTED = "Rejected by the FTA";

/**
 * Wafeq replaces a rejected report itself: no credit note, no resend. The exception is a rejection after
 * delivery was rejected or missed, which needs a correction the app does not do yet.
 */
function ftaProblem(reason: string, delivery: string | null | undefined) {
  const next = delivery === "rejected" || delivery === "failed"
    ? "Delivery also failed, so this may need a correction the app cannot make yet. Ask Wafeq."
    : "Wafeq is sending a replacement report automatically.";
  return `${FTA_REJECTED}: ${reason.replace(/\.$/, "")}. ${next}`;
}

/** Whether a stored error is an FTA rejection that an accepted replacement report has made out of date. */
export function clearedByAcceptance(lastError: string | null, isCreditNote: boolean) {
  return Boolean(lastError?.startsWith(`${isCreditNote ? "Credit note: " : ""}${FTA_REJECTED}`));
}

/** From GET /invoices/{id} and GET /invoices/{id}/reports. Credit notes are read the same way. */
export function readWafeqDocument(document: Record<string, unknown>, reports: Record<string, unknown>): DocumentState {
  const items = Array.isArray(reports.items) ? reports.items.map(record) : [];
  // Reports are oldest first. "C2" is our report as the seller.
  const latest = items.filter((item) => item.corner === "C2").at(-1) ?? items.at(-1) ?? {};
  const status = deliveryStatus(document.status, document.delivery_status);
  let taxStatus = text(document.tdd_status);
  if (latest.fta_status === "rejected") taxStatus = "rejected";
  else if (latest.fta_status === "accepted" && taxStatus !== "withdrawn") taxStatus = "reported";

  const problems: string[] = [];
  if (status === "rejected" || status === "failed") {
    problems.push(`Delivery ${status}: ${text(document.delivery_reason_text) ?? text(document.delivery_reason_code) ?? "no reason given"}.`);
  }
  if (taxStatus === "rejected") problems.push(ftaProblem(text(latest.fta_status_detail) ?? "no reason given", status));
  return { status, taxStatus, problem: problems.join(" ") || null };
}

/** What one webhook event changes, or null for events that change nothing. */
export function readWafeqEvent(type: string, data: Record<string, unknown>, currentDelivery?: string | null) {
  const documentId = text(data.document_id);
  if (!documentId) return null;
  const reason = text(data.detail) ?? text(data.reason_code) ?? "no reason given";
  let state: DocumentState;
  if (type === "document.reported") {
    const taxStatus = TAX_EVENTS[String(data.tax_authority_status)] ?? null;
    if (!taxStatus) return null;
    state = { status: null, taxStatus, problem: taxStatus === "rejected" ? ftaProblem(reason, currentDelivery) : null };
  } else if (type === "document.sent" || type === "document.status") {
    const status = deliveryStatus(data.status, data.delivery_status, data.response_code === "RE" ? "rejected" : null);
    if (!status) return null;
    state = { status, taxStatus: null, problem: status === "rejected" || status === "failed" ? `Delivery ${status}: ${reason}.` : null };
  } else return null;
  return { documentId, sourceId: text(data.source_id), ...state };
}

/** A credit note has one status column: the FTA's answer, when there is one, wins over delivery. */
export function creditNoteStatus(current: string | null, state: DocumentState) {
  if (state.taxStatus && ["rejected", "reported", "withdrawn"].includes(state.taxStatus)) return state.taxStatus;
  return keepStatus(current, state.status);
}

/** Standard Webhooks: HMAC-SHA256 of "id.timestamp.body", header "v1,<base64>" (several may be listed). */
export function verifyWafeqWebhook(rawBody: string, headers: { get(name: string): string | null }, secret: string, now = Date.now()) {
  const id = headers.get("webhook-id");
  const timestamp = headers.get("webhook-timestamp");
  const signatures = headers.get("webhook-signature");
  if (!secret || !id || !timestamp || !signatures) return false;
  if (!(Math.abs(now / 1000 - Number(timestamp)) <= 300)) return false;
  const expected = createHmac("sha256", Buffer.from(secret.replace(/^whsec_/, ""), "base64"))
    .update(`${id}.${timestamp}.${rawBody}`)
    .digest();
  return signatures.split(" ").some((entry) => {
    const [version, value] = entry.split(",");
    const given = Buffer.from(value ?? "", "base64");
    return version === "v1" && given.length === expected.length && timingSafeEqual(given, expected);
  });
}

/** Full cancellation: the same buyer and lines, pointing at the invoice Wafeq already holds. */
export function buildWafeqCreditNote(invoice: TaxInvoiceRow, lines: TaxInvoiceLineRow[], issueDate: string) {
  const { invoice_number, due_date, source_id, issue_date, ...shared } = buildWafeqInvoice(invoice, lines);
  void due_date; // A credit note has none.
  void source_id;
  void issue_date;
  return {
    ...shared,
    credit_note_number: `CN-${invoice_number}`,
    issue_date: issueDate,
    source_id: `CN-${invoice.id}`,
    previous_invoice_source: "ap",
    previous_document_id: invoice.wafeq_document_id!,
    credit_note_reason_code: "DL8.61.1.A",
  };
}
