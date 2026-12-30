import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

// configuration-simulation.ts mirrors these parts of the configurator so simulate_configuration behaves like the screen.
// A change in one of them must be made in the simulation too; then update the hash here.
const selector = readFileSync(new URL("../../components/quotations/product-library-selector.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const mirrored: Array<[string, string, string]> = [
  ["const usesWorkstationFlow = sizePricingRows.length > 0;","const templatePricingAccessoryQuantities","978229376408e9d534999583a76bd7d35e7fa4b13a13b201e79c15b5af5c0764"],
  ["const nativeSystem = nativeSystemState(variantGroups, selectedSystemRows[template.id]);","const selectedVariantSubgroup =","a11607a890cb4c00243832ae730dca85d1f4121ae5f364607ac284edcca76500"],
  ["const selectedModularItems = priceModularItems(","// Opt-in one-way-only","aec69c115c50869e0ded70d7dd0b125a312ae83f86422578b2db3a1935a55cc7"],
  ["const missingRequiredWorkstationSelection = usesWorkstationFlow && !selectedSizeRow;","const selectedStructuralSupportTargets","5940c43c2b84bbfd92fd3d057e89068a504b216a2a1a0e13603163f6ecae8d61"],
  ["const accessoryTargetQuantities: Record<string, number> = Object.fromEntries([","const templateRequiredOverrides","c9e49df27a27b8f0bbadd8c93a203c374b1d9c440182c3f846e6777bb2fd9d38"],
  ["const updateStructuralSupportQuantity = (groupId: string, itemId: string, quantity: number) => {","const missingConditionalModelSelection","4aac939d9f1554a8387c4e08867c975528a3c031ed66aa1ccc500222eb15d282"],
  ["onQuantityChange={(groupItemIds, itemId, quantity, replaceGroup, fromSuggestion = false) => {","{usesWorkstationFlow && (variantRows.length","201edc7186f4d7f7cd3ddc83cb5a36576b6dfbda32ec8b2fef7c32e1225b5380"],
  ["disabled={missingExchangeRate || missingRequiredWorkstationSelection","Add to Local Workspace","5851c577bcb87307285889a25269eefd8da87433a90a3b5f621126b795ea2265"],
];

test("review configuration-simulation.ts when the configurator's selections, tick handling or Add checks change", () => {
  for (const [start, end, expected] of mirrored) {
    const from = selector.indexOf(start);
    const to = selector.indexOf(end, from + 1);
    assert.ok(from >= 0 && to > from, start);
    assert.equal(createHash("sha256").update(selector.slice(from, to).trim()).digest("hex"), expected, `${start}: configuration-simulation.ts mirrors this code; update both`);
  }
});

test("the configurator and the simulation use the same tick code", () => {
  const simulation = readFileSync(new URL("./configuration-simulation.ts", import.meta.url), "utf8");
  for (const name of ["accessoryCheckboxTick", "accessoryExactlyOnePick", "accessoryQuantityEditable", "accessoryExactlyOneQuantityEditable"]) {
    assert.ok(selector.includes(`${name}(`), `selector uses ${name}`);
    assert.ok(simulation.includes(`${name}(`), `simulation uses ${name}`);
  }
  assert.ok(selector.includes('from "@/lib/products/configurator-pricing-rows"'));
});
