import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  categoryImageItemsToSave,
  liveImageOptions,
  pruneImageChoices,
  savedLiveSlots,
  splitItemsByImage,
  templateImageOptions,
} from "./template-category-images.js";

const saved = { id: "t1", proposed_image_url_1: "product-images/one.png", proposed_image_url_3: "product-images/three.png" };
const live = (overrides: Record<string, string | null> = {}) =>
  savedLiveSlots(saved).map((slot) => (slot.field in overrides ? { ...slot, value: overrides[slot.field] } : slot));

test("saved slots unchanged: same slots, no (new) marks; label = number shown in Reference Images", () => {
  const options = liveImageOptions(live(), saved);
  assert.deepEqual(options.map((option) => [option.slot, option.label, option.isNew]), [
    ["proposed_image_url_1", "IMAGE 1", false],
    ["proposed_image_url_3", "IMAGE 2", false], // gap compacted in the label only; the slot name is stored
  ]);
  // The saved-only helper still lists the same slots.
  assert.deepEqual(templateImageOptions(saved).map((option) => option.slot), ["proposed_image_url_1", "proposed_image_url_3"]);
});

test("a pending image is offered and marked (new)", () => {
  const options = liveImageOptions(live({ proposed_image_url_2: "quote-images/pending.png" }), saved);
  const pending = options.find((option) => option.slot === "proposed_image_url_2");
  assert.equal(pending?.isNew, true);
  assert.match(pending?.label ?? "", /\(new\)$/);
  assert.equal(options.filter((option) => option.isNew).length, 1);
});

test("add template (nothing saved): pending images are offered, all marked (new)", () => {
  const empty = liveImageOptions([{ field: "proposed_image_url_1", value: "quote-images/a.png" }], null);
  assert.deepEqual(empty.map((option) => [option.slot, option.isNew]), [["proposed_image_url_1", true]]);
});

test("a replaced saved image is marked (new); an emptied slot is not offered", () => {
  const replaced = liveImageOptions(live({ proposed_image_url_1: "quote-images/replacement.png" }), saved);
  assert.equal(replaced[0].isNew, true);
  const emptied = liveImageOptions(live({ proposed_image_url_3: null }), saved);
  assert.deepEqual(emptied.map((option) => option.slot), ["proposed_image_url_1"]);
});

test("pending removed: a choice that pointed to that slot is cleared; other choices stay", () => {
  const before = liveImageOptions(live({ proposed_image_url_2: "quote-images/pending.png" }), saved);
  const choices = { meeting: "proposed_image_url_2", visitor: "proposed_image_url_1" };
  assert.equal(pruneImageChoices(choices, before), choices); // nothing to clear: same object
  const after = liveImageOptions(live({ proposed_image_url_2: null }), saved);
  assert.deepEqual(pruneImageChoices(choices, after), { visitor: "proposed_image_url_1" });
});

test("server skips a choice whose slot has no image; valid ones are kept", () => {
  const items = categoryImageItemsToSave(["meeting|proposed_image_url_2", "visitor|proposed_image_url_1"], ["meeting", "visitor"]);
  const { valid, skipped } = splitItemsByImage(items, saved);
  assert.deepEqual(valid, [{ sub_category_id: "visitor", image_slot: "proposed_image_url_1" }]);
  assert.deepEqual(skipped, [{ sub_category_id: "meeting", image_slot: "proposed_image_url_2" }]);
  assert.deepEqual(splitItemsByImage(items, null).valid, []);
});

test("add-template flow: the template is saved first (images stored in the same slot names), then the choices are checked and saved", () => {
  const source = readFileSync(new URL("../../app/products/templates/actions.ts", import.meta.url), "utf8");
  // Images are stored per slot field, without compaction.
  assert.match(source, /imageFields\.map\(async \(field\) =>/);
  const start = source.indexOf("async function replaceTemplateCategoryImages");
  const body = source.slice(start, source.indexOf("// Non-redirecting on purpose"));
  assert.ok(body.indexOf('.from("product_templates")') < body.indexOf("replace_product_template_category_images"));
  assert.match(body, /splitItemsByImage\(wanted, saved/);
  assert.match(body, /image choices for its categories could not be saved/);
  // The create action saves the template, then calls the helper with the new id.
  const create = source.indexOf("replaceTemplateExtraSubCategories(supabase, formData, template.id)");
  assert.ok(create > 0);
  // A choice whose slot is not in the saved row for the new template yet is simply skipped, never a crash.
  assert.doesNotMatch(body, /throw /);
});

test("the form reports live slots and the selector uses them", () => {
  const manager = readFileSync(new URL("../../components/products/template-image-galleries.tsx", import.meta.url), "utf8");
  assert.match(manager, /onSlotsChange\?\.\(slots\.map/);
  const form = readFileSync(new URL("../../components/products/product-template-form.tsx", import.meta.url), "utf8");
  assert.match(form, /onSlotsChange=\{setLiveImageSlots\}/);
  assert.match(form, /liveImageOptions\(liveImageSlots/);
});
