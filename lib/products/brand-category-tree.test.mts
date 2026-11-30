import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BrandCategoryTree } from "../../components/products/brand-category-tree.js";
import { brandCategoryRedirect } from "./brand-category-redirect.js";
import { buildBrandCategoryTrees, visibleBrandCategories, type BrandCategory } from "./brand-category-tree.js";

function category(id: string, name: string, fields: Partial<BrandCategory> = {}): BrandCategory {
  return { id, name, brand_id: "brand", parent_id: null, code: null, description: null, is_active: true, sort_order: 0, ...fields };
}

const ottoman = category("ottoman", "Ottoman", { sort_order: 2 });
const chair = category("chair", "Chair", { sort_order: 1 });
const task = category("task", "Task Chair", { parent_id: chair.id, sort_order: 2 });
const meeting = category("meeting", "Meeting Chair", { parent_id: chair.id, sort_order: 2 });
const visitor = category("visitor", "Visitor Chair", { parent_id: chair.id, sort_order: 1 });
const phoneBooth = category("booth", "Phone Booth", { sort_order: 2 });
const rows = [task, phoneBooth, ottoman, meeting, chair, visitor];

test("groups active main categories and their children by brand, ordered by sort then name", () => {
  const trees = buildBrandCategoryTrees([
    ...rows,
    category("other", "Other brand", { brand_id: "other" }),
    category("former", "Former main", { is_active: false }),
    category("child", "Former child", { parent_id: "former" }),
    category("archived", "Archived child", { parent_id: chair.id, is_active: false }),
    category("mismatch", "Other brand child", { brand_id: "other", parent_id: chair.id }),
  ]);
  assert.deepEqual(trees.get("brand"), [
    { main: chair, subs: [visitor, meeting, task] },
    { main: ottoman, subs: [] },
    { main: phoneBooth, subs: [] },
  ]);
  assert.equal(trees.get("other")?.[0].main.id, "other");
});

test("search filters by name and auto-opens sub-only matches unless explicitly collapsed", () => {
  const tree = buildBrandCategoryTrees(rows).get("brand")!;
  const [result] = visibleBrandCategories(tree, "  MEETING ", "", new Map());
  assert.deepEqual(result, { main: chair, subs: [meeting], subCount: 3, open: true });
  assert.equal(visibleBrandCategories(tree, "meeting", "", new Map([[chair.id, false]]))[0].open, false);
  const [byMain] = visibleBrandCategories(tree, "CHAIR", "", new Map());
  assert.deepEqual(byMain, { main: chair, subs: [visitor, meeting, task], subCount: 3, open: false });
  assert.deepEqual(visibleBrandCategories(tree, "unmatched", "", new Map()), []);
});

test("the URL opens its main and manual expand or collapse overrides it", () => {
  const tree = buildBrandCategoryTrees(rows).get("brand")!;
  assert.deepEqual(visibleBrandCategories(tree, "", ottoman.id, new Map()).map((node) => node.open), [false, true, false]);
  const collapse = new Map(tree.map(({ main }) => [main.id, false]));
  assert.ok(visibleBrandCategories(tree, "", ottoman.id, collapse).every((node) => !node.open));
  const expand = new Map(tree.map(({ main }) => [main.id, true]));
  assert.ok(visibleBrandCategories(tree, "", "", expand).every((node) => node.open));
});

test("an empty main renders a usable add form and a new main needs no product data", () => {
  const action = async () => {};
  const html = renderToStaticMarkup(createElement(BrandCategoryTree, {
    brandId: "brand", tree: buildBrandCategoryTrees(rows).get("brand")!, selectedMainId: ottoman.id,
    createAction: action, updateAction: action, archiveAction: action,
  }));
  assert.match(html, /No subcategories yet\. Type a name and press Enter\./);
  assert.match(html, /name="parent_id" value="ottoman"/);
  assert.match(html, /name="redirect_category_id" value="ottoman"/);
  assert.match(html, /Add subcategory to Ottoman/);
  assert.match(html, /Phone Booth/);
  assert.equal((html.match(/>0 subs</g) ?? []).length, 2);
});

