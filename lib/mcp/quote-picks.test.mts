import assert from "node:assert/strict";
import test from "node:test";
import { fromPrice, linkedRecipeSelections, modularBuild, priceBands, priceColumnId, quotePicksLink, screenIncluded } from "./quote-picks";

test("price bands split a list into thirds; short lists are mid", () => {
  assert.deepEqual(priceBands([100, 200, 300, 400, 500, 600, null]), ["entry", "entry", "mid", "mid", "premium", "premium", null]);
  assert.deepEqual(priceBands([100, 900]), ["mid", "mid"]);
  assert.deepEqual(priceBands([null]), [null]);
});

test("the from-price is the lowest main price, accessories left out", () => {
  const template = {
    id: "526c146e-af4a-4040-a102-e6fbf688e67d", brand_id: "b", template_name: "Chair", pricing_version: 1, currency: "USD", default_unit_price: 0,
    variant_pricing: [{ id: "g1", is_active: true, sort_order: 0, group_name: "Chairs", pricing_type: "base_model_group", items: [
      { id: "r1", price: 30, currency: "USD", dimension: "mm", sort_order: 0, is_active: true, display_name: "High back", variant_name: "High back" },
      { id: "r2", price: 19, currency: "USD", dimension: "mm", sort_order: 1, is_active: true, display_name: "Low back", variant_name: "Low back" },
    ] }],
    category_pricing: [], desking_size_pricing: [],
    accessory_pricing: [{ id: "a1", is_active: true, group_name: "Extras", items: [{ id: "x1", price: 2, currency: "USD", is_active: true, item_name: "Cap" }] }],
  };
  assert.deepEqual(fromPrice(template), { currency: "USD", amount: 19 });
  assert.equal(fromPrice({ id: "x", brand_id: "b", template_name: "Empty", pricing_version: 1, currency: "AED" }), null);
});

test("a grade can be given by its label or its id", () => {
  const pricing = [{ id: "m", price_columns: [{ id: "grade-a", label: "Grade A" }] }];
  assert.equal(priceColumnId(pricing, "Grade A"), "grade-a");
  assert.equal(priceColumnId(pricing, "grade-a"), "grade-a");
  assert.equal(priceColumnId(pricing, "Cat B"), "Cat B");
});

test("a product built from parts is marked", () => {
  assert.equal(modularBuild([{ id: "g", pricing_type: "modular_group", is_active: true, items: [] }]), true);
  assert.equal(modularBuild([{ id: "g", items: [] }]), false);
});

test("screen included is read from the chosen row's words", () => {
  assert.equal(screenIncluded(["Includes fabric screen panels, 350 mm high"]), "yes");
  assert.equal(screenIncluded(["Flip-up cover with wire box. No screen."]), "no");
  assert.equal(screenIncluded(["Bench with loop legs"]), "unknown");
});

test("linked choices become gallery recipe selections", () => {
  assert.deepEqual(linkedRecipeSelections([{ link_id: "l1", qty: 6, category_row_id: "r1", price_column: "cat-b" }, { link_id: "l2", qty: 0 }]), {
    "l1:l1-default": { category_id: "r1", fabric_category: "cat-b", instance_quantity: 6, accessory_quantities: {} },
  });
});

test("the picks link opens the builder when a quotation was chosen", () => {
  assert.equal(quotePicksLink("d1", "q1"), "https://erp.noaoffices.com/quotations/q1/local-builder?claude_picks=d1");
  assert.equal(quotePicksLink("d1"), "https://erp.noaoffices.com/quotations/claude-picks/d1");
});

test("a fabric finish must match the priced grade; non-grade finishes are not checked", async () => {
  const { gradeKey, gradeMismatch, priceColumnsOf } = await import("./finishes.ts");
  assert.equal(gradeKey("Grade A"), "a");
  assert.equal(gradeKey("CAT B"), "b");
  assert.equal(gradeKey("SG 2"), "sg2");
  const columns = priceColumnsOf([{ price_columns: [{ id: "grade-a", label: "Grade A" }, { id: "grade-a-plus", label: "Grade A+" }] }]);
  assert.equal(gradeMismatch("A", columns, "grade-a"), null);
  assert.equal(gradeMismatch("A+", columns, "grade-a"), "Grade A+");
  assert.equal(gradeMismatch("Melamine", columns, "grade-a"), null, "a grade that is no price column is not checked");
  assert.equal(gradeMismatch("A", columns, undefined), null, "no price column chosen");
  assert.equal(gradeMismatch("SG 2", [{ id: "sg2", label: "SG2" }, { id: "sg3", label: "SG3" }], "sg3"), "SG2");
});
