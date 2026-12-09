import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { accessoryItemPrice, accessoryPriceLines, resolveAccessoryCategory } from "./accessory-rule-setup";
import { activeAccessoryRows, priceConfiguration } from "./configuration-price";

const item = { id: "cushion", price: 5, prices: { first: 10, middle: 20, third: 30 } };
const group = {
  id: "extras",
  group_name: "Extras",
  price_categories: [
    { id: "first", label: "Standard" },
    { id: "middle", label: "  Premium " },
    { id: "third", label: "Luxury" },
  ],
  items: [item],
};

test("matches available labels before ids and gives a valid manual choice priority", () => {
  assert.equal(resolveAccessoryCategory(group, item, undefined, " premium "), "middle");
  assert.equal(resolveAccessoryCategory(group, item, undefined, "third"), "third");
  assert.equal(resolveAccessoryCategory(group, item, undefined, { id: "first", label: "Premium" }), "middle");
  assert.equal(resolveAccessoryCategory(group, item, "first", "Premium"), "first");
});

test("skips null, missing and blocked prices and preserves the old fallback", () => {
  const limited = { ...item, prices: { first: null, third: 30 }, unavailable_price_categories: ["third"] };
  for (const id of ["first", "middle", "third"]) {
    assert.equal(resolveAccessoryCategory(group, limited, id, id), undefined);
  }
  const blocked = { ...item, unavailable_price_categories: ["middle"] };
  assert.equal(resolveAccessoryCategory(group, blocked, "middle", "Luxury"), "third");
  assert.equal(resolveAccessoryCategory(group, item, undefined, "Unknown"), undefined);
  const lines = (manual?: string, main?: string) => accessoryPriceLines([group], { cushion: 1 }, () => manual, main);
  assert.equal(lines(undefined, "Unknown")[0].unitPrice, 10);
  assert.deepEqual(lines(undefined, "Unknown"), lines());
  for (const manual of [undefined, "middle", "invalid"]) {
    const expected = accessoryItemPrice(group, item, manual);
    assert.deepEqual(lines(manual).map(({ selectedCategory, unitPrice }) => ({ selectedCategory, unitPrice })),
      [{ selectedCategory: expected.selectedCategory, unitPrice: expected.unitPrice }]);
  }
});

test("quotation pricing follows the matrix until overridden and carries the resolved category", () => {
  const quote = (category: string, manual?: string) => priceConfiguration({
    template: { id: "riva", brand_id: "brand", template_name: "Riva", currency: "EUR", default_unit_price: 0 },
    configuration: {
      selectedCategoryRow: { id: "matrix-row", prices: { "matrix-premium": 100, "matrix-luxury": 100 } },
      selectedFabricCategory: `matrix-${category.toLowerCase()}`,
      selectedFabricCategoryLabel: category,
      modularInUse: false,
      modularItems: [],
      usesWorkstationFlow: false,
      accessoryConfiguration: { activeQuantities: { cushion: 1 }, groups: [] },
      selectedAccessoryCategories: { "riva:extras:cushion": manual },
    },
    context: { accessoryGroups: activeAccessoryRows([group]) },
  });
  for (const [main, manual, expectedId, expectedPrice] of [
    ["Premium", undefined, "middle", 20],
    ["Luxury", undefined, "third", 30],
    ["Premium", "first", "first", 10],
    ["Luxury", "first", "first", 10],
  ] as const) {
    const [line] = quote(main, manual).lines.selectedPricingAccessories;
    assert.equal(line.unitPrice, expectedPrice);
    assert.equal(line.selectedCategory?.id, expectedId);
    assert.equal(`${line.accessory.id}:${line.selectedCategory?.id}`, `cushion:${expectedId}`);
  }
  const selector = readFileSync(new URL("../../components/quotations/product-library-selector.tsx", import.meta.url), "utf8");
  assert.match(selector, /selectedPricingAccessories\.map\(\(line\) => \(\s*<Fragment[^\n]+\n[^\n]+\n[^\n]+name="accessory_pricing_category" value=\{\`\$\{line\.accessory\.id \?\? ""\}:\$\{line\.selectedCategory\.id\}\`\}/);
  assert.match(selector, /selected_category_id: line\.selectedCategory\?\.id \?\? null/);
});