const brandId = "2a95caab-4222-4123-afe8-65ccf8ec7329";
const mainId = "b3455d18-e517-4610-a058-0432655683a3";
const message = "Category updated. Space & punctuation?";

test("category redirects preserve valid ids and the encoded message on the Brands path", () => {
  const form = new FormData();
  form.set("brand_id", brandId);
  form.set("redirect_category_id", mainId);
  const url = new URL(brandCategoryRedirect(form, message), "https://example.test");
  assert.equal(url.pathname, "/products/brands");
  assert.deepEqual(Object.fromEntries(url.searchParams), { brand: brandId, category: mainId, message });
  form.delete("redirect_category_id");
  assert.equal(new URL(brandCategoryRedirect(form, message), url).searchParams.get("brand"), brandId);
});

test("category redirects drop empty, invalid and non-string ids and never accept a target path", () => {
  for (const invalid of ["", "not-a-uuid", `${mainId}\n`, "/products", "//external.test", "https://external.test", new Blob([mainId])]) {
    const form = new FormData();
    form.set("brand_id", invalid);
    form.set("redirect_category_id", invalid);
    form.set("returnTo", "https://external.test");
    assert.equal(brandCategoryRedirect(form, message), `/products/brands?message=${encodeURIComponent(message)}`);
    assert.equal(brandCategoryRedirect(form, message, true), `/products/brands?${new URLSearchParams({ status: "archive", message })}`);
  }
  const form = new FormData();
  form.set("brand_id", brandId);
  form.set("redirect_category_id", "?brand=other");
  const url = new URL(brandCategoryRedirect(form, message, true), "https://example.test");
  assert.equal(url.origin, "https://example.test");
  assert.deepEqual(Object.fromEntries(url.searchParams), { status: "archive", brand: brandId, message });
  form.set("brand_id", "//external.test");
  form.set("redirect_category_id", mainId);
  assert.deepEqual(Object.fromEntries(new URL(brandCategoryRedirect(form, message), url).searchParams), { category: mainId, message });
});

function source(path: string) {
  return readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
}

test("the inline update form submits the existing description and the Brands page omits the hero picker", () => {
  const component = source("../../components/products/brand-category-tree.tsx");
  const editForm = component.match(/<form action=\{updateAction\}[\s\S]*?<\/form>/)?.[0];
  assert.ok(editForm);
  assert.match(editForm, /<input type="hidden" name="description" value=\{category\.description \?\? ""\} \/>/);
  const page = source("../../app/products/brands/page.tsx");
  assert.match(page, /<BrandCategoryTree\b/);
  assert.doesNotMatch(`${page}\n${component}`, /Choose hero image|CategoryHeroPicker|HeroPickerFor|hero_template_id/);
});

test("the actions source matches the approved base except for category redirect calls", () => {
  const actions = source("../../app/products/brands/actions.ts");
  const original = actions
    .replace('import { brandCategoryRedirect } from "@/lib/products/brand-category-redirect";\n', "")
    .replace(/redirect\(brandCategoryRedirect\(formData, ("[^"]+"), true\)\);/g, "redirectToBrands($1, { status: \"archive\" });")
    .replace(/redirect\(brandCategoryRedirect\(formData, ("[^"]+")\)\);/g, "redirectWithMessage($1);")
    .replace('redirectToBrands("This category has subcategories or product templates. Keep it archived.", { status: "archive" });',
      'redirectToBrands("This category has subcategories or product templates. Keep it archived.", {\n      status: "archive",\n    });');
  assert.notEqual(original, actions);
  assert.equal(createHash("sha256").update(original).digest("hex"), "f701664a7529b325a21180223bce42cc2cf3ceaa93391884dbde29d4a387a603");
});
