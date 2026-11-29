import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { normalizeProductTemplateDraft, PRODUCT_TEMPLATE_DRAFT_VERSION } from "./product-template-draft.js";
import {
  appendSubSelection,
  attachExtraSubCategories,
  countTemplatesByMain,
  countTemplatesBySub,
  groupExtraSubIds,
  makePrimarySub,
  orderedSubSelection,
  resolveImportedSubCategories,
  selectionAfterMainChange,
  splitSubSelection,
  splitSubSelectionForMain,
  templateHasMain,
  templateHasSub,
  templateMainIds,
  templateSubIds,
  toggleSubSelection,
  validateSubSelection,
  type SubCategoryLite,
} from "./template-sub-categories.js";

const cat = (id: string, parent_id: string | null, name: string, brand_id = "b1"): SubCategoryLite => ({ id, brand_id, parent_id, name });
const categories = [
  cat("chair", null, "Chair"),
  cat("meeting", "chair", "Meeting Chair"),
  cat("visitor", "chair", "Visitor Chair"),
  cat("table", null, "Table"),
  cat("coffee", "table", "Coffee Table"),
  cat("otherBrandSub", "chair", "Other", "b2"),
  cat("otherChairs", null, "Other Chairs"),
  cat("pantry", "otherChairs", "Pantry Chair"),
  cat("dup1", "chair", "Stool"),
  cat("dup2", "otherChairs", "Stool"),
];

test("add and remove subs: the first selected is the primary, newly ticked go last", () => {
  let selected: string[] = [];
  selected = toggleSubSelection(selected, "meeting");
  selected = toggleSubSelection(selected, "visitor");
  assert.deepEqual(splitSubSelection(selected), { primary: "meeting", extras: ["visitor"] });
  selected = toggleSubSelection(selected, "meeting");
  assert.deepEqual(splitSubSelection(selected), { primary: "visitor", extras: [] });
});

test("choosing another primary moves it first; the old primary becomes an extra", () => {
  const selected = makePrimarySub(["meeting", "visitor"], "visitor");
  assert.deepEqual(splitSubSelection(selected), { primary: "visitor", extras: ["meeting"] });
  assert.deepEqual(makePrimarySub(["a"], "missing"), ["a"]);
});

test("changing the main clears the subs (empty selection has no primary and no extras)", () => {
  assert.deepEqual(splitSubSelection([]), { primary: null, extras: [] });
  assert.deepEqual(appendSubSelection([], ["meeting"]), ["meeting"]);
  assert.deepEqual(appendSubSelection(["visitor"], ["meeting", "visitor"]), ["visitor", "meeting"]);
});

test("existing template with one sub and no extras saves unchanged", () => {
  assert.deepEqual(validateSubSelection({ brandId: "b1", mainId: "chair", primaryId: "meeting", extraIds: [], categories }), { ok: true, primary: "meeting", extras: [] });
  assert.deepEqual(validateSubSelection({ brandId: "b1", mainId: null, primaryId: null, extraIds: [], categories }), { ok: true, primary: null, extras: [] });
  assert.deepEqual(orderedSubSelection("meeting", []), ["meeting"]);
});

test("extras are accepted under the chosen main and brand", () => {
  assert.deepEqual(validateSubSelection({ brandId: "b1", mainId: "chair", primaryId: "meeting", extraIds: ["visitor"], categories }), { ok: true, primary: "meeting", extras: ["visitor"] });
});

test("duplicates, the primary sub, a different brand, a main category and unknown ids are blocked with a message", () => {
  const base = { brandId: "b1", mainId: "chair", primaryId: "meeting", categories };
  for (const extraIds of [["visitor", "visitor"], ["meeting"], ["otherBrandSub"], ["chair"], ["otherChairs"], ["missing"]]) {
    const result = validateSubSelection({ ...base, extraIds });
    assert.equal(result.ok, false, extraIds.join());
    if (!result.ok) assert.ok(result.message.length > 10);
  }
  // Another main of the same brand is now allowed.
  assert.equal(validateSubSelection({ ...base, extraIds: ["coffee", "pantry"] }).ok, true);
});

