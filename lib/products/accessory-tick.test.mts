import assert from "node:assert/strict";
import test from "node:test";
import { accessoryCheckboxTick, accessoryExactlyOnePick, accessoryQuantityEditable, followLockedQuantities } from "./accessory-tick";
import { fixedQuantityCombinationErrors } from "./smart-product-review-routing";

const group = (overrides: Record<string, unknown> = {}) => ({ groupId: "doors", fixedQuantity: 6 as number | null, suggestedQuantities: {}, requiredQuantity: null, maxSelections: null, selectedItemIds: [] as string[], ...overrides });

test("a ticked item in a group with a fixed quantity gets that quantity, in any group", () => {
  assert.deepEqual(accessoryCheckboxTick(group(), { itemId: "a548", checked: true, isRequired: false, currentQuantity: 0 }), { quantity: 6, fromSuggestion: false, replaceGroup: false });
  assert.equal(accessoryQuantityEditable(group(), false, 6), false);
  assert.deepEqual(accessoryCheckboxTick(group({ fixedQuantity: null, suggestedQuantities: { a548: 2 } }), { itemId: "a548", checked: true, isRequired: false, currentQuantity: 0 }), { quantity: 2, fromSuggestion: true, replaceGroup: false });
  assert.equal(accessoryQuantityEditable(group({ fixedQuantity: null }), false, 2), true);
});

test("a second item in a locked group replaces the first; unticking clears", () => {
  assert.equal(accessoryCheckboxTick(group({ selectedItemIds: ["a548"] }), { itemId: "a549", checked: true, isRequired: false, currentQuantity: 0 }).replaceGroup, true);
  assert.deepEqual(accessoryCheckboxTick(group(), { itemId: "a548", checked: false, isRequired: false, currentQuantity: 6 }), { quantity: 0, fromSuggestion: false, replaceGroup: false });
});

test("the required companion keeps its own quantity and stays editable", () => {
  assert.equal(accessoryCheckboxTick(group({ requiredQuantity: 3 }), { itemId: "p1", checked: true, isRequired: true, currentQuantity: 0 }).quantity, 3);
  assert.equal(accessoryQuantityEditable(group(), true, 3), true);
});

test("an Exactly One pick fills a fixed quantity", () => {
  assert.equal(accessoryExactlyOnePick(group({ fixedQuantity: 2, maxSelections: 1 }), "a549").quantity, 2);
  assert.equal(accessoryExactlyOnePick(group({ fixedQuantity: null, maxSelections: 1 }), "a549").quantity, 1);
});

test("a locked quantity follows the rows; required companions and several picks are left alone", () => {
  const doors = { visible: true, role: "accessory" as const, required: false, fixedQuantity: 8, selectedItemIds: ["a548"] };
  assert.deepEqual(followLockedQuantities([doors], { a548: 6, a499: 1 }), { a548: 8, a499: 1 });
  assert.equal(followLockedQuantities([{ ...doors, fixedQuantity: 6 }], { a548: 6 }), null);
  assert.equal(followLockedQuantities([{ ...doors, role: "companion", required: true }], { a548: 6 }), null);
  assert.equal(followLockedQuantities([{ ...doors, selectedItemIds: ["a548", "a549"] }], { a548: 3, a549: 3 }), null);
});

test("saving refuses fixed quantities that can't be combined for rows picked together", () => {
  const modular = (row: string, fixedQuantity: number, scaled: boolean) => ({ target: { kind: "modular" as const, group_id: "lockers", row_id: row }, required: false, fixedQuantity, ...(scaled ? { scaleWithTargetQuantity: true } : {}) });
  assert.deepEqual(fixedQuantityCombinationErrors("Doors", [modular("l481", 1, true), modular("l482", 2, true)]), []);
  assert.deepEqual(fixedQuantityCombinationErrors("Doors", [modular("l481", 2, false), modular("l482", 2, false)]), []);
  assert.match(fixedQuantityCombinationErrors("Doors", [modular("l481", 1, false), modular("l482", 2, false)])[0], /different fixed quantities \(1, 2\)/);
  assert.match(fixedQuantityCombinationErrors("Doors", [modular("l481", 1, true), modular("l482", 2, false)])[0], /some rows add their fixed quantity up/);
  // Base / Model rows are picked one at a time, so different totals are fine there.
  assert.deepEqual(fixedQuantityCombinationErrors("Top", [{ target: { kind: "base_model", group_id: "g", row_id: "a" }, required: true, fixedQuantity: 1 }, { target: { kind: "base_model", group_id: "g", row_id: "b" }, required: true, fixedQuantity: 2 }]), []);
});
