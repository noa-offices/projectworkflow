import assert from "node:assert/strict";
import test from "node:test";
import { buildLinkedFamilyOptions } from "./linked-family-options.js";

const parent = { id: "parent", brand_id: "main" };
const brands = new Map([["main", "Main Brand"], ["z", "Zenith"], ["a", "Acme"]]);
const categories = new Map([["screens", "Screens"]]);

function template(id: string, brandId: string, name: string, code: string | null = null, subCategoryId: string | null = null) {
  return { id, brand_id: brandId, template_name: name, template_code: code, sub_category_id: subCategoryId };
}

test("lists main-brand templates by name and excludes the parent", () => {
  const options = buildLinkedFamilyOptions(parent, [
    template("zulu", "main", "Zulu"),
    template("parent", "main", "Parent"),
    template("acme", "a", "Acme product"),
    template("alpha", "main", "Alpha"),
  ], brands, categories);

  assert.equal(options.mainBrandName, "Main Brand");
  assert.deepEqual(options.mainOptions, [
    { id: "alpha", label: "Alpha" },
    { id: "zulu", label: "Zulu" },
  ]);
});

test("groups other brands by name and sorts the templates inside each brand", () => {
  const options = buildLinkedFamilyOptions(parent, [
    template("z", "z", "Alpha"),
    template("b", "a", "Beta"),
    template("a", "a", "Apex"),
  ], brands, categories);

  assert.deepEqual(options.otherBrands, [
    { brandId: "a", brandName: "Acme", options: [{ id: "a", label: "Apex" }, { id: "b", label: "Beta" }] },
    { brandId: "z", brandName: "Zenith", options: [{ id: "z", label: "Alpha" }] },
  ]);
});

test("supplies other-brand choices when the parent has no same-brand alternatives", () => {
  const options = buildLinkedFamilyOptions(parent, [
    template("parent", "main", "Parent"),
    template("a", "a", "Apex"),
  ], brands, categories);

  assert.deepEqual(options.mainOptions, []);
  assert.deepEqual(options.otherBrands[0]?.options, [{ id: "a", label: "Apex" }]);
});

test("uses subcategory hints and appends codes when labels would still match", () => {
  const options = buildLinkedFamilyOptions(parent, [
    template("one", "main", "Jera", "JR-1", "screens"),
    template("two", "main", "Jera", "JR-2", "screens"),
    template("three", "main", "Jera", "JR-3", "missing"),
    template("four", "main", "Monolith", "MON", "screens"),
  ], brands, categories);

  assert.deepEqual(options.mainOptions, [
    { id: "one", label: "Jera (Screens) - JR-1" },
    { id: "two", label: "Jera (Screens) - JR-2" },
    { id: "three", label: "Jera - JR-3" },
    { id: "four", label: "Monolith (Screens)" },
  ]);
});