test("loader keeps cross-main extras and ignores only missing/inactive categories and repeats of the primary", () => {
  const templates = [
    { id: "t1", main_category_id: "chair", sub_category_id: "meeting" },
    { id: "t2", main_category_id: "table", sub_category_id: "coffee" },
    { id: "t3", main_category_id: null, sub_category_id: null },
  ];
  const parents = new Map(categories.map((category) => [category.id, category.parent_id]));
  const grouped = groupExtraSubIds(
    [
      { product_template_id: "t1", sub_category_id: "visitor", sort_order: 1 },
      { product_template_id: "t1", sub_category_id: "meeting", sort_order: 0 },
      { product_template_id: "t1", sub_category_id: "inactiveSub", sort_order: 2 },
      { product_template_id: "t2", sub_category_id: "visitor", sort_order: 0 },
      { product_template_id: "missing", sub_category_id: "visitor", sort_order: 0 },
    ],
    templates,
    parents,
  );
  assert.deepEqual(Object.fromEntries(grouped), { t1: ["visitor"], t2: ["visitor"] });
});

test("a template without extras is returned as the same object (existing templates unchanged)", () => {
  const template = { id: "t1", main_category_id: "chair", sub_category_id: "meeting", total: 1200 };
  const [same] = attachExtraSubCategories([template], [], categories);
  assert.equal(same, template);
  const [failedRead] = attachExtraSubCategories([template], null, categories);
  assert.equal(failedRead, template);
});

test("a filter shows the template under an extra sub, once; primary fields and totals are untouched", () => {
  const template = { id: "t1", main_category_id: "chair", sub_category_id: "meeting", default_unit_price: 1200 };
  const [enriched] = attachExtraSubCategories([template], [{ product_template_id: "t1", sub_category_id: "visitor" }], categories);
  assert.deepEqual(enriched.extra_sub_category_ids, ["visitor"]);
  assert.equal(templateHasSub(enriched, "visitor"), true);
  assert.equal(templateHasSub(enriched, "meeting"), true);
  assert.equal(templateHasSub(enriched, "coffee"), false);
  const list = [enriched, { id: "t2", main_category_id: "chair", sub_category_id: "visitor" }];
  assert.deepEqual(list.filter((entry) => templateHasSub(entry, "visitor")).map((entry) => entry.id), ["t1", "t2"]);
  // Primary-only data is identical, so quotation snapshots, totals and line counts cannot change.
  assert.equal(enriched.sub_category_id, template.sub_category_id);
  assert.equal(enriched.main_category_id, template.main_category_id);
  assert.equal(enriched.default_unit_price, 1200);
  assert.equal(list.length, 2);
});

test("counts: one count per category per template, never twice", () => {
  const counts = countTemplatesBySub([
    { sub_category_id: "meeting", extra_sub_category_ids: ["visitor", "meeting", "visitor"] },
    { sub_category_id: "meeting" },
    { sub_category_id: null, extra_sub_category_ids: ["visitor"] },
  ]);
  assert.equal(counts.get("meeting"), 2);
  assert.equal(counts.get("visitor"), 2);
  assert.deepEqual(templateSubIds({ sub_category_id: "meeting", extra_sub_category_ids: ["visitor", "meeting"] }), ["meeting", "visitor"]);
});

test("import: names are matched under the selected main and brand", () => {
  const context = { mainId: "chair", brandId: "b1", categories };
  assert.deepEqual(resolveImportedSubCategories(["meeting chair", "Visitor Chair"], context), { ids: ["meeting", "visitor"], warnings: [] });
});

