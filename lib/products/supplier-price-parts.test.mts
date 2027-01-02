import assert from "node:assert/strict";
import test from "node:test";
import { brandPriceTargets } from "./supplier-price-targets.js";
import { matchSupplierPrices } from "./supplier-price-matching.js";
import { buildPriceLines, summarizePriceLines } from "./supplier-price-lines.js";
import { evaluateTemplateCheck } from "./supplier-template-check.js";
import { supplierBindingRows } from "./supplier-binding-rows.js";
import { readPriceComponents } from "./price-components.js";
import { normalizeProductTemplateDraft } from "./product-template-draft.js";
import { mapDraftBaseModelPricing } from "./product-template-draft-base-model-adapter.js";
import { productTemplateFormSmartWorkspace } from "./product-template-form-smart-workspace.js";
import { applyTemplateChangePatches } from "./template-change-patches.js";
import { manualLineFromTarget } from "./manual-price-lines.js";
import type { DurableBinding, ProductPriceInput, SourceIdentity } from "./supplier-price-contracts.js";

// Shaped like OXI Desk v2 (LAS MOBILI): a single desk and runs of 2 and 3 desks that share the starter code 111 606.
const parts = (addOns: number) => [{ code: "111 606", quantity: 1 }, { code: "111 656", quantity: addOns }];
const row = (id: string, price: number, components?: Array<{ code: string; quantity: number }>) => ({ id, variant_name: id, supplier_price_list_code: "111 606", price, currency: "EUR", ...(components ? { price_components: components } : {}) });
const template = (rows: unknown[]): ProductPriceInput => ({ id: "oxi", brand_id: "las", template_name: "OXI Desk v2", pricing_version: 1, currency: "EUR", variant_pricing: [{ id: "qdesk", group_name: "Q", items: rows }] });
const supplier = (code: string, price: number): SourceIdentity => ({ key: `s-${code}`, code, price_field: "unit_price", dimension: "", finishes: [], price, currency: "EUR", row_keys: [`row-${code}`], issues: [] });
const list = (addOnPrice = 271) => [supplier("111606", 391), supplier("111656", addOnPrice)];
const withParts = () => template([row("single", 391), row("qd70-606-n2", 662, parts(1)), row("qd70-606-n3", 933, parts(2))]);
const lines = (input: ProductPriceInput, sources: SourceIdentity[], bindings: DurableBinding[] = []) => {
  const targets = brandPriceTargets([input]);
  return buildPriceLines(matchSupplierPrices(sources, targets, [], bindings, undefined, input.id), input.id, bindings).lines;
};
const byRow = (all: ReturnType<typeof lines>, id: string) => all.find((line) => line.key.includes(`"${id}"`))!;

test("today, without parts, run rows sharing the starter code are unclear and block Mark prices as checked", () => {
  const all = lines(template([row("single", 391), row("qd70-606-n2", 662), row("qd70-606-n3", 933)]), list());
  assert.deepEqual(all.map((line) => line.state), ["ambiguous", "ambiguous", "ambiguous"]);
  assert.equal(all.some((line) => line.apply || line.shared), false); // nothing can write the starter price
});

test("rows with parts are Same when the sum of part price x quantity equals the row price; the single desk matches its one code", () => {
  const all = lines(withParts(), list());
  assert.equal(byRow(all, "single").state, "same"); assert.equal(byRow(all, "single").supplierPrice, 391);
  assert.equal(byRow(all, "qd70-606-n2").state, "same"); assert.equal(byRow(all, "qd70-606-n2").supplierPrice, 662);
  assert.equal(byRow(all, "qd70-606-n3").state, "same"); assert.equal(byRow(all, "qd70-606-n3").supplierPrice, 933);
  assert.deepEqual(byRow(all, "qd70-606-n3").parts?.map((part) => [part.code, part.quantity, part.price]), [["111 606", 1, 391], ["111 656", 2, 271]]);
  const summary = summarizePriceLines(all);
  assert.deepEqual([summary.same, summary.changed, summary.other], [3, 0, 0]);
  assert.equal(evaluateTemplateCheck({ lines: all, truncated: false, families: [], chosen: [], missing: [] }).ok, true);
});

test("a changed add-on price shows each affected row as Changed with the correct new total; the single desk stays Same", () => {
  const all = lines(withParts(), list(280));
  assert.equal(byRow(all, "single").state, "same");
  const run2 = byRow(all, "qd70-606-n2"), run3 = byRow(all, "qd70-606-n3");
  assert.deepEqual([run2.state, run2.supplierPrice, run2.difference], ["changed", 671, 9]);
  assert.deepEqual([run3.state, run3.supplierPrice, run3.difference], ["changed", 951, 18]);
  assert.equal(evaluateTemplateCheck({ lines: all, truncated: false, families: [], chosen: [], missing: [] }).ok, false);
  // The review match carries the sum as its source price and names every real part, so Apply can re-read each one.
  const match = matchSupplierPrices(list(280), brandPriceTargets([withParts()])).find((item) => item.key.includes("qd70-606-n3"))!;
  assert.equal(match.source!.price, 951);
  assert.deepEqual(match.source!.components!.map((part) => [part.key, part.quantity, part.price]), [["s-111606", 1, 391], ["s-111656", 2, 280]]);
});

