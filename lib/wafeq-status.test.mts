import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import type { TaxInvoiceLineRow, TaxInvoiceRow } from "./invoices/tax-invoice";
import {
  buildWafeqCreditNote,
  clearedByAcceptance,
  creditNoteStatus,
  keepStatus,
  readWafeqDocument,
  readWafeqEvent,
  verifyWafeqWebhook,
} from "./wafeq-status";

test("a document and its reports give delivery and FTA states", () => {
  assert.deepEqual(readWafeqDocument({ status: "delivered", delivery_status: "forwarded", tdd_status: "reporting" }, { items: [{ corner: "C2", fta_status: "accepted" }] }),
    { status: "delivered", taxStatus: "reported", problem: null });
  const rejected = readWafeqDocument({ status: "delivered", tdd_status: "reporting" }, { items: [{ corner: "C2", fta_status: "rejected", fta_status_detail: "Bad TRN" }] });
  assert.equal(rejected.taxStatus, "rejected");
  assert.match(rejected.problem ?? "", /Bad TRN/);
  assert.equal(readWafeqDocument({ status: "issued", delivery_status: "not_applicable" }, {}).status, "reporting_only");
});

test("webhook events map to states, and a late 'queued' changes nothing", () => {
  assert.equal(readWafeqEvent("document.reported", { document_id: "inv_1", tax_authority_status: "NOT_COMPLIANT" })?.taxStatus, "rejected");
  assert.equal(readWafeqEvent("document.status", { document_id: "inv_1", delivery_status: "delivered_confirmed" })?.status, "delivered");
  assert.equal(readWafeqEvent("taxpayer.updated", { document_id: "inv_1" }), null);
  assert.equal(keepStatus("delivered", "queued"), "delivered");
  assert.equal(keepStatus("queued", "delivered"), "delivered");
  assert.equal(creditNoteStatus("queued", { status: "delivered", taxStatus: "rejected", problem: null }), "rejected");
});

test("only a correctly signed, recent webhook is accepted", () => {
  const secret = `whsec_${Buffer.from("test-secret").toString("base64")}`;
  const now = 1_800_000_000_000;
  const body = '{"type":"document.reported"}';
  const signature = createHmac("sha256", Buffer.from("test-secret")).update(`evt_1.1800000000.${body}`).digest("base64");
  const headers = new Headers({ "webhook-id": "evt_1", "webhook-timestamp": "1800000000", "webhook-signature": `v1,wrong v1,${signature}` });
  assert.equal(verifyWafeqWebhook(body, headers, secret, now), true);
  assert.equal(verifyWafeqWebhook(`${body} `, headers, secret, now), false);
  assert.equal(verifyWafeqWebhook(body, headers, secret, now + 600_000), false);
  assert.equal(verifyWafeqWebhook(body, headers, "", now), false);
});

test("a credit note repeats the invoice and points at its Wafeq document", () => {
  const invoice = {
    id: "abc", invoice_number: "TEST-0005", invoice_date: "2026-12-23", wafeq_document_id: "inv_9",
    client_company_name: "Buyer", client_trn: "199920000000003", client_address: "A", client_city: "Dubai", client_emirate_code: "DXB",
  } as TaxInvoiceRow;
  const line = { description: "Stage", qty: "1", unit_price: "100", amount: "100", vat_rate: "5", net_total: "105", price_includes_vat: true } as TaxInvoiceLineRow;
  const body = buildWafeqCreditNote(invoice, [line], "2026-12-24");
  assert.equal(body.credit_note_number, "CN-TEST-0005");
  assert.equal(body.previous_document_id, "inv_9");
  assert.equal(body.issue_date, "2026-12-24");
  assert.equal("due_date" in body, false);
  assert.equal("invoice_number" in body, false);
  assert.equal(body.line_items[0].unit_price, 105);
});

test("an FTA rejection says Wafeq is replacing the report, not to send a credit note", () => {
  const read = readWafeqDocument({ status: "delivered", tdd_status: "rejected" }, { items: [{ corner: "C2", fta_status: "rejected", fta_status_detail: "Bad TRN." }] });
  assert.equal(read.problem, "Rejected by the FTA: Bad TRN. Wafeq is sending a replacement report automatically.");
  const event = readWafeqEvent("document.reported", { document_id: "inv_1", tax_authority_status: "NOT_COMPLIANT", detail: "Bad TRN" });
  assert.equal(event?.problem, "Rejected by the FTA: Bad TRN. Wafeq is sending a replacement report automatically.");
});

test("an FTA rejection after a failed delivery does not promise a replacement", () => {
  const read = readWafeqDocument({ status: "rejected", tdd_status: "rejected", delivery_reason_text: "Unknown buyer" }, {});
  assert.doesNotMatch(read.problem ?? "", /replacement report/);
  assert.match(read.problem ?? "", /correction/);
});

test("the latest report decides the FTA status", () => {
  const rejected = { corner: "C2", fta_status: "rejected" };
  const accepted = { corner: "C2", fta_status: "accepted" };
  assert.deepEqual(readWafeqDocument({ status: "delivered", tdd_status: "rejected" }, { items: [rejected, accepted] }),
    { status: "delivered", taxStatus: "reported", problem: null });
});

test("an accepted replacement clears the stored FTA rejection, and nothing else", () => {
  assert.equal(clearedByAcceptance("Rejected by the FTA: x.", false), true);
  assert.equal(clearedByAcceptance("Credit note: Rejected by the FTA: x.", true), true);
  assert.equal(clearedByAcceptance("Credit note: Rejected by the FTA: x.", false), false);
  assert.equal(clearedByAcceptance("Delivery failed: x.", false), false);
  assert.equal(clearedByAcceptance(null, false), false);
});
