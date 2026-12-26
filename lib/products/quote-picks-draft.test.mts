import assert from "node:assert/strict";
import test from "node:test";
import { addProductFormFields, groupOfRow, parseQuotePicksPayload, quotePicksSummary, redirectMessage } from "./quote-picks-draft";

test("a pick becomes the fields of the app's add product form", () => {
  const fields = addProductFormFields({ template_id: "t1", name: "Chair", qty: 4, category_row_id: "r1", price_column: "grade-a", accessory_quantities: { a1: 2, a2: 0 } },
    { quotationId: "q1", sectionId: "s1", categoryGroupId: "g1", defaultComponentIds: ["c1"] });
  assert.deepEqual(fields, [["quotation_id", "q1"], ["section_id", "s1"], ["template_id", "t1"], ["category_pricing_row_id", "r1"], ["category_pricing_group_id", "g1"], ["category_pricing_category", "grade-a"], ["accessory_pricing_qty", "a1:2"], ["selected_component_id", "c1"]]);
});

test("helpers read groups, payloads and redirect messages", () => {
  assert.equal(groupOfRow([{ id: "g1", items: [{ id: "r1" }] }], "r1"), "g1");
  assert.equal(groupOfRow([{ id: "g1", items: [] }], "r1"), null);
  assert.equal(parseQuotePicksPayload({ title: "T", sections: [{ title: "A", items: [] }] })?.title, "T");
  assert.equal(parseQuotePicksPayload({ title: "T" }), null);
  assert.deepEqual(redirectMessage({ digest: "NEXT_REDIRECT;replace;/quotations/q1?message=Product%20added%20to%20quotation.;307;" }), { url: "/quotations/q1?message=Product%20added%20to%20quotation.", message: "Product added to quotation." });
  assert.equal(redirectMessage(new Error("x")), null);
});

test("a build of parts sends each part with its group", () => {
  const fields = addProductFormFields({ template_id: "t1", name: "Bench", qty: 1, modular_quantities: { s1: 1, i1: 2, x: 0 } },
    { quotationId: "q1", sectionId: "s1", modularGroupOf: (id) => (id === "s1" || id === "i1" ? "g1" : null), defaultComponentIds: [] });
  assert.deepEqual(fields.filter(([key]) => key === "modular_item_selection"), [["modular_item_selection", "g1:s1:1"], ["modular_item_selection", "g1:i1:2"]]);
});

test("linked products go into the same line", () => {
  const fields = addProductFormFields({ template_id: "t1", name: "Bench", qty: 1, linked: [{ link_id: "l1", qty: 6, category_row_id: "r1", price_column: "cat-b" }] },
    { quotationId: "q1", sectionId: "s1", defaultComponentIds: [] });
  const linked = fields.filter(([key]) => key === "linked_product_selection").map(([, value]) => JSON.parse(value));
  assert.deepEqual(linked, [{ linkId: "l1", instanceId: "l1-default", qty: 6, categoryRowId: "r1", category: "cat-b", variantRowId: "", label: "" }]);
});

test("the builder notice says how many were added and what to add by hand", () => {
  assert.equal(quotePicksSummary({ added: 5, problems: [] }, []), "Claude's picks: 5 products added.");
  assert.equal(quotePicksSummary({ added: 1, problems: [{ name: "Juno", reason: "Could not be added." }] }, ["Pedestal × 6"]), "Claude's picks: 1 product added. Add by hand: Juno (Could not be added.); Pedestal × 6.");
});

test("picked finishes become the same finish fields the Product Library sends", async () => {
  const { finishFormFields } = await import("./quote-picks-draft");
  const fields = finishFormFields([
    { link_id: "link-1", material_id: "mat-1", material_group_id: "grp-1", brand_name: "COLAN", group_label: "Fabric Finishes", group_sort_order: 0, material_category: "A", code: "02", name: "Fontaine", description: "", image_url: "product-images:brand-materials/x.webp", show_in_specification: true, show_in_quotation: false },
    { link_id: "link-2", material_id: "mat-2", material_group_id: "grp-2", brand_name: "COLAN", group_label: "Metal Finishes", group_sort_order: null, material_category: "", code: "", name: "Black", description: "", image_url: "", show_in_specification: true, show_in_quotation: true },
  ]);
  const all = (key: string) => fields.filter(([name]) => name === key).map(([, value]) => value);
  assert.deepEqual(all("finish_brand_material_id[]"), ["mat-1", "mat-2"]);
  assert.deepEqual(all("finish_product_template_material_group_id[]"), ["link-1", "link-2"]);
  assert.deepEqual(all("finish_source_scope[]"), ["linked", "linked"]);
  assert.deepEqual(all("finish_image_url[]"), ["product-images:brand-materials/x.webp", ""]);
  assert.deepEqual(all("finish_group_sort_order[]"), ["0", ""]);
  // Every array has one entry per finish, so the add action reads them by index.
  for (const key of ["finish_id[]", "finish_group_label[]", "finish_code[]", "finish_name[]", "finish_material_category[]", "finish_sort_order[]"]) assert.equal(all(key).length, 2, key);
  assert.deepEqual(all("finish_show_in_specification_0"), ["on"]);
  assert.deepEqual(all("finish_show_in_quotation_0"), []);
  assert.deepEqual(all("finish_show_in_quotation_1"), ["on"]);
});

