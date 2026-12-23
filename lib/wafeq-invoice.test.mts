import assert from "node:assert/strict";
import test from "node:test";
import type { TaxInvoiceLineRow, TaxInvoiceRow } from "./invoices/tax-invoice";
import {
  buildWafeqInvoice,
  readWafeqSubmit,
  vatMismatchAfterSend,
  vatMismatchBeforeSend,
  wafeqBuyerProblems,
} from "./wafeq-invoice";

const invoice = {
  id: "11111111-1111-1111-1111-111111111111",
  invoice_number: "TEST-0009",
  invoice_date: "2026-12-23",
  client_company_name: "Sandbox Buyer LLC",
  client_trn: "199920000000003",
  client_address: "Office 1",
  client_city: "Dubai",
  client_emirate_code: "DXB",
  client_legal_registration_type: "TL",
  client_legal_registration_number: "123456",
  client_legal_registration_authority: "DED",
  subtotal: "952.38",
  vat_amount: "47.62",
  total: "1000.00",
} as TaxInvoiceRow;

const stageLine = {
  line_no: 1, description: "50% Advance", qty: "1.000", unit_price: "952.38", amount: "952.38",
  vat_rate: "5.00", vat_amount: "47.62", net_total: "1000.00", price_includes_vat: true,
} as TaxInvoiceLineRow;

test("a stage invoice is sent VAT-inclusive with the buyer's test id", () => {
  const body = buildWafeqInvoice(invoice, [stageLine]);
  assert.equal(body.tax_amount_type, "TAX_INCLUSIVE");
  assert.equal(body.due_date, body.issue_date);
  assert.equal(body.customer.id, "0235:1999200000");
  assert.equal(body.customer.address.country_subentity, "DXB");
  assert.deepEqual(body.customer.legal_registration, { id: "123456", type: "TL", authority: "DED" });
  assert.deepEqual(body.line_items[0], { description: "50% Advance", quantity: 1, unit_price: 1000, tax_category: "S", tax_percent: 5 });
  assert.equal(vatMismatchBeforeSend(invoice, [stageLine]), null);
});

test("a mixed invoice is sent VAT-exclusive, and a fils difference stops it", () => {
  const extra = { ...stageLine, line_no: 2, qty: "2.000", unit_price: "10.00", amount: "20.00", vat_amount: "1.00", net_total: "21.00", price_includes_vat: false };
  const mixed = { ...invoice, subtotal: "972.38", vat_amount: "48.62", total: "1021.00" };
  const body = buildWafeqInvoice(mixed, [stageLine, extra]);
  assert.equal(body.tax_amount_type, "TAX_EXCLUSIVE");
  assert.deepEqual(body.line_items.map((line) => [line.quantity, line.unit_price]), [[1, 952.38], [2, 10]]);
  assert.equal(vatMismatchBeforeSend(mixed, [stageLine, extra]), null);
  assert.match(vatMismatchBeforeSend({ ...mixed, vat_amount: "48.63" }, [stageLine, extra]) ?? "", /Not sent/);
});

test("Wafeq's recorded totals are compared with ours", () => {
  assert.equal(vatMismatchAfterSend(invoice, { tax_total_exact: "47.62", total_exact: "1000.00" }), null);
  assert.match(vatMismatchAfterSend(invoice, { tax_total: 47.61, total: 1000 }) ?? "", /differs/);
  assert.equal(vatMismatchAfterSend(invoice, {}), undefined);
});

test("missing buyer details are listed before anything is sent", () => {
  assert.deepEqual(wafeqBuyerProblems(invoice), []);
  assert.equal(wafeqBuyerProblems({ ...invoice, client_trn: "123", client_city: null }).length, 2);
});

test("answers decide whether to keep, retry with the same key, or use a new key", () => {
  const accepted = readWafeqSubmit(202, { status: "queued", document_id: "inv_1" });
  assert.equal(accepted.kind, "accepted");
  assert.equal(readWafeqSubmit(200, { success: false, status: "failed", document_id: "inv_1" }).kind, "accepted");
  assert.equal(readWafeqSubmit(200, { success: false, status: "duplicate_number", error: "Used." }).kind, "refused");
  assert.equal(readWafeqSubmit(422, { detail: [{ loc: ["customer"], msg: "Bad" }] }).kind, "refused");
  assert.equal(readWafeqSubmit(503, {}).kind, "unknown");
  assert.equal(readWafeqSubmit(409, { detail: { code: "idempotency_in_progress" } }).kind, "unknown");
  assert.equal(readWafeqSubmit(409, { detail: { code: "idempotency_key_reused" } }).kind, "refused");
});
