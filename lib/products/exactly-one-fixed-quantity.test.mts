import assert from "node:assert/strict";
import test from "node:test";
import { evaluateAccessoryConfigurationForModel, parseAccessoryConfigurationGroups } from "./accessory-conditional-configuration.js";
import { parseSmartProductJsonImport } from "./smart-product-json-import.js";
import { smartSetupDraftApplyCheck } from "./smart-setup-apply-gate.js";
import { enosiLikeJson } from "./testing/enosi-like-draft.js";

// Point 10: a required "exactly one" group whose rule fixes the quantity above 1 (2 top access per meeting table).
const items = [
  { id: "ta-black", item_name: "Top Access Black", supplier_price_list_code: "TA1", price: 87, specification: "Top access" },
  { id: "ta-white", item_name: "Top Access White", supplier_price_list_code: "TA2", price: 87, specification: "Top access" },
];
const topAccess = (fixedQuantity?: number) => ({
  id: "top", group_name: "Top Access", group_is_required: false, is_active: true, sort_order: 0, items,
  conditional_configuration: { role: "companion", selection: "exactly_one", applicability: [{ base_model_group_id: "tables", base_model_row_id: "meeting-3600", required: true, visible: true, ...(fixedQuantity === undefined ? {} : { fixed_quantity: fixedQuantity }) }] },
});
const evaluate = (groups: unknown, selections: Record<string, Record<string, number>>) =>
  evaluateAccessoryConfigurationForModel({ accessoryGroups: groups, baseModelGroupId: "tables", baseModelRowId: "meeting-3600", selectedQuantitiesByGroupId: selections }).groups[0];

test("10: exactly one item with a fixed quantity of 2 parses and needs 2 units of the one chosen item", () => {
  const parsed = parseAccessoryConfigurationGroups([topAccess(2)]);
  assert.deepEqual(parsed.issues ?? [], []);
  const two = evaluate([topAccess(2)], { top: { "ta-black": 2 } });
  assert.equal(two.valid, true);
  assert.equal(two.fixedQuantity, 2);
  assert.equal(two.requiredQuantity, 2);
  assert.equal(evaluate([topAccess(2)], { top: { "ta-black": 1 } }).validationCode, "invalid_exact_quantity");
  assert.equal(evaluate([topAccess(2)], { top: { "ta-black": 1, "ta-white": 1 } }).validationCode, "too_many_selections");
});

test("10: exactly one without a fixed quantity, or with 1, still means one unit", () => {
  for (const fixed of [undefined, 1]) {
    assert.equal(evaluate([topAccess(fixed)], { top: { "ta-black": 1 } }).valid, true);
    assert.equal(evaluate([topAccess(fixed)], { top: { "ta-black": 2 } }).validationCode, "invalid_exact_quantity");
  }
});

test("10: Smart Setup lets a required exactly-one companion rule carry fixed_quantity 2", () => {
  const json = JSON.parse(enosiLikeJson());
  const service = json.optionGroups.find((group: { id: string }) => group.id === "service-units");
  service.selection = { mode: "required_choose_one", minSelections: 1, maxSelections: 1, defaultItemIds: [] };
  for (const rule of service.conditionalConfiguration.applicability) rule.fixed_quantity = 2;
  const result = parseSmartProductJsonImport(JSON.stringify(json));
  assert.ok("validation" in result && result.kind === "valid", JSON.stringify("validation" in result ? result.validation.errors : result));
  const { issues } = smartSetupDraftApplyCheck(result.validation.draft!);
  assert.deepEqual(issues.map((issue) => issue.text), []);
});
