import assert from "node:assert/strict";
import test from "node:test";
import { parseAccessoryPricingJson } from "./accessory-pricing-parser.js";
import { normalizeBaseModelEditorRow } from "./base-model-editor-row.js";
import { parseBaseModelPricingJson } from "./base-model-pricing-parser.js";
import { categoryPricingValue } from "./category-pricing-value.js";
import { draftModularRows, normalizeProductTemplateDraft, type ProductTemplateDraft } from "./product-template-draft.js";
import { productTemplateFormSmartWorkspace } from "./product-template-form-smart-workspace.js";
import { applySmartAdditionalJson } from "./smart-product-additional-json.js";
import { createSmartSetupReviewRouting } from "./smart-product-review-routing.js";
import { createReviewedProductTemplateDraft, reviewedProductTemplateDraftForApply, reviewImportantRequirements, updateReviewedMatrixRow } from "./smart-product-review.js";
import { mapSmartDraftForApply } from "./smart-setup-apply-preview.js";
import { parseWorkstationPricingJson } from "./workstation-pricing-parser.js";

const enteredLines = " Line A \n\n Line B \n Line A ";
const expectedLines = ["Line A", "Line B"];
const priceRow = (id: string) => ({
  id, label: id, specification: "Keep this specification", currency: "EUR", price: 150,
  importantRequirements: enteredLines.split("\n"),
});
const matrix = (id: string, rowId: string) => ({
  id, label: id, columns: [{ id: "a", label: "Grade A" }, { id: "b", label: "Grade B" }],
  rows: [{ ...priceRow(rowId), prices: { a: 150, b: 175 } }],
});

function normalizedDraft(pricing: Record<string, unknown> = {}, optionGroups: unknown[] = []) {
  const result = normalizeProductTemplateDraft({ version: 1, template: {}, defaultCurrency: "EUR", pricing, optionGroups });
  assert.ok(result.draft, JSON.stringify(result.errors));
  return result.draft;
}

function draftRow(draft: ProductTemplateDraft, id: string) {
  const row = [
    ...draft.pricing.workstationRows, ...draft.pricing.baseModelRows,
    ...draft.pricing.priceMatrices.flatMap((matrix) => matrix.rows),
    ...draft.pricing.modularGroups.flatMap(draftModularRows),
    ...draft.optionGroups.flatMap((group) => group.items),
  ].find((item) => item.id === id);
  assert.ok(row, `draft row ${id} exists`);
  return row;
}

function storedRow(rows: unknown[], id: string): Record<string, unknown> {
  const candidates = rows.flatMap((row): unknown[] =>
    row && typeof row === "object" && "items" in row && Array.isArray(row.items) ? row.items : [row]);
  const found = candidates.find((row): row is Record<string, unknown> =>
    Boolean(row && typeof row === "object" && "id" in row && row.id === id));
  assert.ok(found, `saved row ${id} exists`);
  return found;
}

function reviewedFixture() {
  const existing = normalizedDraft({
    workstationRows: [{ ...priceRow("workstation"), additionalPrice: 25 }],
    baseModelRows: [priceRow("base-model")],
    modularGroups: [
      { id: "modular-matrix", label: "Modular matrix", matrix: matrix("matrix-module", "module-matrix-row") },
      { id: "modular-direct", label: "Direct modular", pricingMode: "direct", directRows: [priceRow("module-direct-row")] },
    ],
  }, [{ id: "accessories", label: "Accessories", selection: { mode: "optional" }, items: [priceRow("accessory")] }]);
  const incoming = createReviewedProductTemplateDraft(normalizedDraft({ priceMatrices: [matrix("new-finish-group", "new-finish-row")] }));
  assert.deepEqual(draftRow(incoming, "new-finish-row").importantRequirements, expectedLines, "normalizing incoming JSON keeps the lines");

  const merged = applySmartAdditionalJson(existing, createSmartSetupReviewRouting(existing), incoming, {
    "matrix:new-finish-group": { action: "add", destination: "category_matrix", targetKey: null, duplicateChoices: {} },
  });
  const index = merged.draft.pricing.priceMatrices.findIndex(({ id }) => id === "new-finish-group");
  assert.notEqual(index, -1, "Add More JSON creates the new category group");
  const edited = updateReviewedMatrixRow(merged.draft, index, 0, { importantRequirements: reviewImportantRequirements(enteredLines) });
  assert.deepEqual(draftRow(edited, "new-finish-row").importantRequirements, expectedLines, "the review edit keeps the lines");
  return { edited, plan: merged.plan };
}

