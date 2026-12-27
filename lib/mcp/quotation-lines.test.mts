import assert from "node:assert/strict";
import test from "node:test";
import { quotationEditBlockedReason } from "./quotation-edit";

test("statuses before client confirmation stay editable", () => {
  for (const status of ["draft", "review", "revision", "ready", "sent"]) assert.equal(quotationEditBlockedReason({ status, layout_settings: {} }), null, status);
});

test("confirmed or closed quotations are blocked and point to a revision", () => {
  for (const status of ["client_confirmed", "on_hold", "cancelled", "archived", "completed"]) {
    assert.match(quotationEditBlockedReason({ status, layout_settings: {} }) ?? "", /revision/i, status);
  }
});

import { planQuotationEdit, type EditLine } from "./quotation-edit";

const quotation = { id: "q", quotation_no: "QN-1", status: "draft", layout_settings: { pricing_rule: "whole_aed_v1" }, workspace_version: "v1", vat_percent: 5, overall_discount_type: "none", overall_discount_value: 0, subtotal: 300, discount_total: 0, vat_amount: 15, grand_total: 315 };
const line = (id: string, extra: Partial<EditLine> = {}): EditLine => ({
  id, is_active: true, section_id: "s1", sort_order: 1, parent_item_id: null, item_type: "product", qty: 1, unit_price: 100, discount_type: "none", discount_value: 0,
  net_price: 100, net_total: 100, is_optional: false, include_in_total: true, is_rate_only: false, line_style: "normal", item_name_snapshot: id,
  proposed_image_url_snapshot: null, specified_image_url_snapshot: null, specification_snapshot: "spec", size_snapshot: "W1200", ...extra,
} as EditLine);
const sections = [{ id: "s1", section_title: "Office" }, { id: "s2", section_title: "Meeting" }];

test("qty change reprices the line and the totals", () => {
  const plan = planQuotationEdit(quotation, [line("a"), line("b", { qty: 2, net_total: 200 })], sections, [{ type: "qty", line_id: "a", qty: 3 }]);
  assert.deepEqual(plan.ops, [{ op: "update_line", line_id: "a", fields: { qty: 3, net_price: 100, net_total: 300 } }]);
  assert.equal(plan.totalsAfter.subtotal, 500);
  assert.equal(plan.totalsAfter.grand_total, 525);
});

test("remove takes option rows with it and the totals drop", () => {
  const plan = planQuotationEdit(quotation, [line("a"), line("opt", { parent_item_id: "a", is_optional: true, include_in_total: true })], sections, [{ type: "remove", line_id: "a" }]);
  assert.deepEqual(plan.ops, [{ op: "remove_line", line_id: "a" }]);
  assert.equal(plan.totalsAfter.grand_total, 0);
});

test("move sends the line and its option rows to the end of the other section", () => {
  const plan = planQuotationEdit(quotation, [line("a"), line("opt", { parent_item_id: "a", is_optional: true }), line("c", { section_id: "s2", sort_order: 4 })], sections, [{ type: "move", line_id: "a", section_id: "s2" }]);
  assert.deepEqual(plan.ops.map((op) => [op.line_id, op.sort_order]), [["a", 5], ["opt", 6]]);
});

test("duplicate adds a copy with its own qty; rename and unknown ids", () => {
  const plan = planQuotationEdit(quotation, [line("a")], sections, [{ type: "duplicate", line_id: "a", section_id: "s2", qty: 2 }, { type: "rename_section", section_id: "s1", title: "CEO Office" }]);
  assert.equal(plan.ops[0].op, "add_line");
  assert.equal((plan.ops[0].fields as Record<string, unknown>).section_id, "s2");
  assert.equal((plan.ops[0].fields as Record<string, unknown>).net_total, 200);
  assert.deepEqual(plan.ops[1], { op: "rename_section", section_id: "s1", title: "CEO Office" });
  assert.throws(() => planQuotationEdit(quotation, [line("a")], sections, [{ type: "qty", line_id: "zzz", qty: 1 }]), /not an active line/);
});

test("the same changes give the same preview id; different ones do not", () => {
  const lines = [line("a")];
  const one = planQuotationEdit(quotation, lines, sections, [{ type: "qty", line_id: "a", qty: 2 }]).previewId;
  assert.equal(planQuotationEdit(quotation, lines, sections, [{ type: "qty", line_id: "a", qty: 2 }]).previewId, one);
  assert.notEqual(planQuotationEdit(quotation, lines, sections, [{ type: "qty", line_id: "a", qty: 3 }]).previewId, one);
});

test("a duplicate keeps origin, supplier, warranty and row layout, but not the manual serial", () => {
  const original = line("a", { origin_snapshot: "FAR EAST", supplier_name_snapshot: "Colan", supplier_notes_snapshot: "note", warranty_snapshot: "5 years", room_name_snapshot: "Lobby", row_height: 40, cell_layout: { a: 1 }, allow_material_continuation_page: true, manual_serial: "A1" } as Partial<EditLine>);
  const plan = planQuotationEdit(quotation, [original], sections, [{ type: "duplicate", line_id: "a" }]);
  const fields = plan.ops[0].fields as Record<string, unknown>;
  assert.equal(fields.origin_snapshot, "FAR EAST");
  assert.equal(fields.supplier_name_snapshot, "Colan");
  assert.equal(fields.supplier_notes_snapshot, "note");
  assert.equal(fields.warranty_snapshot, "5 years");
  assert.equal(fields.room_name_snapshot, "Lobby");
  assert.equal(fields.row_height, 40);
  assert.deepEqual(fields.cell_layout, { a: 1 });
  assert.equal(fields.allow_material_continuation_page, true);
  assert.equal("manual_serial" in fields, false);
});
