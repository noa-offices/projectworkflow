import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { compareManufacturerUpdate } from "./manufacturer-update-diff.js";
import { applyManufacturerPricePatches, manufacturerPricePatchKey, manufacturerPricingFormStateFromSnapshot } from "./manufacturer-price-patches.js";
import { defaultManufacturerPriceSelection, selectedManufacturerPricePatches } from "./manufacturer-price-review.js";
import { buildPriceUpdateKit } from "./price-update-kit.js";
import { productTemplateFormSmartWorkspace } from "./product-template-form-smart-workspace.js";
import { parseSmartProductJsonImport } from "./smart-product-json-import.js";
import type { ProductTemplateDraft } from "./product-template-draft.js";

const priceRow = (id: string, price: number | null) => ({ id, variant_name: id, price, currency: "EUR" });
const base = (id: string, price: number) => ({
  id, pricing_type: "base_model_group", group_name: id, is_active: true, sort_order: 0, items: [priceRow("shared", price)],
});
const direct = (id: string, price: number) => ({
  id, pricing_type: "modular_group", modular_pricing_mode: "direct", group_name: id, items: [priceRow("shared", price)],
});
const categories = [{ id: "a", label: "Grade A" }, { id: "b", label: "Grade B" }, { id: "c", label: "Grade C" }];
const accessory = (prices: Record<string, number | null>, unavailable: string[] = []) => ({
  id: "cushions", group_name: "Cushions", price_categories: categories,
  items: [{ ...priceRow("cushion", 7), prices, unavailable_price_categories: unavailable, specification: "Keep spec" }],
});

function fixture(pricing: Record<string, unknown>) {
  const snapshot = Object.fromEntries(Object.entries(pricing).map(([key, value]) => [key, JSON.stringify(value)]));
  const current = productTemplateFormSmartWorkspace({ ...snapshot, template_name: "Colan", currency: "EUR" });
  return { current, state: manufacturerPricingFormStateFromSnapshot(snapshot), incoming: structuredClone(current.draft) };
}

function parsePricesOnly(input: string) {
  const result = parseSmartProductJsonImport(input, { pricesOnly: true });
  assert.equal(result.kind, "valid", JSON.stringify(result));
  assert.ok(result.kind === "valid" && result.validation.draft);
  return result.validation.draft;
}

test("accessory category changes write only the three exact cells", () => {
  const { current, incoming, state } = fixture({ accessory_pricing: [accessory({ a: 10, b: 20, c: 30 })] });
  incoming.optionGroups[0].items[0].prices = { a: 12, b: 22, c: 33 };
  const diff = compareManufacturerUpdate(current, incoming);
  const patches = selectedManufacturerPricePatches(diff, defaultManufacturerPriceSelection(diff));
  assert.deepEqual(patches.map(({ columnId }) => columnId), ["a", "b", "c"]);
  assert.equal(new Set(patches.map(manufacturerPricePatchKey)).size, 3);
  const expected = structuredClone(state);
  (expected.accessoryPricing[0].items as { prices: unknown }[])[0].prices = { a: 12, b: 22, c: 33 };
  assert.deepEqual(applyManufacturerPricePatches(state, patches), { ok: true, state: expected });
});

test("accessory category labels precede ids, unavailable and unmatched entries are listed, and an empty saved cell starts unticked", () => {
  const { current, incoming, state } = fixture({ accessory_pricing: [accessory({ a: null, b: 20, c: 30 }, ["c"])] });
  const [group] = incoming.optionGroups;
  group.priceCategories = [{ id: "new-a", label: "GRADE A" }, { id: "b", label: "Renamed B" }, ...categories.slice(2), { id: "x", label: "Extra" }];
  group.items[0].prices = { "new-a": 5, b: 22, c: 33, x: 50 };
  group.items[0].unavailablePriceCategoryIds = [];
  group.items.push({ ...group.items[0], id: "brand-new", displayName: "New cushion", prices: { b: 22 } });
  const diff = compareManufacturerUpdate(current, parsePricesOnly(JSON.stringify(incoming)));
  const fields = diff.sections.accessory.matchedItems[0].priceFields;
  assert.deepEqual(fields.map(({ columnId, currentValue, incomingValue }) => [columnId, currentValue, incomingValue]), [
    ["a", null, 5], ["b", 20, 22],
  ]);
  assert.deepEqual(fields[0].warnings?.map(({ label }) => label), ["Was empty"]);
  assert.deepEqual(selectedManufacturerPricePatches(diff, defaultManufacturerPriceSelection(diff)).map(({ columnId }) => columnId), ["b"]);
  assert.ok(diff.notApplied.some(({ label, reason }) => label.includes("Extra") && reason.includes("Incoming category")));
  assert.ok(diff.notApplied.some(({ label, reason }) => label.includes("Grade C") && reason.includes("category unavailable")));
  assert.ok(diff.notApplied.some(({ label, status }) => label.includes("New cushion") && status === "unmatched"));
  assert.equal(applyManufacturerPricePatches(state, [{ ...fields[1], columnId: "c", currentValue: 30 }]).ok, false);

  group.items[0].unavailablePriceCategoryIds = ["b"];
  const unavailableIncoming = compareManufacturerUpdate(current, parsePricesOnly(JSON.stringify(incoming)));
  assert.deepEqual(unavailableIncoming.sections.accessory.matchedItems[0].priceFields.map(({ columnId }) => columnId), ["a"]);
});

