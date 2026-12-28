import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MAIN_CATEGORY_REQUIRED_MESSAGE, mainCategoryForSubs } from "./template-sub-categories.js";

const parents = new Map<string, string | null>([["desks", null], ["executive-desk", "desks"], ["meeting-table", "tables"], ["tables", null]]);

test("an empty Main Category is filled from the primary sub category's parent", () => {
  assert.equal(mainCategoryForSubs("", ["executive-desk"], parents), "desks");
  assert.equal(mainCategoryForSubs(null, ["unknown", "meeting-table"], parents), "tables");
});

test("a chosen Main Category is kept, and nothing is invented without a sub category", () => {
  assert.equal(mainCategoryForSubs("tables", ["executive-desk"], parents), "tables");
  assert.equal(mainCategoryForSubs("", [], parents), "");
});

test("new templates cannot be saved without a Main Category", () => {
  const fields = readFileSync(new URL("../../components/products/template-category-fields.tsx", import.meta.url), "utf8");
  assert.match(fields, /name="main_category_id"[\s\S]{0,200}required=\{allowQuickCreate\}/, "the Main Category field is required on the add form");
  assert.match(fields, /mainCategoryForSubs\(selectedMainCategoryId, nextSubIds/, "imported subs fill an empty Main Category");
  const actions = readFileSync(new URL("../../app/products/templates/actions.ts", import.meta.url), "utf8");
  assert.equal((actions.match(/await requireMainCategoryForNewTemplate\(initialPayload\)/g) ?? []).length, 2, "both create actions check it on the server");
  assert.match(MAIN_CATEGORY_REQUIRED_MESSAGE, /Main Category is required/);
});
