import assert from "node:assert/strict";
import test from "node:test";
import { defaultDocumentVisibility, resolveDocumentSetup } from "./document-setup";
import { mergeSubmittedDocumentVisibility, specificationVisibilityFieldName } from "./document-visibility-form";

const defaults = defaultDocumentVisibility.specification;
const setupField = (key: string) => `specification.${key}`;

for (const [source, fieldName] of [["Specification preview", specificationVisibilityFieldName], ["Document Setup", setupField]] as const) {
  const merge = (formData: FormData, saved: Record<string, unknown>) =>
    mergeSubmittedDocumentVisibility(formData, saved, defaults, fieldName, true);

  test(`${source}: a form without visibility declarations preserves saved values`, () => {
    const saved = { ...defaults, showCode: false, showPrices: true };
    const form = new FormData();
    form.set("quotation_id", "example");
    assert.deepEqual(merge(form, saved), { values: saved, allOffRejected: false });
  });

  test(`${source}: a declared unchecked field changes only that field`, () => {
    const saved = { ...defaults, showCode: false };
    const form = new FormData();
    form.append("visibility_fields", fieldName("showBrand"));
    form.set(fieldName("showCode"), "on");
    assert.deepEqual(merge(form, saved).values, { ...saved, showBrand: false });
  });

  test(`${source}: a declared checked field is enabled and absent keys retain their defaults`, () => {
    const form = new FormData();
    form.append("visibility_fields", fieldName("showBrand"));
    form.set(fieldName("showBrand"), "on");
    const result = merge(form, { showBrand: false, showCode: false });
    assert.deepEqual(result.values, { showBrand: true, showCode: false });
    const setup = resolveDocumentSetup({ quotation: { layout_settings: { documentSetup: { visibility: { specification: result.values } } } } });
    assert.deepEqual(setup.visibility.specification, { ...defaults, showCode: false });
  });

  test(`${source}: rejects an all-off transition, including from unsaved defaults`, () => {
    const form = new FormData();
    for (const key of Object.keys(defaults)) form.append("visibility_fields", fieldName(key));
    assert.deepEqual(merge(form, {}), { values: {}, allOffRejected: true });
    const saved = { ...defaults, showCode: false };
    assert.deepEqual(merge(form, saved), { values: saved, allOffRejected: true });

    const alreadyOff = Object.fromEntries(Object.keys(defaults).map((key) => [key, false]));
    assert.deepEqual(merge(form, alreadyOff), { values: alreadyOff, allOffRejected: false });
  });
}

test("visibility changes preserve specification image and text settings in the same block", () => {
  const layout = {
    productImageFit: "cover",
    productImageSize: "medium",
    textDensity: "compact",
    itemImageOverrides: { item: { fit: "cover", size: "small", zoom: 1.5 } },
  };
  const form = new FormData();
  form.append("visibility_fields", setupField("showBrand"));
  const result = mergeSubmittedDocumentVisibility(form, layout, defaults, setupField, true);
  assert.deepEqual(result.values, { ...layout, showBrand: false });
});