test("direct modular and grouped Base/Model rows stay in their own groups even when ids repeat", () => {
  const { current, incoming, state } = fixture({
    variant_pricing: [base("base-a", 100), base("base-b", 200), priceRow("flat", 300)],
    modular_item_pricing: [direct("mod-a", 100), direct("mod-b", 200)],
  });
  incoming.pricing.baseModelRows.find((row) => row.groupId === "base-b")!.price = 220;
  incoming.pricing.baseModelRows.find((row) => row.id === "flat")!.price = 315;
  incoming.pricing.modularGroups[0].directRows![0].price = 115;
  const diff = compareManufacturerUpdate(current, parsePricesOnly(JSON.stringify(incoming)));
  const patches = selectedManufacturerPricePatches(diff, defaultManufacturerPriceSelection(diff));
  assert.deepEqual(patches.map(({ groupId, rowId }) => [groupId, rowId]).sort(), [
    ["base-b", "shared"], ["legacy-base-model-main", "flat"], ["mod-a", "shared"],
  ].sort());
  const expected = structuredClone(state);
  (expected.variantPricing[1].items as { price: number }[])[0].price = 220;
  expected.variantPricing[2].price = 315;
  (expected.modularPricing[0].items as { price: number }[])[0].price = 115;
  assert.deepEqual(applyManufacturerPricePatches(state, patches), { ok: true, state: expected });
  incoming.pricing.modularGroups[0].id = "unknown-modular-group";
  incoming.pricing.baseModelRows.find((row) => row.groupId === "base-b")!.groupId = "unknown-base-group";
  const unknown = compareManufacturerUpdate(current, incoming);
  assert.ok(unknown.sections.modular.newCandidates.some((item) => item.incoming.groupId === "unknown-modular-group"));
  assert.ok(unknown.sections.base_model.newCandidates.some((item) => item.incoming.groupId === "unknown-base-group"));
});

test("warning badges govern bulk selection, while explicit flagged changes still use stale-price and currency checks", () => {
  const updates = { drop: 90, large: 126, limit: 125, zero: 0, empty: null, filled: 5 };
  const { current, incoming, state } = fixture({
    variant_pricing: Object.keys(updates).map((id) => priceRow(id, id === "filled" ? null : 100)),
  });
  incoming.pricing.baseModelRows.forEach((row) => { row.price = updates[row.id as keyof typeof updates]; });
  const diff = compareManufacturerUpdate(current, incoming);
  const fields = diff.sections.base_model.matchedItems.flatMap(({ priceFields }) => priceFields);
  const labels = Object.fromEntries(fields.map((field) => [field.rowId, field.warnings?.map(({ label }) => label) ?? []]));
  assert.deepEqual(labels, {
    drop: ["Price decrease"], large: ["Large change"], limit: [], zero: ["Price decrease", "Large change", "Zero/empty price"],
    empty: ["Zero/empty price"], filled: ["Was empty"],
  });
  const selected = (includeFlagged = false) => selectedManufacturerPricePatches(diff, defaultManufacturerPriceSelection(diff, includeFlagged));
  assert.deepEqual(selected().map(({ rowId }) => rowId), ["drop", "limit"]);
  assert.equal(selected(true).length, 6);
  const before = structuredClone(state);
  assert.equal(applyManufacturerPricePatches(state, selected(true)).ok, true);
  const stale = structuredClone(state);
  stale.variantPricing[1].price = 111;
  const staleBefore = structuredClone(stale);
  assert.match(JSON.stringify(applyManufacturerPricePatches(stale, selected(true))), /Current price changed/);
  assert.deepEqual(stale, staleBefore);
  incoming.pricing.baseModelRows[0].currency = "USD";
  const currencyDiff = compareManufacturerUpdate(current, incoming);
  const currencyPatch = currencyDiff.sections.base_model.matchedItems[0].priceFields[0];
  assert.equal(defaultManufacturerPriceSelection(currencyDiff, true).has(manufacturerPricePatchKey(currencyPatch)), false);
  assert.match(JSON.stringify(applyManufacturerPricePatches(state, [currencyPatch])), /Currency differs/);
  assert.deepEqual(state, before);
});

