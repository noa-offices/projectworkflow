import assert from "node:assert/strict";
import test from "node:test";
import { brandCheckApplyPlan, buildBrandPriceCheckProducts, type BrandCheckLiveProduct } from "./brand-price-check-draft";

const line = (key: string, price: number | null, column = "GRADE A") => ({ key, code: key, label: column, price, currency: "USD", rowName: "Sofa - W1000", columnName: column });
const live = new Map<string, BrandCheckLiveProduct>([
  ["t1", { templateId: "t1", name: "Accordion", pricingVersion: "4", lines: [line("a", 289), line("b", 316, "GRADE A+")] }],
  ["t2", { templateId: "t2", name: "Aden", pricingVersion: "2", lines: [line("c", 100)] }],
]);

test("findings are checked against the live lines; unchanged prices are not changes", () => {
  const { products, problems } = buildBrandPriceCheckProducts([
    { template_id: "t1", result: "changed", changes: [{ line_key: "a", new_price: 299 }, { line_key: "b", new_price: 316 }] },
    { template_id: "t2", result: "changed", changes: [{ line_key: "c", new_price: 100 }] },
    { template_id: "nope", result: "matches" },
  ], live);
  assert.deepEqual(problems, ["nope: not an active product of this brand."]);
  assert.equal(products[0].result, "changed");
  assert.deepEqual(products[0].changes.map((change) => [change.key, change.oldPrice, change.newPrice]), [["a", 289, 299]]);
  assert.equal(products[1].result, "matches");
  assert.deepEqual(products[0].seen, { a: 289, b: 316 });
});

test("the button saves only untouched products, and a second press only marks", () => {
  const { products } = buildBrandPriceCheckProducts([{ template_id: "t1", result: "changed", changes: [{ line_key: "a", new_price: 299 }] }], live);
  const product = products[0];
  assert.deepEqual(brandCheckApplyPlan(product, [line("a", 289), line("b", 316)]), { action: "save_and_mark", changes: [{ key: "a", newPrice: 299 }] });
  assert.deepEqual(brandCheckApplyPlan(product, [line("a", 299), line("b", 316)]), { action: "mark_only" });
  assert.equal(brandCheckApplyPlan(product, [line("a", 289), line("b", 320)]).action, "stop");
  assert.equal(brandCheckApplyPlan(product, [line("a", 289)]).action, "stop");
});
