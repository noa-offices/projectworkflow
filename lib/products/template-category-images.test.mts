import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  attachCategoryImageSlots,
  categoryImageFormValues,
  categoryImageItemsToSave,
  chosenCategoryImage,
  groupCategoryImageSlots,
  parseCategoryImageValue,
  templateImageOptions,
} from "./template-category-images.js";

const template = (extra: Record<string, unknown> = {}) => ({
  id: "t1",
  main_category_id: "chair",
  sub_category_id: "meeting",
  extra_sub_category_ids: ["visitor"],
  default_image_url: null,
  proposed_image_url_1: "product-images/one.png",
  proposed_image_url_2: "product-images/two.png",
  proposed_image_url_3: null,
  image_settings: { proposed_image_url_4_path: "product-images/four.png" },
  ...extra,
});

test("choice saved and read back: form value -> item -> rows -> template slots", () => {
  const items = categoryImageItemsToSave(["meeting|proposed_image_url_2", "visitor|proposed_image_url_1"], ["meeting", "visitor"]);
  assert.deepEqual(items, [
    { sub_category_id: "meeting", image_slot: "proposed_image_url_2" },
    { sub_category_id: "visitor", image_slot: "proposed_image_url_1" },
  ]);
  const rows = items.map((item) => ({ product_template_id: "t1", ...item }));
  const [read] = attachCategoryImageSlots([template()], rows);
  assert.deepEqual(read.category_image_slots, { meeting: "proposed_image_url_2", visitor: "proposed_image_url_1" });
  assert.deepEqual(categoryImageFormValues(read.category_image_slots ?? {}).sort(), ["meeting|proposed_image_url_2", "visitor|proposed_image_url_1"]);
});

test("removing a sub removes its choice; malformed or unknown slots are dropped; one choice per sub", () => {
  const values = ["meeting|proposed_image_url_2", "visitor|proposed_image_url_1", "meeting|proposed_image_url_1", "x|bad", "nopipe", "visitor|proposed_image_url_99"];
  assert.deepEqual(categoryImageItemsToSave(values, ["meeting"]), [{ sub_category_id: "meeting", image_slot: "proposed_image_url_1" }]);
  assert.deepEqual(categoryImageItemsToSave(values, []), []);
  assert.equal(parseCategoryImageValue("a|b|c"), null);
});

test("options are the template's saved slots only (empty slots are not offered)", () => {
  assert.deepEqual(templateImageOptions(template()).map((option) => option.label), ["IMAGE 1", "IMAGE 2", "IMAGE 4"]);
  assert.deepEqual(templateImageOptions(null), []);
});

test("no choice = default image; main-only filter or no filter = default image", () => {
  const plain = template();
  assert.equal(chosenCategoryImage(plain, "meeting"), null);
  const [chosen] = attachCategoryImageSlots([plain], [{ product_template_id: "t1", sub_category_id: "meeting", image_slot: "proposed_image_url_2" }]);
  assert.equal(chosenCategoryImage(chosen, ""), null);
  assert.equal(chosenCategoryImage(chosen, null), null);
  // a main category id is never a sub of the template
  assert.equal(chosenCategoryImage(chosen, "chair"), null);
});

test("sub filter = the chosen image, once per template, only for subs the template is in", () => {
  const [chosen] = attachCategoryImageSlots([template()], [
    { product_template_id: "t1", sub_category_id: "meeting", image_slot: "proposed_image_url_2" },
    { product_template_id: "t1", sub_category_id: "visitor", image_slot: "proposed_image_url_4" },
  ]);
  assert.deepEqual(chosenCategoryImage(chosen, "meeting"), { slot: "proposed_image_url_2", path: "product-images/two.png" });
  assert.deepEqual(chosenCategoryImage(chosen, "visitor"), { slot: "proposed_image_url_4", path: "product-images/four.png" });
  assert.equal(chosenCategoryImage(chosen, "coffee"), null);
  // Library and picker call the same helper, so they show the same choice for the same filter.
  const list = [chosen, { ...template({ id: "t2", sub_category_id: "coffee", extra_sub_category_ids: [] }) }];
  assert.equal(list.map((entry) => chosenCategoryImage(entry, "meeting")).filter(Boolean).length, 1);
});