test("a part missing from the price list needs attention and no partial sum is shown", () => {
  const all = lines(withParts(), [supplier("111606", 391)]);
  const run = byRow(all, "qd70-606-n2");
  assert.equal(run.state, "not_in_supplier_list"); assert.equal(run.supplierPrice, null); assert.equal(run.apply, undefined);
  assert.match(run.matchHint ?? "", /111 656/);
  assert.equal(byRow(all, "single").state, "same");
});

test("two prices for one part (or invalid parts) make the row unclear, never a single-code match", () => {
  const twice = lines(withParts(), [...list(), { ...supplier("111656", 300), key: "s-111656-b" }]);
  assert.equal(byRow(twice, "qd70-606-n2").state, "ambiguous");
  const invalid = lines(template([row("single", 391), row("run", 662, [{ code: "111 606", quantity: 0 }])]), list());
  assert.equal(byRow(invalid, "run").state, "ambiguous"); assert.equal(byRow(invalid, "single").state, "same");
});

test("a row with parts cannot be linked to one supplier code, and an older saved link to it is never resolved", () => {
  const targets = brandPriceTargets([withParts()]);
  const run = targets.find((target) => target.row_id === "qd70-606-n2")!;
  assert.throws(() => supplierBindingRows(targets, "las", [{ code: "111 606", price_field: "unit_price", source_dimension: "", kind: "alias", target_keys: [run.key], expected_targets: [{ key: run.key, pricing_version: run.pricing_version, price: run.price, currency: run.currency }] }]), /priced from several supplier codes/);
  const binding: DurableBinding = { id: "old", code: "111606", price_field: "unit_price", source_dimension: "", target_keys: [run.key], kind: "disambiguation", confirmed: true };
  const match = matchSupplierPrices(list(), targets, [], [binding]).find((item) => item.source?.key === "s-111606")!;
  assert.equal(match.classification, "ambiguous");
});

test("parts are read strictly", () => {
  assert.deepEqual(readPriceComponents(undefined), { kind: "none" });
  assert.deepEqual(readPriceComponents([]), { kind: "none" });
  assert.deepEqual(readPriceComponents(parts(2)), { kind: "parts", parts: parts(2) });
  for (const bad of ["x", [{ code: "", quantity: 1 }], [{ code: "A", quantity: 1.5 }], [{ code: "A", quantity: 0 }], [{ code: "111 606", quantity: 1 }, { code: "111606", quantity: 1 }]]) assert.equal(readPriceComponents(bad).kind, "invalid");
});

test("Smart Setup JSON takes priceComponents, saves them as price_components and reopens them unchanged", () => {
  const draft = { version: 1, template: { templateName: "OXI", supplierCodes: [], referenceCodes: [] }, pricing: { baseModelRows: [{ id: "run2", label: "Run 2", price: 662, currency: "EUR", supplierCodes: ["111 606", "111 656"], referenceCodes: [], priceComponents: parts(1) }] } };
  const result = normalizeProductTemplateDraft(draft);
  assert.deepEqual(result.draft?.pricing.baseModelRows[0].priceComponents, parts(1));
  const saved = mapDraftBaseModelPricing(result.draft!).rows[0] as Record<string, unknown>;
  assert.deepEqual(saved.price_components, parts(1));
  const reopened = productTemplateFormSmartWorkspace({ desking_size_pricing: "[]", category_pricing: "[]", modular_item_pricing: "[]", accessory_pricing: "[]", currency: "EUR", variant_pricing: JSON.stringify([saved]) });
  assert.deepEqual(reopened.draft.pricing.baseModelRows[0].priceComponents, parts(1));
  const bad = normalizeProductTemplateDraft({ ...draft, pricing: { baseModelRows: [{ ...draft.pricing.baseModelRows[0], priceComponents: [{ code: "111 606", quantity: -1 }] }] } });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.some((issue) => issue.path.endsWith("priceComponents")));
});

test("the connector's template update draft sets parts on an existing row or a Price Matrix row without a re-import", () => {
  const body = { pricing: { baseModelRows: [{ id: "run3", label: "Run 3", price: 933 }], priceMatrices: [{ id: "m", rows: [{ id: "finish", prices: { a: 1, b: 2 } }] }] } } as Record<string, unknown>;
  const result = applyTemplateChangePatches(body, [
    { op: "set_price_components", row_id: "run3", parts: parts(2) },
    { op: "set_price_components", row_id: "finish", parts: parts(1) },
    { op: "set_price_components", row_id: "run3x", parts: parts(1) },
  ]);
  assert.deepEqual(result.lines.map((line) => [line.what, line.current, line.new]), [["Price parts", null, "111 606 x 1 + 111 656 x 2"], ["Price parts", null, "111 606 x 1 + 111 656 x 1"]]);
  assert.equal(result.refused.length, 1);
  assert.deepEqual(((body.pricing as { baseModelRows: Array<Record<string, unknown>> }).baseModelRows[0]).priceComponents, parts(2));
  const cleared = applyTemplateChangePatches(body, [{ op: "set_price_components", row_id: "run3", parts: [] }]);
  assert.equal(cleared.lines[0].new, null); assert.equal("priceComponents" in (body.pricing as { baseModelRows: Array<Record<string, unknown>> }).baseModelRows[0], false);
});

test("manual price check lines name the parts so a manual brand check compares the sum", () => {
  const run = brandPriceTargets([withParts()]).find((target) => target.row_id === "qd70-606-n3")!;
  assert.equal(manualLineFromTarget(run).parts, "111 606 x 1 + 111 656 x 2");
});
