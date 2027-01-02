import assert from "node:assert/strict";
import test from "node:test";
import { buildRecipe, type SavedSetupPlainState } from "../saved-setups/recipe";
import { priceRecipe, type GalleryPriceTemplate } from "./gallery-price";

const id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbc1";
const template: GalleryPriceTemplate = { id, template_name: "Desk", currency: "EUR", default_unit_price: 0, is_active: true, lifecycle_status: "active" };
const saved = (state: Partial<SavedSetupPlainState> = {}) => buildRecipe({ templateId: id, ...state }).recipe;
const eur = (amount: number) => ({ status: "priced", sourceTotals: [{ currency: "EUR", amount }] });
const model = [{ id: "g", pricing_type: "base_model_group", group_name: "Base / Model", is_active: true, sort_order: 0, items: [
  { id: "b160", variant_name: "Basic Desk W160", price: 874, is_active: true, sort_order: 0 },
] }];
const screens = [{ id: "screens", group_name: "Screens", is_active: true, sort_order: 0,
  price_categories: [{ id: "B", label: "B" }, { id: "C", label: "C" }],
  items: [{ id: "s425", item_name: "Fabric Screen W160", price: null, prices: { B: 165, C: 177 }, is_active: true, sort_order: 0 }] }];

test("UP: an unticked accessory priced only by category does not block the line (EUR 874)", () => {
  assert.deepEqual(priceRecipe({ ...template, variant_pricing: model, accessory_pricing: screens }, saved({ variantRowId: "b160" })), eur(874));
});

test("UP: a ticked category accessory is priced (874 + 165, first category)", () => {
  assert.deepEqual(priceRecipe({ ...template, variant_pricing: model, accessory_pricing: screens },
    saved({ variantRowId: "b160", pricingAccessoryQuantities: { s425: 1 } })), eur(1039));
});

const matrix = [{ id: "tables", group_name: "Tables", is_active: true, sort_order: 0, price_categories: ["painted", "chrome"],
  items: [{ id: "t514", variant_name: "Table", prices: { painted: 1000, chrome: 1400 }, is_active: true, sort_order: 0 }] }];
const legs = [{ id: "legs", group_name: "Central legs", is_active: true, sort_order: 0,
  price_categories: [{ id: "painted", label: "Painted legs" }, { id: "chrome", label: "Chromed legs" }],
  items: [{ id: "l585", item_name: "Central Leg D160", price: null, prices: { painted: 240, chrome: 577 }, is_active: true, sort_order: 0 }] }];

test("I Meet: an accessory follows the Price Matrix column (chrome leg EUR 577, not painted 240)", () => {
  const product = { ...template, category_pricing: matrix, accessory_pricing: legs };
  assert.deepEqual(priceRecipe(product, saved({ categoryGroupId: "tables", categoryRowId: "t514", fabricCategory: "chrome" })), eur(1400));
  assert.deepEqual(priceRecipe(product, saved({ categoryGroupId: "tables", categoryRowId: "t514", fabricCategory: "chrome", pricingAccessoryQuantities: { l585: 1 } })), eur(1977));
  assert.deepEqual(priceRecipe(product, saved({ categoryGroupId: "tables", categoryRowId: "t514", fabricCategory: "painted", pricingAccessoryQuantities: { l585: 1 } })), eur(1240));
});

test("F03 Bench: a chosen Price Matrix row is quoted even with a Base / Model section (all rows off or not)", () => {
  const benchMatrix = [{ id: "bench", group_name: "Bench", is_active: true, sort_order: 1, price_categories: ["Cat A"],
    items: [{ id: "f03", variant_name: "F03 3 seats", prices: { "Cat A": 900 }, is_active: true, sort_order: 0 }] }];
  const base = (active: boolean) => [{ id: "bm", pricing_type: "base_model_group", group_name: "Base / Model", is_active: true, sort_order: 0,
    items: [{ id: "m1", variant_name: "Model", price: 500, is_active: active, sort_order: 0 }] }];
  for (const active of [true, false]) {
    assert.deepEqual(priceRecipe({ ...template, variant_pricing: base(active), category_pricing: benchMatrix },
      saved({ categoryGroupId: "bench", categoryRowId: "f03", fabricCategory: "Cat A" })), eur(900), `rows active: ${active}`);
  }
});
