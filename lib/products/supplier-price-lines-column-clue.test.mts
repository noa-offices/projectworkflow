import assert from "node:assert/strict";
import test from "node:test";
import type { PriceTarget, SourceIdentity } from "./supplier-price-contracts";
import { matchSupplierPrices } from "./supplier-price-matching";
import { buildPriceLines, notInProductLines } from "./supplier-price-lines";

// Galassia 102 131: one sled-base row priced in CAT A to CAT C; its note says "on a chromed tubular sled frame" (the word "a").
const prices: Record<string, number> = { A: 464, B: 480, C: 495 };
const cell = (tier: string): PriceTarget => ({ key: JSON.stringify(["T1", "category_pricing", "mt", "c131", "prices", `cat-${tier.toLowerCase()}`]), template_id: "T1", template_name: "Galassia", brand_id: "b",
  architecture: "category_pricing", group_id: "mt", row_id: "c131", column_id: `cat-${tier.toLowerCase()}`, dimension: `cat_${tier.toLowerCase()}`, price_field: "unit_price", physical_field: "prices",
  code: "102131", raw_code: "102 131", price: prices[tier], currency: "EUR", pricing_version: "3", label: "Meeting Chair, Sled Base", dimension_label: `CAT ${tier}` });
const source = (tier: string) => ({ key: `s:${tier}`, code: "102131", price_field: "unit_price", dimension: tier, raw_dimension: tier, finishes: [], price: prices[tier], currency: "EUR", row_keys: [], issues: [] }) as SourceIdentity;

test("sled row: every tier is suggested its own price column, none is hidden as not in this product", () => {
  const targets = ["A", "B", "C"].map(cell);
  const notes = new Map(targets.map((target) => [target.key, "Meeting chair with upholstered seat and backrest on a chromed tubular sled frame."]));
  const lines = buildPriceLines(matchSupplierPrices(["A", "B", "C"].map(source), targets, []), "T1", [], { rowNotes: notes }).lines;
  assert.equal(notInProductLines(lines).length, 0);
  for (const [index, tier] of ["A", "B", "C"].entries()) {
    const line = lines.find((item) => item.link?.tierLabel === tier)!;
    assert.deepEqual(line.link!.suggestion, { targetKey: targets[index].key, reason: "column" });
  }
});
