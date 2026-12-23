import assert from "node:assert/strict";
import test from "node:test";
import { eInvoiceWarnings, formatInvoiceDate, stageLineDescription, withLpoReference } from "./tax-invoice";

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
