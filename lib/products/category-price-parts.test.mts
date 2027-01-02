import assert from "node:assert/strict";
import test from "node:test";
import { brandPriceTargets } from "./supplier-price-targets";
import { matchSupplierPrices } from "./supplier-price-matching";
import type { SourceIdentity } from "./supplier-price-contracts";

// Trailer module: seat 1SK F20 + backrest 1SK F21, priced per fabric category.
const template = { id: "00000000-0000-4000-8000-000000000001", template_name: "Trailer", brand_id: "b", currency: "EUR", pricing_version: 1,
  category_pricing: [{ id: "mods", group_name: "Modules", is_active: true, price_categories: ["cat-b", "cat-c"], price_columns: [{ id: "cat-b", label: "CAT B", dimension_code: "cat_b" }, { id: "cat-c", label: "CAT C", dimension_code: "cat_c" }],
    items: [{ id: "f20", variant_name: "Seat with backrest", prices: { "cat-b": 900, "cat-c": 950 }, price_components: [{ code: "1SK F20", quantity: 1 }, { code: "1SK F21", quantity: 1 }], is_active: true }] }] };
const source = (code: string, tier: string, price: number) => ({ key: `${code}:${tier}`, code, price_field: "unit_price", dimension: tier, raw_dimension: tier, finishes: [], price, currency: "EUR", row_keys: [], issues: [] }) as SourceIdentity;

test("parts on a category row: each category cell is compared with the sum of its parts in that tier", () => {
  const targets = brandPriceTargets([template as never]);
  assert.equal(targets.length, 2);
  assert.ok(targets.every((target) => target.components?.length === 2));
  const matches = matchSupplierPrices([source("1SKF20", "B", 600), source("1SKF21", "B", 300), source("1SKF20", "C", 630), source("1SKF21", "C", 330)], targets);
  const byCell = Object.fromEntries(matches.filter((match) => match.key.startsWith("parts:")).map((match) => [match.targets[0].column_id, [match.classification, match.source?.price]]));
  assert.deepEqual(byCell, { "cat-b": ["unchanged", 900], "cat-c": ["increased", 960] });
});
