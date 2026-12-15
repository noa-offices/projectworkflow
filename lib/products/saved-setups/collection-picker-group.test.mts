import assert from "node:assert/strict";
import test from "node:test";
import { filterConfigured, groupByBrandProduct, showMoreSlice, sortSetups } from "./collection-view";

const first = { id: "oak", brandName: "Acme", productName: "Every", setupName: "Every Oak", createdAt: "2026-12-02", lastUsedAt: "2026-12-10", useCount: 2 };
const second = { id: "walnut", brandName: "Acme", productName: "Every", setupName: "Every Walnut", createdAt: "2026-12-03", lastUsedAt: "2026-12-08", useCount: 3 };

test("My Collection keeps its brand/product key and the chosen setup sort", () => {
  const otherBrand = { ...second, id: "other-brand", brandName: "Zen" };
  const otherProduct = { ...second, id: "other-product", productName: "Jera" };
  const entries = [second, otherBrand, otherProduct, first];
  const recent = groupByBrandProduct(sortSetups(entries, "recent"));
  assert.deepEqual(recent.map(({ products }) => products.map(({ setups }) => setups)), [
    [[first, second], [otherProduct]], [[otherBrand]],
  ]);
  const newest = groupByBrandProduct(sortSetups(entries, "newest"));
  assert.deepEqual(newest[0].products[0].setups, [second, first]);
});

test("My Collection uses the current filter and extends the visible product group on Show more", () => {
  const other = { ...first, id: "other", brandName: "Zen" };
  const filtered = filterConfigured([first, second, other], { brand: "Acme", product: "Every", query: "Every" });
  const [{ products: [product] }] = groupByBrandProduct(sortSetups(filtered, "recent"));
  const initial = showMoreSlice(product.setups, 1);
  const expanded = showMoreSlice(product.setups, 2);
  assert.equal(initial.visible[0], first);
  assert.equal(initial.remaining, 1);
  assert.deepEqual(expanded, { visible: [first, second], remaining: 0 });
});
