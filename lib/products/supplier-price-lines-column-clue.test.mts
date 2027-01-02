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

test("window: a supplier line linked to another product lists this product's rows as unclear, not left out", () => {
  const mine = { ...cell("A"), key: JSON.stringify(["T2", "category_pricing", "d", "e001", "prices", "painted"]), template_id: "T2", template_name: "Executive Desk", code: "173001", raw_code: "173 001", dimension: "painted", dimension_label: "Painted" };
  const old = { ...cell("A"), key: JSON.stringify(["T0", "variant_pricing", "exw", "e001", "price", ""]), template_id: "T0", template_name: "5th Element", code: "173001", raw_code: "173 001", dimension: "", dimension_label: undefined, physical_field: "price", column_id: "" };
  const supplier = { ...source("A"), code: "173001", dimension: "", raw_dimension: "", price: 536 };
  const binding = { id: "b1", brand_id: "b", code: "173001", price_field: "unit_price", source_dimension: "", kind: "alias", confirmed: true, target_keys: [old.key] } as never;
  const matches = matchSupplierPrices([supplier], [mine, old], [], [binding], undefined, "T2");
  const lines = buildPriceLines(matches, "T2", [binding]).lines;
  assert.equal(lines.length, 1);
  assert.equal(lines[0].state, "ambiguous");
  assert.match(lines[0].matchHint!, /linked to 5th Element/);
  // Brand-wide matching (no opened product) is unchanged.
  assert.deepEqual(matchSupplierPrices([supplier], [mine, old], [], [binding])[0].targets.map((t) => t.key), [old.key]);
});

test("window: a line linked to another product offers one shared link over both products' rows of the same column", () => {
  const star = { ...cell("B"), key: JSON.stringify(["S", "category_pricing", "sl", "s690", "prices", "cat-b"]), template_id: "S", template_name: "Star", code: "101690", raw_code: "101 690", price: 480 };
  const sistema = { ...cell("B"), key: JSON.stringify(["T1", "category_pricing", "sl", "s690", "prices", "cat-b"]), code: "101690", raw_code: "101 690", price: 480 };
  const other = { ...cell("C"), key: JSON.stringify(["T1", "category_pricing", "sl", "s690", "prices", "cat-c"]), code: "101690", raw_code: "101 690", price: 495 };
  const supplier = { ...source("B"), code: "101690", price: 480 };
  const binding = { id: "b1", brand_id: "b", code: "101690", price_field: "unit_price", source_dimension: "B", kind: "alias", confirmed: true, target_keys: [star.key] } as never;
  const lines = buildPriceLines(matchSupplierPrices([supplier], [star, sistema, other], [], [binding], undefined, "T1"), "T1", [binding]).lines;
  const line = lines.find((item) => item.key.endsWith(sistema.key))!;
  assert.deepEqual(line.shared!.targets.map((target) => target.key), [star.key, sistema.key]);
  assert.equal(lines.find((item) => item.key.endsWith(other.key))!.shared, undefined);
});

test("window: a link whose rows are all gone (archived product) is free, so the opened product can link the line", () => {
  const mine = { ...cell("A"), template_id: "T1" };
  const binding = { id: "b1", brand_id: "b", code: "102131", price_field: "unit_price", source_dimension: "A", kind: "alias", confirmed: true, target_keys: [JSON.stringify(["OLD", "variant_pricing", "g", "r", "price", ""])] } as never;
  const [match] = matchSupplierPrices([source("A")], [mine], [], [binding], undefined, "T1");
  assert.notEqual(match.classification, "ambiguous");
  assert.deepEqual(match.targets.map((target) => target.key), [mine.key]);
  // Brand-wide matching still reports the broken link.
  assert.equal(matchSupplierPrices([source("A")], [mine], [], [binding])[0].classification, "ambiguous");
});

test("window: a line whose saved link reaches only switched-off products can be linked (link picker or mapping)", async () => {
  const { liveBindings } = await import("./supplier-price-lines");
  const targets = ["A", "B"].map(cell);
  const binding = { id: "b1", brand_id: "b", code: "102131", price_field: "unit_price", source_dimension: "B", kind: "alias", confirmed: true, target_keys: [JSON.stringify(["OLD", "variant_pricing", "g", "r", "price", ""])] } as never;
  const live = liveBindings([binding], targets);
  assert.equal(live.length, 0);
  const lines = buildPriceLines(matchSupplierPrices(["A", "B"].map(source), targets, [], [binding], undefined, "T1"), "T1", live).lines;
  const line = lines.find((item) => item.link?.tierLabel === "B")!;
  assert.ok(line.link && !line.link.notInProduct && line.binding === undefined);
});

test("window: two finish variants of one code share each variant with the row of the same price; a variant the product lacks does not block", () => {
  const row = (template: string, id: string, price: number) => ({ ...cell("A"), key: JSON.stringify([template, "accessory_pricing", "arms", id, "price", ""]), template_id: template, template_name: template, row_id: id, column_id: "", dimension: "", dimension_label: undefined, physical_field: "price", code: "178405", raw_code: "178 405", price });
  const starBlack = row("Star", "black", 54), starWhite = row("Star", "white", 67), mineBlack = row("T1", "black", 54), mineWhite = row("T1", "white", 67);
  const variant = (finish: string, price: number) => ({ ...source("A"), key: `s:${finish}`, code: "178405", dimension: `finish:${finish}`, raw_dimension: "", price });
  const bind = (id: string, dim: string, keys: string[]) => ({ id, brand_id: "b", code: "178405", price_field: "unit_price", source_dimension: dim, kind: keys.length > 1 ? "shared" : "alias", confirmed: true, target_keys: keys }) as never;
  const bindings = [bind("black", "finish:950", [starBlack.key]), bind("white", "finish:912", [starWhite.key])];
  const lines = buildPriceLines(matchSupplierPrices([variant("950", 54), variant("912", 67)], [starBlack, starWhite, mineBlack, mineWhite], [], bindings, undefined, "T1"), "T1", bindings).lines;
  assert.deepEqual(lines.find((line) => line.key.startsWith("s:912") && line.key.endsWith(mineWhite.key))!.shared!.targets.map((target) => target.key), [starWhite.key, mineWhite.key]);
  // The product has only the black row, already linked: the white variant is not its line.
  const onlyBlack = [bind("black", "finish:950", [starBlack.key, mineBlack.key]), bind("white", "finish:912", [starWhite.key])];
  const mine = buildPriceLines(matchSupplierPrices([variant("950", 54), variant("912", 67)], [starBlack, starWhite, mineBlack], [], onlyBlack, undefined, "T1"), "T1", onlyBlack).lines;
  assert.deepEqual(mine.map((line) => line.state), ["shared"]);
});
