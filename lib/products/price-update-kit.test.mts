import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { compareManufacturerUpdate } from "./manufacturer-update-diff.js";
import { buildPriceUpdateKit } from "./price-update-kit.js";
import { normalizeProductTemplateDraft, type ProductTemplateDraft } from "./product-template-draft.js";
import { productTemplateFormSmartWorkspace } from "./product-template-form-smart-workspace.js";

const storedPricing = {
  desking_size_pricing: [{ id: "ws", variant_name: "Desk", default_price: 100, additional_price: null, currency: "EUR" }],
  variant_pricing: [{ id: "model", variant_name: "Model", price: 200, dimension: "80 x 90 cm", specification: "Model spec", supplier_price_list_code: "SKU-200", currency: "EUR" }],
  category_pricing: [
    {
      id: "matrix-b", group_name: "Second finish family",
      price_columns: [{ id: "B", label: "Fabric B" }, { id: "A", label: "Fabric A" }],
      items: [
        { id: "row-z", variant_name: "Large", currency: "EUR", prices: { B: 0, A: null }, unavailable_categories: ["A"] },
        { id: "row-a", variant_name: "Small", currency: "EUR", prices: { B: 90, A: 95 } },
      ],
    },
    { id: "matrix-a", group_name: "Other finish family", price_categories: ["Paint"], items: [{ id: "paint", currency: "EUR", prices: { Paint: 7 } }] },
  ],
  modular_item_pricing: [
    { id: "mod-matrix", pricing_type: "modular_group", group_name: "Modular grades", price_categories: ["B", "A"], items: [{ id: "module", currency: "EUR", prices: { B: 90, A: null } }] },
    { id: "mod-direct", pricing_type: "modular_group", group_name: "Direct module", modular_pricing_mode: "direct", items: [{ id: "direct", item_name: "Starter", currency: "EUR", price: 19, modular_role: "starter" }] },
  ],
  accessory_pricing: [
    { id: "options-tiered", group_name: "Cushions", price_categories: [{ id: "B", label: "Fabric B" }, { id: "A", label: "Fabric A" }], items: [{ id: "cushion", item_name: "Cushion", currency: "EUR", prices: { B: 10, A: null }, unavailable_price_categories: ["A"] }] },
    { id: "options-plain", group_name: "Glides", items: [{ id: "glide", item_name: "Glide", currency: "EUR", price: 6 }] },
  ],
};

function formSnapshot(pricing = storedPricing) {
  return {
    ...Object.fromEntries(Object.entries(pricing).map(([key, value]) => [key, JSON.stringify(value)])),
    template_name: "Current Colan family",
    template_code: "COLAN-FAMILY",
    item_code: "COL-1",
    supplier_name: "Colan",
    description: "Original description",
    default_specification: "Original specification",
    currency: "EUR",
  };
}

test("compact output validates and keeps price identities and values in order", () => {
  const { draft } = productTemplateFormSmartWorkspace(formSnapshot());
  draft.sources.push({ id: "source", documentName: "Private original.pdf", pageNumber: 1, region: null, rawText: null });
  Object.assign(draft.template, { image: "private-image.png" });
  const before = structuredClone(draft);
  const kit = buildPriceUpdateKit(draft, { templateName: "Other name" });
  const compact = JSON.parse(kit.json) as ProductTemplateDraft;
  const validation = normalizeProductTemplateDraft(compact);
  assert.equal(validation.valid, true, JSON.stringify(validation.errors));
  assert.deepEqual(compact.template, { templateName: "Current Colan family", templateCode: "COLAN-FAMILY", itemCode: "COL-1", supplierName: "Colan" });
  assert.deepEqual(compact.pricing.priceMatrices.map(({ id }) => id), ["matrix-b", "matrix-a"]);
  const [matrix] = compact.pricing.priceMatrices;
  assert.deepEqual(matrix.columns, [{ id: "B", label: "Fabric B" }, { id: "A", label: "Fabric A" }]);
  assert.deepEqual(matrix.rows.map(({ id }) => id), ["row-z", "row-a"]);
  assert.deepEqual(matrix.rows[0].prices, { B: 0, A: null });
  assert.deepEqual(matrix.rows[0].unavailableCategoryIds, ["A"]);
  assert.deepEqual(compact.pricing.baseModelRows[0].dimensions, { rawText: "80 x 90 cm" });
  assert.deepEqual(compact.pricing.baseModelRows[0].supplierCodes, ["SKU-200"]);
  assert.equal(compact.pricing.workstationRows[0].additionalPrice, null);
  assert.deepEqual(compact.pricing.modularGroups.map(({ id }) => id), ["mod-matrix", "mod-direct"]);
  assert.equal(compact.pricing.modularGroups[0].matrix?.id, "mod-matrix-matrix");
  assert.equal(compact.pricing.modularGroups[1].directRows?.[0].id, "direct");
  assert.equal(compact.pricing.modularGroups[1].directRows?.[0].price, 19);
  assert.deepEqual(compact.optionGroups.map(({ id }) => id), ["options-tiered", "options-plain"]);
  assert.deepEqual(compact.optionGroups[0].priceCategories, matrix.columns);
  assert.deepEqual(compact.optionGroups[0].items[0].prices, { B: 10, A: null });
  assert.deepEqual(compact.optionGroups[0].items[0].unavailablePriceCategoryIds, ["A"]);
  assert.doesNotMatch(kit.json, /"(?:image|specification|description|sources|materialSuggestions|linkedFamilySuggestions|extractionWarnings|confidence)"/i);
  assert.deepEqual(kit.stats, { matrices: 3, rows: 9, priceCells: 15, accessoryItems: 2, characters: kit.json.length });
  assert.deepEqual(draft, before);
});