function savePipeline() {
  const { edited, plan } = reviewedFixture();
  const mapped = mapSmartDraftForApply(reviewedProductTemplateDraftForApply(edited), plan);
  const form = new FormData();
  form.set("currency", "EUR");
  form.set("category_pricing", JSON.stringify(mapped.categoryResult.groups));
  form.set("modular_item_pricing", JSON.stringify(mapped.modularResult.groups));
  form.set("variant_pricing", JSON.stringify(mapped.baseModel.rows.map(normalizeBaseModelEditorRow)));
  form.set("desking_size_pricing", JSON.stringify(mapped.workstation.pricing ?? mapped.workstation.rows));
  form.set("accessory_pricing", JSON.stringify(mapped.accessoryResult.groups));
  const submitted = (field: string) => String(form.get(field));
  const category = categoryPricingValue(submitted("category_pricing"), submitted("modular_item_pricing"), "");
  const base = parseBaseModelPricingJson(submitted("variant_pricing"));
  const workstation = parseWorkstationPricingJson(submitted("desking_size_pricing"));
  const accessories = parseAccessoryPricingJson(submitted("accessory_pricing"), base, category, workstation);
  const reopened = productTemplateFormSmartWorkspace({
    currency: "EUR",
    category_pricing: JSON.stringify(category),
    variant_pricing: JSON.stringify(base),
    desking_size_pricing: JSON.stringify(workstation),
    accessory_pricing: JSON.stringify(accessories),
  }).draft;
  return { edited, submitted, category, base, workstation, accessories, reopened };
}

for (const { kind, id, hidden, saved } of [
  { kind: "new category matrix via Add More JSON", id: "new-finish-row", hidden: "category_pricing", saved: "category" },
  { kind: "modular matrix", id: "module-matrix-row", hidden: "modular_item_pricing", saved: "category" },
  { kind: "direct modular", id: "module-direct-row", hidden: "modular_item_pricing", saved: "category" },
  { kind: "workstation", id: "workstation", hidden: "desking_size_pricing", saved: "workstation" },
  { kind: "Base/Model", id: "base-model", hidden: "variant_pricing", saved: "base" },
  { kind: "accessory", id: "accessory", hidden: "accessory_pricing", saved: "accessories" },
] as const) {
  test(`${kind} keeps Important Requirements through Apply, Save, and reopen`, () => {
    const pipeline = savePipeline();
    assert.deepEqual(draftRow(pipeline.edited, id).importantRequirements, expectedLines, "reviewed draft");
    const beforeSave = storedRow(JSON.parse(pipeline.submitted(hidden)), id);
    assert.deepEqual(beforeSave.importantRequirements, expectedLines, "mapped form submission");
    const savedRow = storedRow(pipeline[saved], id);
    assert.deepEqual(savedRow.importantRequirements, expectedLines, "server save parser");
    const reopened = draftRow(pipeline.reopened, id);
    assert.deepEqual(reopened.importantRequirements, expectedLines, "reopened draft");
    assert.equal(reopened.specification, "Keep this specification");
    assert.deepEqual("prices" in reopened ? reopened.prices : reopened.price, "prices" in draftRow(pipeline.edited, id) ? { a: 150, b: 175 } : 150);
  });
}

test("submitted matrix requirements are trimmed and deduplicated without changing price cells", () => {
  const row = { id: "row", variant_name: "Model", prices: { a: 0, b: null }, importantRequirements: [" Line A ", "", "Line B", "Line A", 42] };
  const groups = categoryPricingValue(JSON.stringify([{ id: "group", price_categories: ["a", "b"], items: [row] }]), "", "");
  const saved = storedRow(groups, "row");
  assert.deepEqual(saved.importantRequirements, expectedLines);
  assert.deepEqual(saved.prices, { a: 0, b: null });
});
