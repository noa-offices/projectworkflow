import assert from "node:assert/strict";
import test from "node:test";
import { mapDraftBaseModelPricing } from "./product-template-draft-base-model-adapter.js";
import { productTemplateFormSmartWorkspace } from "./product-template-form-smart-workspace.js";
import { applyTemplateChangePatches, templateChangeKey, templateChangesPayload, type TemplateChangePatch } from "./template-change-patches.js";

// Shaped like OXI Desk v2: a run of 4 desks priced from parts, saved with no supplier code of its own.
const parts = [{ code: "111 353", quantity: 1 }, { code: "111 641", quantity: 3 }];
const savedRun = { id: "run4", variant_name: "Run of 4 desks", supplier_price_list_code: "", price: 1204, currency: "EUR", price_components: parts };
const reopen = (rows: unknown[]) => productTemplateFormSmartWorkspace({ desking_size_pricing: "[]", category_pricing: "[]", modular_item_pricing: "[]", accessory_pricing: "[]", currency: "EUR", variant_pricing: JSON.stringify(rows) }).draft;

test("set_supplier_code gives a saved row with parts its starter code, shown as current / new, and Save keeps code, parts and price", () => {
  const draft = reopen([savedRun]);
  const result = applyTemplateChangePatches(draft as unknown as Record<string, unknown>, [{ op: "set_supplier_code", row_id: "run4", code: " 111 353 " }]);
  assert.deepEqual(result.refused, []);
  assert.deepEqual(result.lines.map((line) => [line.what, line.current, line.new]), [["Supplier code", null, "111 353"]]);
  const saved = mapDraftBaseModelPricing(draft).rows[0] as Record<string, unknown>;
  assert.equal(saved.supplier_price_list_code, "111 353");
  assert.deepEqual(saved.price_components, parts);
  assert.equal(saved.price, 1204);
});

test("set_supplier_code works on matrix rows and accessory items, replaces an existing code, and refuses what it can't change safely", () => {
  const body = {
    pricing: {
      baseModelRows: [{ id: "single", label: "Single", price: 391, supplierCodes: ["111 353"], referenceCodes: [] }],
      priceMatrices: [{ id: "m", rows: [{ id: "chair", prices: { a: 1, b: 2 }, supplierCodes: [], referenceCodes: ["REF 1"] }] }],
    },
    optionGroups: [{ id: "acc", label: "Cable tray", items: [{ id: "tray", label: "Tray", price: 50, supplierCodes: ["OLD", "SECOND"], referenceCodes: [] }, { id: "dup", price: 1, supplierCodes: [] }, { id: "dup", price: 2, supplierCodes: [] }] }],
  } as Record<string, unknown>;
  const result = applyTemplateChangePatches(body, [
    { op: "set_supplier_code", row_id: "chair", code: "222 100" },
    { op: "set_supplier_code", row_id: "tray", code: "333 900" },
    { op: "set_supplier_code", row_id: "single", code: "111 353" },
    { op: "set_supplier_code", row_id: "missing", code: "X" },
    { op: "set_supplier_code", row_id: "dup", code: "X" },
    { op: "set_supplier_code", row_id: "tray", code: "   " },
  ]);
  assert.deepEqual(result.lines.map((line) => [line.where.split(" / ")[0], line.current, line.new]), [["Matrix: m", "REF 1", "222 100"], ["Accessory: Cable tray", "OLD", "333 900"]]);
  assert.equal(result.refused.length, 4);
  const pricing = body.pricing as { priceMatrices: Array<{ rows: Array<Record<string, unknown>> }> };
  assert.deepEqual(pricing.priceMatrices[0].rows[0].supplierCodes, ["222 100"]);
  assert.deepEqual(pricing.priceMatrices[0].rows[0].prices, { a: 1, b: 2 }, "prices never change");
  assert.deepEqual((body.optionGroups as Array<{ items: Array<Record<string, unknown>> }>)[0].items[0].supplierCodes, ["333 900", "SECOND"]);
});

test("set_supplier_code is a known patch: a changes draft keeps it, and a later code for the same row replaces the earlier one", () => {
  const patch: TemplateChangePatch = { op: "set_supplier_code", row_id: "run4", code: "111 353" };
  assert.deepEqual(templateChangesPayload({ mode: "changes", patches: [patch, { op: "unknown" }] })?.patches, [patch]);
  assert.equal(templateChangeKey(patch), "code:run4");
  assert.notEqual(templateChangeKey(patch), templateChangeKey({ op: "set_price_components", row_id: "run4", parts }));
});