test("copied prices round trip through the existing comparison without price changes or ambiguity", () => {
  const current = productTemplateFormSmartWorkspace(formSnapshot());
  const kit = buildPriceUpdateKit(current.draft, { templateName: "Colan" });
  const { draft } = normalizeProductTemplateDraft(JSON.parse(kit.json));
  assert.ok(draft);
  const result = compareManufacturerUpdate(current, draft);
  assert.equal(result.summary.changedPriceFields, 0);
  assert.equal(result.summary.ambiguousMatches, 0);
  assert.equal(result.summary.unchangedPriceFields, 12);
  draft.pricing.priceMatrices[0].rows[0].prices.B = 25;
  assert.equal(compareManufacturerUpdate(current, draft).summary.changedPriceFields, 1);
});

test("prompt asks for the diff first and keeps ids, categories, and source-backed prices", () => {
  const { draft } = productTemplateFormSmartWorkspace(formSnapshot());
  const kit = buildPriceUpdateKit(draft, { templateName: "Colan" });
  assert.match(kit.text, /Step 1:.*DIFF TABLE.*first/);
  assert.match(kit.text, /wait for my approval/i);
  assert.match(kit.text, /Never change or reuse any id/i);
  assert.match(kit.text, /Never invent a price/i);
  assert.match(kit.text, /same category ids and labels as the matrix columns/i);
  assert.match(kit.text, /Missing \/ unclear/);
  assert.equal(kit.text.split("CURRENT_TEMPLATE_JSON:\n").at(-1), kit.json);
  assert.match(kit.warnings.join(" "), /Unsaved edits/);
});

test("the kit warns when compact JSON exceeds one million characters", () => {
  const { draft } = productTemplateFormSmartWorkspace(formSnapshot());
  draft.pricing.baseModelRows[0].label = "x".repeat(1_000_000);
  const kit = buildPriceUpdateKit(draft, { templateName: "Colan" });
  assert.ok(kit.stats.characters > 1_000_000);
  assert.match(kit.warnings.join(" "), /1,000,000 characters/);
});

test("legacy IDs are repeatable and the kit warns about rows and groups without a saved id", () => {
  const legacy = structuredClone(storedPricing);
  const dropId = (record: { id?: string }) => { delete record.id; };
  dropId(legacy.desking_size_pricing[0]);
  dropId(legacy.variant_pricing[0]);
  dropId(legacy.category_pricing[0]);
  dropId(legacy.category_pricing[0].items[0]);
  dropId(legacy.modular_item_pricing[0].items[0]);
  dropId(legacy.modular_item_pricing[1].items[0]);
  dropId(legacy.accessory_pricing[0].items[0]);
  const snapshot = formSnapshot(legacy);
  const build = () => {
    const workspace = productTemplateFormSmartWorkspace(snapshot);
    return buildPriceUpdateKit(workspace.draft, { templateName: "Colan", idGaps: workspace.idGaps });
  };
  const kit = build();
  assert.equal(kit.json, build().json);
  assert.equal(normalizeProductTemplateDraft(JSON.parse(kit.json)).valid, true);
  assert.match(kit.warnings.join(" "), /6 rows have no saved id/);
  assert.match(kit.warnings.join(" "), /1 group has no saved id/);
  const formWithEditorIds = productTemplateFormSmartWorkspace(formSnapshot(), legacy);
  assert.deepEqual(formWithEditorIds.idGaps, { rows: 6, groups: 1, derivedModularMatrices: 1 });
});

test("the Prices Only dialog connects the Copy button to the kit and offers a readonly fallback", () => {
  const dialog = readFileSync(new URL("../../components/products/manufacturer-price-update-dialog.tsx", import.meta.url), "utf8");
  assert.match(dialog, /onClick=\{copyPriceUpdateKit\}[^>]*>Copy for AI price update/);
  assert.match(dialog, /copyPriceUpdateKit[\s\S]*?buildPriceUpdateKit\(current\.draft/);
  assert.match(dialog, /navigator\.clipboard\.writeText\(kit\.text\)/);
  assert.match(dialog, /readOnly/);
  assert.match(dialog, /\.select\(\)/);
  assert.match(dialog, /does not update.*category-priced accessory prices, direct modular rows, or grouped Base\/Model prices/i);
});
