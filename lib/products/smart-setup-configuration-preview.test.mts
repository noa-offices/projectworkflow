import assert from "node:assert/strict";
import test from "node:test";
import { parseSmartProductJsonImport } from "./smart-product-json-import.js";
import { smartSetupDraftApplyCheck } from "./smart-setup-apply-gate.js";
import { smartSetupConfigurationPreview, smartSetupPreviewModels } from "./smart-setup-configuration-preview.js";
import { enosiLikeJson } from "./testing/enosi-like-draft.js";

function opened() {
  const result = parseSmartProductJsonImport(enosiLikeJson());
  assert.ok("validation" in result && result.kind === "valid");
  return smartSetupDraftApplyCheck(result.validation.draft!);
}

test("every desk row of the matrices can be picked in the preview", () => {
  const { draft, plan } = opened();
  assert.deepEqual(smartSetupPreviewModels(draft, plan).map((model) => model.key), ["price_matrix:foil:desk-303", "price_matrix:foil:desk-313", "price_matrix:glass:desk-401", "price_matrix:glass:desk-405"]);
});

test("a desk for a service unit shows the required service unit and its total", () => {
  const { draft, plan } = opened();
  const preview = smartSetupConfigurationPreview(draft, plan, { modelKey: "price_matrix:foil:desk-313", columnId: "chromed-legs" })!;
  assert.equal(preview.column?.label, "Chromed Legs");
  assert.equal(preview.modelPrice, 1340);
  assert.deepEqual(preview.required.map((group) => group.groupName), ["Service Unit - Required for Short-Leg Desks"]);
  assert.deepEqual(preview.required[0].selected.map(({ item, quantity }) => [item.label, quantity]), [["Service Unit on Adjustable Feet - W1225 mm", 1]]);
  assert.deepEqual(preview.optional.map((group) => group.groupName), ["Cable Management"]);
  assert.equal(preview.total, 1340 + 1063);
  assert.deepEqual(preview.problems, []);
});

test("a freestanding desk shows only optional accessories; picked ones are added to the total", () => {
  const { draft, plan } = opened();
  const plain = smartSetupConfigurationPreview(draft, plan, { modelKey: "price_matrix:foil:desk-303", columnId: "painted-legs" })!;
  assert.deepEqual(plain.required, []);
  assert.deepEqual(plain.optional.map((group) => group.groupName).sort(), ["Cable Management", "Modesty Panel"]);
  assert.equal(plain.total, 1187);
  const withPanel = smartSetupConfigurationPreview(draft, plan, { modelKey: "price_matrix:foil:desk-303", columnId: "painted-legs", picks: { modesty: ["501"], cable: ["601"] } })!;
  assert.equal(withPanel.total, 1187 + 210 + 95);
});
