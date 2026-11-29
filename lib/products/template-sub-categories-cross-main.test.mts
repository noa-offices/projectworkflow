import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  attachExtraSubCategories,
  countTemplatesByMain,
  countTemplatesBySub,
  groupExtraSubIds,
  resolveImportedSubCategories,
  selectionAfterMainChange,
  splitSubSelectionForMain,
  templateHasMain,
  templateMainIds,
  validateSubSelection,
  type SubCategoryLite,
} from "./template-sub-categories.js";

const cat = (id: string, parent_id: string | null, name: string, brand_id = "b1"): SubCategoryLite => ({ id, brand_id, parent_id, name });
const categories = [
  cat("chair", null, "Chair"),
  cat("meeting", "chair", "Meeting Chair"),
  cat("visitor", "chair", "Visitor Chair"),
  cat("stool1", "chair", "Stool"),
  cat("table", null, "Table"),
  cat("coffee", "table", "Coffee Table"),
  cat("otherChairs", null, "Other Chairs"),
  cat("pantry", "otherChairs", "Pantry Chair"),
  cat("stool2", "otherChairs", "Stool"),
  cat("otherBrandSub", "chair", "Other", "b2"),
];
const parents = new Map(categories.map((category) => [category.id, category.parent_id]));

test("cross-main: an extra sub from another main of the same brand is allowed", () => {
  const base = { brandId: "b1", mainId: "chair", primaryId: "meeting", categories };
  assert.deepEqual(validateSubSelection({ ...base, extraIds: ["visitor", "pantry"] }), { ok: true, primary: "meeting", extras: ["visitor", "pantry"] });
  assert.deepEqual(validateSubSelection({ ...base, extraIds: ["coffee"] }).ok, true);
});

test("cross-main: different brand, primary repeat, duplicates, main categories and unknown ids are blocked", () => {
  const base = { brandId: "b1", mainId: "chair", primaryId: "meeting", categories };
  for (const extraIds of [["otherBrandSub"], ["meeting"], ["visitor", "visitor"], ["chair"], ["otherChairs"], ["missing"]]) {
    assert.equal(validateSubSelection({ ...base, extraIds }).ok, false, extraIds.join());
  }
});

test("cross-main: primary pair unchanged; other mains' subs are always extras", () => {
  assert.deepEqual(splitSubSelectionForMain(["pantry", "meeting", "visitor"], "chair", parents), { primary: "meeting", extras: ["pantry", "visitor"] });
  assert.deepEqual(splitSubSelectionForMain(["pantry"], "chair", parents), { primary: null, extras: ["pantry"] });
});

test("cross-main: changing the main clears only the primary sub; extras are kept", () => {
  assert.deepEqual(selectionAfterMainChange(["meeting", "pantry", "coffee"], "chair", "table", parents), ["pantry", "coffee"]);
  assert.deepEqual(selectionAfterMainChange(["meeting", "pantry"], "chair", "chair", parents), ["meeting", "pantry"]);
});

test("cross-main: loader keeps cross-main extras and ignores only missing/inactive categories and primary repeats", () => {
  const templates = [
    { id: "t1", main_category_id: "chair", sub_category_id: "meeting" },
    { id: "t2", main_category_id: "table", sub_category_id: "coffee" },
  ];
  const grouped = groupExtraSubIds(
    [
      { product_template_id: "t1", sub_category_id: "pantry", sort_order: 1 },
      { product_template_id: "t1", sub_category_id: "meeting", sort_order: 0 },
      { product_template_id: "t1", sub_category_id: "inactiveSub", sort_order: 2 },
      { product_template_id: "t1", sub_category_id: "chair", sort_order: 3 },
      { product_template_id: "t2", sub_category_id: "visitor", sort_order: 0 },
      { product_template_id: "gone", sub_category_id: "visitor", sort_order: 0 },
    ],
    templates,
    parents,
  );
  assert.deepEqual(Object.fromEntries(grouped), { t1: ["pantry"], t2: ["visitor"] });
});

test("cross-main: filter by an extra sub's main shows the template once; counts stay single", () => {
  const template = { id: "t1", main_category_id: "chair", sub_category_id: "meeting", default_unit_price: 1200 };
  const [enriched] = attachExtraSubCategories([template], [
    { product_template_id: "t1", sub_category_id: "pantry" },
    { product_template_id: "t1", sub_category_id: "visitor" },
  ], categories);
  assert.deepEqual(enriched.extra_main_category_ids, ["otherChairs"]);
  const list = [enriched, { id: "t2", main_category_id: "table", sub_category_id: "coffee" }];
  assert.deepEqual(list.filter((entry) => templateHasMain(entry, "otherChairs")).map((entry) => entry.id), ["t1"]);
  assert.deepEqual(list.filter((entry) => templateHasMain(entry, "chair")).map((entry) => entry.id), ["t1"]);
  assert.deepEqual(templateMainIds(enriched), ["chair", "otherChairs"]);
  const mains = countTemplatesByMain(list);
  assert.equal(mains.get("chair"), 1);
  assert.equal(mains.get("otherChairs"), 1);
  assert.equal(mains.get("table"), 1);
  assert.equal(countTemplatesBySub(list).get("pantry"), 1);
  // Primary pair and price are untouched: a quotation line is one line with the same totals.
  assert.equal(enriched.main_category_id, "chair");
  assert.equal(enriched.sub_category_id, "meeting");
  assert.equal(enriched.default_unit_price, 1200);
});

test("cross-main import: other main, ambiguous, unknown", () => {
  const context = { mainId: "chair", brandId: "b1", categories };
  assert.deepEqual(resolveImportedSubCategories(["Pantry Chair"], context), { ids: ["pantry"], warnings: [] });
  assert.deepEqual(resolveImportedSubCategories(["Stool"], context).ids, ["stool1"]); // selected main wins
  const ambiguous = resolveImportedSubCategories(["Stool"], { ...context, mainId: "table" });
  assert.deepEqual(ambiguous.ids, []);
  assert.equal(ambiguous.warnings.length, 1);
  const unknown = resolveImportedSubCategories(["Sofa", "Visitor Chair"], context);
  assert.deepEqual(unknown.ids, ["visitor"]);
  assert.equal(unknown.warnings.length, 1);
  assert.equal(resolveImportedSubCategories(["Other"], context).ids.length, 0); // other brand
});

test("cross-main migration: only the validation function is replaced; the main rule is gone; rollback restores it", () => {
  const sql = readFileSync(new URL("../../supabase/migrations/20261129100000_product_template_sub_categories_cross_main.sql", import.meta.url), "utf8");
  const [body, rollback] = sql.split("-- ROLLBACK");
  assert.ok(rollback && /must belong to the template main category/.test(rollback));
  const code = body.replace(/--.*$/gm, "");
  assert.match(code, /create or replace function public\.pt_sub_categories_validate\(\)/);
  assert.doesNotMatch(code, /create table|alter table|drop |create trigger|create policy|security definer/i);
  assert.doesNotMatch(code, /main_category_id|parent_id\s*<>/);
  assert.match(code, /parent_id is null/);
  assert.match(code, /v_sub\.brand_id <> v_template\.brand_id/);
  assert.match(code, /already the primary sub category/);
});
