import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  attachCategoryHeroes,
  canSetCategoryHero,
  heroCandidates,
  heroLinkMap,
  heroSlotValue,
  pickCategoryHero,
  resolveCategoryHeroPath,
  validateHeroSelection,
  type HeroTemplate,
} from "./category-hero.js";

const main = { id: "chair", brand_id: "b1", parent_id: null };
const sub = { id: "visitor", brand_id: "b1", parent_id: "chair" };
const template = (extra: Partial<HeroTemplate> = {}): HeroTemplate => ({
  id: "t1",
  brand_id: "b1",
  main_category_id: "chair",
  sub_category_id: "visitor",
  is_active: true,
  lifecycle_status: "active",
  proposed_image_url_1: "product-images/a.png",
  proposed_image_url_2: null,
  image_settings: { proposed_image_url_3_path: "product-images/c.png" },
  ...extra,
});
const base = { role: "procurement_manager", category: sub, template: template(), slot: "proposed_image_url_1", extraSubs: [] };

test("role check: three roles allowed; designers and others refused", () => {
  for (const role of ["system_owner", "admin_manager", "procurement_manager"]) {
    assert.equal(validateHeroSelection({ ...base, role }).ok, true, role);
  }
  for (const role of ["designer", "sales_designer", "sales_coordinator", "", null, undefined]) {
    const result = validateHeroSelection({ ...base, role });
    assert.equal(result.ok, false, String(role));
    assert.equal(canSetCategoryHero(role), false);
  }
});

test("template not in the category is refused; extra sub and extra main count as in the category", () => {
  const other = template({ main_category_id: "table", sub_category_id: "coffee" });
  assert.equal(validateHeroSelection({ ...base, template: other }).ok, false);
  assert.equal(validateHeroSelection({ ...base, template: other, extraSubs: [{ id: "visitor", parent_id: "chair" }] }).ok, true);
  assert.equal(validateHeroSelection({ ...base, category: main, template: other, extraSubs: [{ id: "visitor", parent_id: "chair" }] }).ok, true);
  assert.equal(validateHeroSelection({ ...base, category: main }).ok, true);
  assert.equal(validateHeroSelection({ ...base, category: { ...sub, brand_id: "b2" } }).ok, false);
  assert.equal(validateHeroSelection({ ...base, category: null }).ok, false);
});

test("empty slot, unknown slot, missing template and inactive/archived template are refused", () => {
  assert.equal(validateHeroSelection({ ...base, slot: "proposed_image_url_2" }).ok, false);
  assert.equal(validateHeroSelection({ ...base, slot: "name; drop table" }).ok, false);
  assert.equal(validateHeroSelection({ ...base, template: null }).ok, false);
  assert.equal(validateHeroSelection({ ...base, template: template({ is_active: false }) }).ok, false);
  assert.equal(validateHeroSelection({ ...base, template: template({ lifecycle_status: "archived" }) }).ok, false);
  // Slot 3 is stored in image_settings, like the Product Library does.
  assert.equal(validateHeroSelection({ ...base, slot: "proposed_image_url_3" }).ok, true);
});

test("slot values follow the Product Library rules; candidates list only filled, distinct slots", () => {
  assert.equal(heroSlotValue(template({ proposed_image_url_1: null, default_image_url: "d.png" }), "proposed_image_url_1"), "d.png");
  assert.deepEqual(heroCandidates(template()).map((item) => item.slot), ["proposed_image_url_1", "proposed_image_url_3"]);
  assert.equal(heroSlotValue(null, "proposed_image_url_1"), null);
});

test("remove hero: clearing the link leaves no hero", () => {
  const categories = attachCategoryHeroes([{ id: "visitor" }], [{ id: "visitor", hero_template_id: null, hero_image_slot: null }]);
  assert.equal(heroLinkMap(categories).size, 0);
  assert.equal(pickCategoryHero({ subId: "visitor", heroByCategoryId: heroLinkMap(categories), templateById: new Map([["t1", template()]]) }), null);
});