test("import: other main matches, ambiguous and unknown names warn and are skipped; no field changes nothing", () => {
  const context = { mainId: "chair", brandId: "b1", categories };
  const unknown = resolveImportedSubCategories(["Visitor Chair", "Sofa"], context);
  assert.deepEqual(unknown.ids, ["visitor"]);
  assert.equal(unknown.warnings.length, 1);
  assert.match(unknown.warnings[0], /Sofa/);
  // No main selected: matched across the brand. A sub of another main of the brand matches.
  assert.deepEqual(resolveImportedSubCategories(["Visitor Chair"], { ...context, mainId: "" }), { ids: ["visitor"], warnings: [] });
  assert.deepEqual(resolveImportedSubCategories(["Coffee Table"], context).ids, ["coffee"]);
  // Same name under two mains, none selected: ambiguous.
  const ambiguous = resolveImportedSubCategories(["Stool"], { ...context, mainId: "" });
  assert.deepEqual(ambiguous.ids, []);
  assert.equal(ambiguous.warnings.length, 1);
  assert.deepEqual(resolveImportedSubCategories(undefined, context), { ids: [], warnings: [] });
  assert.deepEqual(resolveImportedSubCategories([], { ...context, mainId: "" }), { ids: [], warnings: [] });
  // A sub of another brand is not matched.
  assert.equal(resolveImportedSubCategories(["Other"], context).ids.length, 0);
});

const minimalDraft = (extra: Record<string, unknown> = {}) => ({
  version: PRODUCT_TEMPLATE_DRAFT_VERSION,
  template: { templateName: "Test chair" },
  pricing: {},
  ...extra,
});

test("draft: subCategories is optional; old files normalize as before", () => {
  const without = normalizeProductTemplateDraft(minimalDraft());
  assert.equal(without.valid, true);
  assert.equal("subCategories" in (without.draft ?? {}), false);
  const withField = normalizeProductTemplateDraft(minimalDraft({ subCategories: [" Meeting Chair ", "Visitor Chair", "meeting chair"] }));
  assert.equal(withField.valid, true);
  assert.deepEqual(withField.draft?.subCategories, ["Meeting Chair", "Visitor Chair"]);
});

test("draft: bad subCategories only warns and never blocks the import", () => {
  const notArray = normalizeProductTemplateDraft(minimalDraft({ subCategories: "Meeting Chair" }));
  assert.equal(notArray.valid, true);
  assert.equal(notArray.warnings.length, 1);
  const badEntry = normalizeProductTemplateDraft(minimalDraft({ subCategories: ["Meeting Chair", 5, ""] }));
  assert.equal(badEntry.valid, true);
  assert.deepEqual(badEntry.draft?.subCategories, ["Meeting Chair"]);
  assert.equal(badEntry.warnings.length, 2);
});

test("migration: only new objects, rollback comment drops only them, mirrors template write roles", () => {
  const sql = readFileSync(new URL("../../supabase/migrations/20261129090000_product_template_sub_categories.sql", import.meta.url), "utf8");
  const [body, rollback] = sql.split("-- ROLLBACK");
  assert.ok(rollback);
  const drops = rollback.split("\n").filter((line) => /drop /i.test(line));
  assert.equal(drops.length, 3);
  for (const line of drops) assert.match(line, /product_template_sub_categories|replace_product_template_sub_categories|pt_sub_categories_validate/);
  assert.doesNotMatch(body, /alter table public\.(product_templates|product_categories)/i);
  const code = body.replace(/--.*$/gm, "");
  assert.doesNotMatch(code, /security definer/i);
  assert.doesNotMatch(code, /security definer/i);
  assert.match(body, /unique \(product_template_id, sub_category_id\)/);
  assert.match(body, /current_user_can_manage_records\(\)/);
  assert.match(body, /current_user_is_sales_coordinator\(\)/);
  assert.match(body, /on delete cascade/);
});

test("quotation and other primary-only code never reads the extra sub categories", () => {
  for (const path of ["../../app/quotations/actions.ts", "../products/gallery/gallery-service.ts", "../noa/noa-product-capability.server.ts"]) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    assert.doesNotMatch(source, /product_template_sub_categories|extra_sub_category_ids/, path);
  }
});
