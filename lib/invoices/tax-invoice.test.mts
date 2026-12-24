import assert from "node:assert/strict";
import test from "node:test";
import { amountInWords, applyLpoToStageLines, creditNoteOnHold, eInvoiceWarnings, formatInvoiceDate, stageLineDescription, withLpoReference } from "./tax-invoice";

test("stage description follows the NOA wording", () => {
  assert.equal(
    stageLineDescription({ title: "Progress Payment after Initial Handover", percentage: "5.0000", quotationNo: "Q-10" }),
    "05% Progress Payment after Initial Handover, Ref Quote No. Q-10",
  );
  assert.equal(stageLineDescription({ title: "50% advance", percentage: 50, quotationNo: null }), "50% advance");
  assert.equal(stageLineDescription({ title: "Final payment", percentage: null, quotationNo: null }), "Final payment");
});

test("LPO reference is added once and replaced when it changes", () => {
  const first = withLpoReference("05% Stage, Ref Quote No. Q-10", "PO-1", "2026-03-04");
  assert.equal(first, "05% Stage, Ref Quote No. Q-10, PO#PO-1, dtd 04/03/2026");
  assert.equal(withLpoReference(first, "PO-2", ""), "05% Stage, Ref Quote No. Q-10, PO#PO-2");
  assert.equal(withLpoReference(first, "", ""), "05% Stage, Ref Quote No. Q-10");
});

test("e-invoicing warnings", () => {
  const complete = {
    client_trn: "100000000000003",
    client_emirate_code: "DXB",
    client_legal_registration_type: "TL",
    client_legal_registration_number: "1",
    client_legal_registration_authority: "DED",
  };
  assert.deepEqual(eInvoiceWarnings(complete), []);
  assert.equal(eInvoiceWarnings({ ...complete, client_trn: "123", client_emirate_code: null, client_legal_registration_number: " " }).length, 3);
});

test("dates show as DD/MM/YYYY", () => {
  assert.equal(formatInvoiceDate("2026-12-23"), "23/12/2026");
  assert.equal(formatInvoiceDate(null), "");
});

test("amount in words for the invoice total", () => {
  assert.equal(amountInWords(6834.75), "SIX THOUSAND EIGHT HUNDRED AND THIRTY FOUR DIRHAMS 75/100 ONLY");
  assert.equal(amountInWords("6000.00"), "SIX THOUSAND DIRHAMS 00/100 ONLY");
  assert.equal(amountInWords("1000015.05"), "ONE MILLION AND FIFTEEN DIRHAMS 05/100 ONLY");
  assert.equal(amountInWords("12019.99"), "TWELVE THOUSAND AND NINETEEN DIRHAMS 99/100 ONLY");
  assert.equal(amountInWords("100"), "ONE HUNDRED DIRHAMS 00/100 ONLY");
  assert.equal(amountInWords("115250"), "ONE HUNDRED AND FIFTEEN THOUSAND TWO HUNDRED AND FIFTY DIRHAMS 00/100 ONLY");
  assert.equal(amountInWords("0.50"), "ZERO DIRHAMS 50/100 ONLY");
});

test("LPO reference is applied to stage lines only", () => {
  const lines = [
    { description: "05% Handover", vat_rate: 5 as const, gross_amount: "100" },
    { description: "Extra chair", vat_rate: 5 as const, qty: "1", unit_price: "10" },
  ];
  const first = applyLpoToStageLines(lines, "PO,1 (A)", "2026-12-01");
  assert.equal(first[0].description, "05% Handover, PO#PO,1 (A), dtd 01/12/2026");
  assert.equal(first[1].description, "Extra chair");
  // Saving again adds nothing; a new number or date replaces the old one; clearing removes it.
  assert.deepEqual(applyLpoToStageLines(first, "PO,1 (A)", "2026-12-01", "PO,1 (A)"), first);
  assert.equal(applyLpoToStageLines(first, "77", "", "PO,1 (A)")[0].description, "05% Handover, PO#77");
  assert.equal(applyLpoToStageLines(first, "", "", "PO,1 (A)")[0].description, "05% Handover");
  const typedAfter = [{ ...lines[0], description: "05% Handover, PO#12, dtd 01/12/2026, second floor" }];
  assert.equal(applyLpoToStageLines(typedAfter, "12", "2026-12-02", "12")[0].description, "05% Handover, second floor, PO#12, dtd 02/12/2026");
  assert.equal(applyLpoToStageLines(lines, "", ""), lines);
});

test("no credit note is offered while the FTA rejection is being replaced", () => {
  assert.equal(creditNoteOnHold("rejected", null), true);
  assert.equal(creditNoteOnHold("reported", null), false);
  assert.equal(creditNoteOnHold(null, null), false);
  // An unanswered credit note must still be repeatable.
  assert.equal(creditNoteOnHold("rejected", "sending"), false);
});