test("a row for a sub no longer on the template is ignored; a bad slot name is ignored", () => {
  const grouped = groupCategoryImageSlots(
    [
      { product_template_id: "t1", sub_category_id: "removedSub", image_slot: "proposed_image_url_2" },
      { product_template_id: "t1", sub_category_id: "meeting", image_slot: "default_image_url" },
      { product_template_id: "gone", sub_category_id: "meeting", image_slot: "proposed_image_url_2" },
    ],
    [template()],
  );
  assert.equal(grouped.size, 0);
});

test("emptied or replaced slot falls back to the default image without a crash", () => {
  const rows = [{ product_template_id: "t1", sub_category_id: "meeting", image_slot: "proposed_image_url_3" }];
  const [emptied] = attachCategoryImageSlots([template()], rows);
  assert.equal(chosenCategoryImage(emptied, "meeting"), null); // slot 3 is empty
  const [replaced] = attachCategoryImageSlots([template({ proposed_image_url_3: "product-images/new.png" })], rows);
  assert.equal(chosenCategoryImage(replaced, "meeting")?.path, "product-images/new.png"); // follows the image
});

test("table missing or read failed: templates come back as the same objects", () => {
  const plain = template();
  const [a] = attachCategoryImageSlots([plain], null);
  const [b] = attachCategoryImageSlots([plain], undefined);
  const [c] = attachCategoryImageSlots([plain], []);
  assert.equal(a, plain);
  assert.equal(b, plain);
  assert.equal(c, plain);
  assert.equal(chosenCategoryImage(plain, "meeting"), null);
});

test("quotation code never reads the category images (image fields, totals and category stay as before)", () => {
  for (const path of ["../../app/quotations/actions.ts", "../products/gallery/gallery-service.ts", "../noa/noa-product-capability.server.ts"]) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    assert.doesNotMatch(source, /product_template_category_images|category_image_slots|template-category-images/, path);
  }
});

test("save step: second RPC runs after the extra subs, only selected subs are sent, skipped without choices", () => {
  const source = readFileSync(new URL("../../app/products/templates/actions.ts", import.meta.url), "utf8");
  const start = source.indexOf("async function replaceTemplateExtraSubCategories");
  const end = source.indexOf("// Non-redirecting on purpose");
  const body = source.slice(start, end);
  assert.ok(body.indexOf("replace_product_template_sub_categories") < body.indexOf("replaceTemplateCategoryImages(supabase"));
  assert.match(body, /replace_product_template_category_images/);
  assert.match(body, /had_category_images/);
  assert.match(body, /categoryImageItemsToSave\(values, \[primary, \.\.\.extraSubIds\]\)/);
  assert.match(body, /image choices for its categories could not be saved/);
  assert.doesNotMatch(body, /service_role|createAdminClient/);
});

test("migration: safe to run twice; rollback drops only the new objects", () => {
  const sql = readFileSync(new URL("../../supabase/migrations/20261129120000_product_template_category_images.sql", import.meta.url), "utf8");
  const [body, rollback] = sql.split("-- ROLLBACK");
  assert.ok(rollback);
  const code = body.replace(/--.*$/gm, "");
  assert.match(code, /create table if not exists public\.product_template_category_images/);
  assert.match(code, /create index if not exists/);
  assert.match(code, /create or replace function public\.pt_category_images_validate/);
  assert.match(code, /create or replace function public\.replace_product_template_category_images/);
  assert.match(code, /drop trigger if exists pt_category_images_validate_trg/);
  for (const policy of ["select", "insert", "update", "delete"]) {
    assert.match(code, new RegExp(`drop policy if exists pt_category_images_${policy}`));
  }
  assert.doesNotMatch(code, /security definer/i);
  assert.doesNotMatch(code, /alter table public\.(product_templates|product_categories|product_template_sub_categories)/i);
  assert.match(code, /unique \(product_template_id, sub_category_id\)/);
  assert.match(code, /revoke all on function public\.replace_product_template_category_images\(uuid, jsonb\) from public, anon/);
  assert.match(code, /current_user_can_manage_records\(\)/);
  assert.match(code, /current_user_is_sales_coordinator\(\)/);
  assert.match(code, /proposed_image_url_20/);
  assert.doesNotMatch(code, /default_image_url|reference_image_url/);
  const drops = rollback.split("\n").filter((line) => /drop /i.test(line));
  assert.equal(drops.length, 3);
  for (const line of drops) assert.match(line, /product_template_category_images|replace_product_template_category_images|pt_category_images_validate/);
});
