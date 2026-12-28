import assert from "node:assert/strict";
import test from "node:test";
import { draftSubCategoryImageChoices } from "./template-category-images.js";
import { keepStagedImagesForDraft } from "./smart-product-row-images.js";
import { parseSmartProductJsonImport } from "./smart-product-json-import.js";
import { enosiLikeJson } from "./testing/enosi-like-draft.js";

test("8: subCategoryImages in the draft becomes an image choice per sub category id", () => {
  const json = JSON.parse(enosiLikeJson());
  json.subCategories = ["Executive Desk", "Meeting Table"];
  json.subCategoryImages = { "Meeting Table": "@product-3", "Executive Desk": "@product-1", Unknown: "@product-2", "Executive desk ": "bad" };
  const result = parseSmartProductJsonImport(JSON.stringify(json));
  assert.ok("validation" in result && result.kind === "valid");
  assert.deepEqual(result.validation.draft!.subCategoryImages, { "Meeting Table": "@product-3", "Executive Desk": "@product-1" });
  const ids: Record<string, string> = { "Executive Desk": "sub-exec", "Meeting Table": "sub-meet" };
  // @product-2 was never uploaded, so @product-3 is the second image in the gallery.
  assert.deepEqual(draftSubCategoryImageChoices(result.validation.draft!.subCategoryImages, ["@product-1", "@product-3"], (name) => ids[name]), { "sub-meet": "proposed_image_url_2", "sub-exec": "proposed_image_url_1" });
});

test("9: after Back to JSON, staged images stay for rows that are still in the JSON", () => {
  const draft = { pricing: { workstationRows: [], baseModelRows: [], priceMatrices: [{ id: "foil", rows: [{ id: "desk-303" }] }], modularGroups: [] }, optionGroups: [{ id: "cable", items: [{ id: "601" }] }] };
  const revoked: string[] = [];
  const image = (sourceKey: string, sourceRowId: string) => ({ file: "f", previewUrl: `blob:${sourceRowId}`, sourceKey, sourceRowId });
  const kept = keepStagedImagesForDraft({ a: image("matrix:foil", "desk-303"), b: image("matrix:foil", "desk-999"), c: image("option:cable", "601"), d: image("subgroup:matrix:foil", "sg-1") }, draft, (url) => revoked.push(url));
  assert.deepEqual(Object.keys(kept), ["a", "c"]);
  assert.deepEqual(revoked, ["blob:desk-999", "blob:sg-1"]);
});