test("dead link shows no hero and never throws (template gone, archived, slot emptied)", () => {
  const link = { hero_template_id: "t1", hero_image_slot: "proposed_image_url_1" };
  assert.equal(resolveCategoryHeroPath(link, new Map([["t1", template()]])), "product-images/a.png");
  assert.equal(resolveCategoryHeroPath(link, new Map()), null);
  assert.equal(resolveCategoryHeroPath(link, new Map([["t1", template({ lifecycle_status: "archived" })]])), null);
  assert.equal(resolveCategoryHeroPath(link, new Map([["t1", template({ proposed_image_url_1: null })]])), null);
  assert.equal(resolveCategoryHeroPath({ hero_template_id: "t1", hero_image_slot: "bad" }, new Map([["t1", template()]])), null);
  assert.equal(resolveCategoryHeroPath(null, new Map()), null);
});

test("sub hero beats main hero; a dead sub hero falls back to the main hero; no hero = nothing", () => {
  const heroes = new Map([
    ["visitor", { hero_template_id: "t1", hero_image_slot: "proposed_image_url_1" }],
    ["chair", { hero_template_id: "t2", hero_image_slot: "proposed_image_url_1" }],
  ]);
  const t2 = template({ id: "t2", proposed_image_url_1: "product-images/main.png" });
  const both = new Map([["t1", template()], ["t2", t2]]);
  assert.deepEqual(pickCategoryHero({ subId: "visitor", mainId: "chair", heroByCategoryId: heroes, templateById: both }), { categoryId: "visitor", path: "product-images/a.png" });
  assert.deepEqual(pickCategoryHero({ mainId: "chair", heroByCategoryId: heroes, templateById: both }), { categoryId: "chair", path: "product-images/main.png" });
  assert.deepEqual(pickCategoryHero({ subId: "visitor", mainId: "chair", heroByCategoryId: heroes, templateById: new Map([["t2", t2]]) }), { categoryId: "chair", path: "product-images/main.png" });
  assert.equal(pickCategoryHero({ subId: "x", mainId: "y", heroByCategoryId: heroes, templateById: both }), null);
});

test("no hero: categories are returned unchanged (same objects)", () => {
  const categories = [{ id: "a" }, { id: "b" }];
  const same = attachCategoryHeroes(categories, []);
  assert.deepEqual(same, categories);
  assert.equal(same[0], categories[0]);
  assert.equal(attachCategoryHeroes(categories, null)[1], categories[1]);
});

test("save action checks the role before any write and uses the user-session client", () => {
  const source = readFileSync(new URL("../../app/products/brands/actions.ts", import.meta.url), "utf8");
  const start = source.indexOf("export async function setCategoryHeroImage");
  const end = source.indexOf("export type CategoryHeroCandidate");
  const body = source.slice(start, end);
  assert.ok(body.indexOf("canSetCategoryHero(role)") > 0);
  assert.ok(body.indexOf("canSetCategoryHero(role)") < body.indexOf(".update("));
  assert.match(body, /validateHeroSelection\(/);
  assert.doesNotMatch(source, /service_role|createAdminClient/);
});

test("migration: safe to run twice; rollback drops only the two columns and the constraint", () => {
  const sql = readFileSync(new URL("../../supabase/migrations/20261129110000_product_category_hero_image.sql", import.meta.url), "utf8");
  const [body, rollback] = sql.split("-- ROLLBACK");
  assert.ok(rollback);
  const code = body.replace(/--.*$/gm, "");
  assert.match(code, /add column if not exists hero_template_id/);
  assert.match(code, /add column if not exists hero_image_slot/);
  assert.ok(code.indexOf("drop constraint if exists product_categories_hero_slot_check") < code.indexOf("add constraint product_categories_hero_slot_check"));
  assert.match(code, /on delete set null/);
  assert.doesNotMatch(code, /create policy|drop policy|create table|drop table|security definer/i);
  const drops = rollback.split("\n").filter((line) => /drop /i.test(line)).join("\n");
  assert.match(drops, /drop constraint if exists product_categories_hero_slot_check/);
  assert.match(drops, /drop column if exists hero_image_slot, drop column if exists hero_template_id/);
  assert.doesNotMatch(drops, /drop table|drop function|drop policy/);
});