test("a main section with products becomes a section of its own; an empty main stays a header", async () => {
  const { pickSectionPlacement, spread } = await import("./quote-picks-draft");
  assert.equal(pickSectionPlacement({ kind: "main", items: [{}] }), "standalone");
  assert.equal(pickSectionPlacement({ kind: "main", items: [] }), "main");
  assert.equal(pickSectionPlacement({ kind: "sub", items: [{}] }), "sub");
  assert.deepEqual(spread(4, 4), [1, 1, 1, 1]);
  assert.deepEqual(spread(3, 4), [1, 1, 1, 0]);
  assert.deepEqual(spread(6, 4), [2, 2, 1, 1]);
});

test("4 linked screens with brackets go in as 4 screens of 1 when the link allows several", () => {
  const pick = { template_id: "t", name: "Oxi_L", qty: 1, linked: [{ link_id: "L", qty: 4, category_row_id: "r", price_column: "cat-b", accessory_quantities: { stirrup: 4 } }] };
  const base = { quotationId: "q", sectionId: "s", defaultComponentIds: [] };
  const selections = (fields: Array<[string, string]>) => fields.filter(([key]) => key === "linked_product_selection").map(([, value]) => JSON.parse(value));
  const accessories = (fields: Array<[string, string]>) => fields.filter(([key]) => key === "linked_product_accessory_qty").map(([, value]) => JSON.parse(value));
  const split = addProductFormFields(pick, { ...base, multipleLinkIds: new Set(["L"]) });
  assert.deepEqual(selections(split).map((row) => row.qty), [1, 1, 1, 1]);
  assert.equal(new Set(selections(split).map((row) => row.instanceId)).size, 4);
  assert.deepEqual(accessories(split).map((row) => row.qty), [1, 1, 1, 1]);
  assert.deepEqual(accessories(split).map((row) => row.instanceId), selections(split).map((row) => row.instanceId));
  const kept = addProductFormFields(pick, base);
  assert.deepEqual(selections(kept).map((row) => row.qty), [4], "a link that allows one instance is left as it was");
  const noAccessory = addProductFormFields({ ...pick, linked: [{ link_id: "L", qty: 4, category_row_id: "r" }] }, { ...base, multipleLinkIds: new Set(["L"]) });
  assert.deepEqual(selections(noAccessory).map((row) => row.qty), [4], "without accessories one line of 4 is fine");
});

import { pickConfigurationRecipeField } from "./quote-picks-draft";
import { recipeFromLine } from "./saved-setups/line-recipe";

test("Claude's picks carry the configuration recipe, so the builder offers Reconfigure", () => {
  const templateId = "7b0e7f62-1c1f-4d8e-9d55-2a3c7f1a9b01";
  const pick = { template_id: templateId, name: "Oxi_L", qty: 1, modular_quantities: { starter: 1, middle: 3 }, accessory_quantities: { tray: 4 },
    linked: [{ link_id: "screen-link", qty: 4, variant_row_id: "melamine", accessory_quantities: { bracket: 4 } }] };
  const fields = pickConfigurationRecipeField(pick, { multipleLinkIds: new Set(["screen-link"]) });
  assert.equal(fields.length, 1);
  assert.equal(fields[0][0], "configuration_recipe");
  const recipe = JSON.parse(fields[0][1]);
  assert.equal(recipe.recipe.template_id, templateId);
  assert.deepEqual(recipe.recipe.selections.modular_quantities, { starter: 1, middle: 3 });
  const line = { item_type: "product", source_template_id: templateId, source_component_data: { configuration_recipe: recipe }, specification_snapshot: "x", item_name_snapshot: "Oxi_L" };
  assert.equal(recipeFromLine(line).ok, true);
});

test("variant picks keep their row and group in the recipe", () => {
  const templateId = "7b0e7f62-1c1f-4d8e-9d55-2a3c7f1a9b02";
  const fields = pickConfigurationRecipeField({ template_id: templateId, name: "Revolve", qty: 8, variant_row_id: "revolve" }, { variantGroupId: "chairs" });
  const recipe = JSON.parse(fields[0][1]);
  assert.equal(recipe.recipe.selections.variant_row_id, "revolve");
  assert.equal(recipe.recipe.selections.variant_group_id, "chairs");
});
