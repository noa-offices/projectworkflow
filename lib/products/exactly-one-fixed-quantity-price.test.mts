import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { evaluateLinkedAccessories } from "./linked-accessory-rules.js";

// Point 6 of the connector price check task (the same change as point 10 of the template adding task, PR #337):
// a required "Exactly One" group may fix the quantity above 1, e.g. 2 top access per meeting table.
const items = [
  { id: "ta-black", item_name: "Top Access Black", price: 87 },
  { id: "ta-white", item_name: "Top Access White", price: 87 },
];
const group = (fixed: number) => ({
  id: "top", group_name: "Top Access", group_is_required: false, is_active: true, sort_order: 0, items,
  conditional_configuration: { role: "companion", selection: "exactly_one", applicability: [{ base_model_group_id: "tables", base_model_row_id: "meeting-3600", required: true, visible: true, fixed_quantity: fixed }] },
});
const row = { kind: "base_model" as const, groupId: "tables", rowId: "meeting-3600" };

test("6: 2 units of the one chosen item are valid and priced as 2 units", () => {
  const result = evaluateLinkedAccessories({ groups: [group(2)] as never, row, quantities: { "ta-black": 2 } });
  const evaluation = result.configuration.groups.find((item) => item.groupId === "top")!;
  assert.equal(evaluation.valid, true);
  assert.equal(evaluation.requiredQuantity, 2, "the quote screen fills in 2 when the item is ticked");
  const line = result.priceLines.find((item) => item.groupId === "top" && item.qty > 0)!;
  assert.equal(line.qty, 2);
  assert.equal(line.unitPrice, 87);
});

test("6: one unit, or two different items, stay invalid; fixed quantity 1 keeps today's rule", () => {
  const one = evaluateLinkedAccessories({ groups: [group(2)] as never, row, quantities: { "ta-black": 1 } }).configuration.groups[0];
  assert.equal(one.validationCode, "invalid_exact_quantity");
  const both = evaluateLinkedAccessories({ groups: [group(2)] as never, row, quantities: { "ta-black": 1, "ta-white": 1 } }).configuration.groups[0];
  assert.equal(both.validationCode, "too_many_selections");
  assert.equal(evaluateLinkedAccessories({ groups: [group(1)] as never, row, quantities: { "ta-black": 1 } }).configuration.groups[0].valid, true);
});

test("6: the rule editor no longer calls a fixed quantity above 1 an error; a connected option item still must use 1", () => {
  assert.doesNotMatch((readFileSync("components/products/variant-pricing-tables.tsx", "utf8") + readFileSync("lib/products/pricing-editor-normalize.ts", "utf8")), /Exactly One requires a fixed quantity of 1\./);
  const routing = readFileSync("lib/products/smart-product-review-routing.ts", "utf8");
  assert.match(routing, /target\?\.kind === "option_item" && route\.accessory\?\.selection === "required_exactly_one" && rule\.scaleWithTargetQuantity !== true && rule\.fixedQuantity !== undefined && rule\.fixedQuantity !== 1\) errors\.push/);
});
