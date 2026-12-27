import assert from "node:assert/strict";
import test from "node:test";
import { planQuotationEdit, resolveClientBrandChange, type EditLine } from "./quotation-edit";

const quotation = { id: "q", quotation_no: "QN-1", status: "draft", layout_settings: { pricing_rule: "whole_aed_v1" }, workspace_version: "v1", vat_percent: 5, overall_discount_type: "none", overall_discount_value: 0, subtotal: 200, discount_total: 0, vat_amount: 10, grand_total: 210 };
const line = (id: string, extra: Partial<EditLine> = {}): EditLine => ({
  id, is_active: true, section_id: "s1", sort_order: 1, parent_item_id: null, item_type: "product", qty: 1, unit_price: 100, discount_type: "none", discount_value: 0,
  net_price: 100, net_total: 100, is_optional: false, include_in_total: true, is_rate_only: false, line_style: "normal", item_name_snapshot: `Sofa ${id}`,
  brand_name_snapshot: "COLAN", origin_snapshot: "FAR EAST", supplier_name_snapshot: "Colan Supplier", source_component_data: { recipe: { a: 1 } }, ...extra,
} as EditLine);
const sections = [{ id: "s1", section_title: "Reception" }];
const saved = [{ name: "NOA PROJECTS", default_country: "ITALY" }, { name: "LAS PROJECTS", default_country: null }];

test("a saved name fills its country and keeps the rest of source_component_data", () => {
  const set = resolveClientBrandChange({ type: "client_brand", line_ids: ["a"], brand_mode: "saved", brand_name: "noa projects" }, saved);
  assert.deepEqual(set.patch, { brand: { mode: "custom", value: "NOA PROJECTS" }, origin: { mode: "custom", value: "ITALY" } });
  const plan = planQuotationEdit(quotation, [line("a"), line("b")], sections, [set]);
  assert.equal(plan.ops.length, 1);
  const fields = plan.ops[0].fields as { source_component_data: Record<string, unknown> };
  assert.deepEqual(fields.source_component_data.recipe, { a: 1 });
  assert.deepEqual(fields.source_component_data.client_facing, { brand: { mode: "custom", value: "NOA PROJECTS" }, origin: { mode: "custom", value: "ITALY" } });
  assert.deepEqual(plan.results[0].before, { line_id: "a", name: "Sofa a", real: "COLAN - FAR EAST", client_sees: "COLAN - FAR EAST", changed_for_client: false });
  assert.equal((plan.results[0].after as { client_sees: string }).client_sees, "NOA PROJECTS - ITALY");
  assert.deepEqual(plan.totalsAfter, { subtotal: 200, discount_total: 0, vat_amount: 10, grand_total: 210 });
  // Line b keeps the real supplier: the Delivery Note warning shows.
  assert.ok(plan.warnings.some((warning) => /Colan Supplier/.test(warning)));
});

test("brand names not on the saved list are refused", () => {
  assert.throws(() => resolveClientBrandChange({ type: "client_brand", line_ids: ["a"], brand_mode: "saved", brand_name: "FAR WEST" }, saved), /not on the saved client brand list/);
  assert.throws(() => resolveClientBrandChange({ type: "client_brand", line_ids: ["a"], brand_mode: "saved", brand_name: "LAS PROJECTS", country_mode: "saved" }, saved), /no default country/);
});

test("country only: real brand stays, typed country shows", () => {
  const set = resolveClientBrandChange({ type: "client_brand", line_ids: ["a"], brand_mode: "real", country_mode: "custom", country: "ITALY" }, saved);
  const plan = planQuotationEdit(quotation, [line("a")], sections, [set]);
  assert.equal((plan.results[0].after as { client_sees: string }).client_sees, "COLAN - ITALY");
  assert.equal(plan.warnings.length, 0);
});

test("back to real removes client_facing; no change is refused", () => {
  const set = resolveClientBrandChange({ type: "client_brand", line_ids: ["a"], brand_mode: "real", country_mode: "real" }, saved);
  const overridden = line("a", { source_component_data: { recipe: 1, client_facing: { brand: { mode: "hidden" } } } });
  const plan = planQuotationEdit(quotation, [overridden], sections, [set]);
  assert.deepEqual((plan.ops[0].fields as { source_component_data: unknown }).source_component_data, { recipe: 1 });
  assert.throws(() => planQuotationEdit(quotation, [line("a")], sections, [set]), /Nothing would change/);
});

test("note rows are refused and a sent quotation warns", () => {
  const set = resolveClientBrandChange({ type: "client_brand", line_ids: ["a", "n"], brand_mode: "hidden" }, saved);
  assert.throws(() => planQuotationEdit(quotation, [line("a"), line("n", { item_type: "note" })], sections, [set]), /no brand \/ origin cell/);
  const sent = planQuotationEdit({ ...quotation, status: "sent" }, [line("a")], sections, [{ ...set, line_ids: ["a"] }]);
  assert.match(sent.warnings[0], /already sent/);
});

test("the unresolved change can't be planned directly", () => {
  assert.throws(() => planQuotationEdit(quotation, [line("a")], sections, [{ type: "client_brand", line_ids: ["a"], brand_mode: "hidden" }]), /looked up before planning/);
});