test("unmatched incoming and saved matrix columns are visible and the coverage counts reconcile", () => {
  const { current, incoming } = fixture({
    category_pricing: [{ id: "matrix", group_name: "Finishes", price_categories: ["A", "B", "C"], items: [{ ...priceRow("matrix-row", null), prices: { A: 100, B: 100, C: 100 } }] }],
    accessory_pricing: [accessory({ a: 10, b: 20, c: 30 }, ["c"])],
  });
  const matrix = incoming.pricing.priceMatrices[0];
  matrix.columns = [{ id: "A", label: "A" }, { id: "B", label: "B" }, { id: "C", label: "New label" }];
  matrix.rows[0].prices = { A: 110, B: 100, C: 130 };
  const diff = compareManufacturerUpdate(current, incoming);
  assert.ok(diff.notApplied.some(({ reason }) => reason.includes("Incoming column")));
  assert.ok(diff.notApplied.some(({ reason }) => reason.includes("Saved column")));
  const { changed, unchanged, unmatched, ignored, total } = diff.coverage;
  assert.deepEqual({ changed, unchanged, unmatched, ignored, total }, { changed: 1, unchanged: 3, unmatched: 2, ignored: 1, total: 7 });
});

test("an exact 25 percent change in a decimal price is not flagged", () => {
  const { current, incoming } = fixture({ variant_pricing: [priceRow("decimal", 0.84)] });
  incoming.pricing.baseModelRows[0].price = 1.05;
  const diff = compareManufacturerUpdate(current, incoming);
  assert.equal(diff.sections.base_model.matchedItems[0].priceFields[0].warnings, undefined);
});

test("the live editor's legacy Base/Model wrapper and empty finish projection round trip", () => {
  const { current, state } = fixture({
    variant_pricing: [base("legacy-base-model-main", 100), base("native", 200)],
    category_pricing: [{ id: "mod-a", group_name: "Modular group", price_columns: [], items: [] }],
    modular_item_pricing: [direct("mod-a", 100)],
  });
  const kit = buildPriceUpdateKit(current.draft, { templateName: "Colan" });
  const draft = parsePricesOnly(kit.json);
  assert.equal(draft.pricing.baseModelRows[0].groupId, undefined);
  assert.equal(draft.pricing.priceMatrices.length, 0);
  const baseline = compareManufacturerUpdate(current, draft);
  assert.equal(baseline.coverage.changed, 0);
  assert.equal(baseline.coverage.unmatched, 0);
  draft.pricing.baseModelRows[0].price = 110;
  const diff = compareManufacturerUpdate(current, draft);
  const expected = structuredClone(state);
  (expected.variantPricing[0].items as { price: number }[])[0].price = 110;
  assert.deepEqual(applyManufacturerPricePatches(state, selectedManufacturerPricePatches(diff, defaultManufacturerPriceSelection(diff))), {
    ok: true, state: expected,
  });
});

test("PR 1 kit round trips every price type with zero changes or ambiguity", () => {
  const { current } = fixture({
    variant_pricing: [base("base-a", 100), base("base-b", 200), priceRow("flat", 300)],
    desking_size_pricing: [{ ...priceRow("ws", 100), default_price: 100, additional_price: 5 }],
    category_pricing: [{ id: "matrix", group_name: "Finishes", price_categories: ["A", "B"], items: [{ ...priceRow("matrix-row", null), prices: { A: 100, B: null } }] }],
    modular_item_pricing: [direct("mod-a", 100), { id: "mod-matrix", pricing_type: "modular_group", price_categories: ["A"], items: [{ ...priceRow("shared", null), prices: { A: 25 } }] }],
    accessory_pricing: [accessory({ a: 10, b: 20, c: 30 }), { id: "plain", group_name: "Plain", items: [priceRow("plain-row", 5)] }],
  });
  const kit = buildPriceUpdateKit(current.draft, { templateName: "Colan" });
  const draft: ProductTemplateDraft = parsePricesOnly(kit.json);
  const diff = compareManufacturerUpdate(current, draft);
  assert.equal(diff.summary.changedPriceFields, 0);
  assert.equal(diff.summary.ambiguousMatches, 0);
  assert.equal(diff.summary.unchangedPriceFields, 13);
  assert.equal(diff.notApplied.length, 0);
});

test("the dialog offers both bulk choices, a flagged count, and a list of things it skipped", () => {
  const dialog = readFileSync(new URL("../../components/products/manufacturer-price-update-dialog.tsx", import.meta.url), "utf8");
  assert.match(dialog, /defaultManufacturerPriceSelection\(diff\)\)\}>Select all price changes/);
  assert.match(dialog, /defaultManufacturerPriceSelection\(diff, true\)\)\}>Select all including flagged/);
  assert.match(dialog, /flagged selected/);
  assert.match(dialog, /Not matched - not applied/);
});
