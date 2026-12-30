import assert from "node:assert/strict";
import test, { mock } from "node:test";
import type { PriceMatch, PriceTarget } from "../products/supplier-price-contracts";

// A product with more than 500 price lines (OXI Desk v2 has 525+): the real line builder, verdict and connector tools; only the database is faked.
let fixture: { sources: unknown[] } = { sources: [] };
mock.module("server-only", { defaultExport: {} });
mock.module(new URL("../products/supplier-template-price-lines.ts", import.meta.url).href, { namedExports: { loadTemplatePriceLines: async () => structuredClone(fixture) } });
const repository = await import("../products/supplier-price-repository");
mock.module(new URL("../products/supplier-price-repository.ts", import.meta.url).href, {
  namedExports: { ...repository, supplierRows: async (_client: unknown, table: string) => (table === "product_templates" ? [{ id: "T1", template_name: "OXI Desk v2", brand_id: "B1", pricing_version: "6" }] : []), supplierBrandTargets: async () => ({ targets: [], templates: [] }) },
});
const { buildPriceLines, priceLineLimit } = await import("../products/supplier-price-lines");
const { evaluateTemplateCheck } = await import("../products/supplier-template-check");
const lines = await import("./supplier-price-lines");

const target = (key: string, template_id = "T1") => ({ key, template_id, template_name: "OXI Desk v2", brand_id: "B1", architecture: "a", group_id: "g", row_id: key, column_id: "c", dimension: "", price_field: "unit_price", physical_field: "unit_price", code: key, raw_code: key.toUpperCase(), price: 100, currency: "EUR", pricing_version: "6", label: `Row ${key}` }) as PriceTarget;
const source = { key: "s", code: "x", price_field: "unit_price", dimension: "", finishes: [], price: 100, currency: "EUR", row_keys: [], issues: [] } as PriceMatch["source"];
const sameMatches = (count: number, template = "T1") => Array.from({ length: count }, (_, index) => ({ key: `m${index}`, source, targets: [target(`k${String(index).padStart(5, "0")}`, template)], classification: "unchanged", candidate_shared: false }) as PriceMatch);
const sourceOf = (built: ReturnType<typeof buildPriceLines>) => ({ definitionId: "D1", sourceId: "S1", definitionName: "LAS Furniture", title: "LAS MOBILI — October 2026", effectiveFrom: "2026-01-02", ...built, families: [], chosen: [], missing: [], check: null });

test("a product with 525 or 2,000 price lines keeps every line and is not cut off", () => {
  for (const count of [525, 2000]) {
    const built = buildPriceLines(sameMatches(count), "T1");
    assert.equal(built.lines.length, count);
    assert.equal(built.truncated, false);
    const verdict = evaluateTemplateCheck(sourceOf(built));
    assert.deepEqual([verdict.ok, verdict.blockers, verdict.lineCount, verdict.summary.same], [true, [], count, count]);
  }
  assert.ok(priceLineLimit >= 2000, "at least 2,000 lines fit in one check");
});

test("only this product's lines count, and a cut-off result is still never marked as checked", () => {
  const mixed = buildPriceLines([...sameMatches(700), ...sameMatches(900, "T2").map((match) => ({ ...match, key: `o${match.key}` }))], "T1");
  assert.equal(mixed.lines.length, 700);
  const capped = buildPriceLines(sameMatches(priceLineLimit + 1), "T1");
  assert.equal(capped.truncated, true);
  const verdict = evaluateTemplateCheck(sourceOf(capped));
  assert.equal(verdict.ok, false);
  assert.match(verdict.blockers.join(" "), /too many lines/);
});

test("the connector counts all 2,000 lines, pages through every one with all_lines, and marks the product as checked", async () => {
  fixture = { sources: [sourceOf(buildPriceLines(sameMatches(2000), "T1"))] };
  const answer = await lines.getTemplatePriceLines({} as never, { template_id: "T1" });
  const list = answer.price_lists[0];
  assert.deepEqual([list.counts.same, list.counts.total_lines, list.can_mark_checked, list.blockers, list.attention_total], [2000, 2000, true, [], 0]);
  assert.equal("lines_cut_off" in list, false);

  const seen = new Set<string>();
  let offset: number | null = 0;
  while (offset !== null) {
    const page: ReturnType<typeof lines.sourceSummary> = (await lines.getTemplatePriceLines({} as never, { template_id: "T1", offset, all_lines: true })).price_lists[0];
    assert.equal(page.listed, "every line");
    assert.ok(page.attention_lines.length <= lines.ATTENTION_PAGE);
    for (const item of page.attention_lines) { assert.equal(item.state, "same"); seen.add(item.line_key); }
    offset = page.next_offset;
  }
  assert.equal(seen.size, 2000, "every line is reachable by paging");

  const preview = await lines.previewMarkPricesChecked({} as never, { template_id: "T1" });
  assert.deepEqual([preview.can_mark_checked, preview.lines], [true, 2000]);
  const calls: Array<{ name: string; args: unknown }> = [];
  const client = { rpc: async (name: string, args: unknown) => { calls.push({ name, args }); return { data: { change_id: "C1", check_id: "K1" }, error: null }; } };
  const done = await lines.applyMarkPricesChecked(client as never, { template_id: "T1", confirmed: true });
  assert.deepEqual([done.marked, done.lines], [true, 2000]);
  assert.deepEqual(calls[0].args, { p_payload: { definition_id: "D1", source_id: "S1", template_id: "T1", expected_pricing_version: "6", line_count: 2000, summary: { same: 2000, shared: 0, families: [] } } });
  // The database writer takes line_count up to 9 digits and a summary up to 20,000 bytes; this summary is tiny whatever the line count.
  assert.ok(JSON.stringify((calls[0].args as { p_payload: { summary: unknown } }).p_payload.summary).length < 200);
});

test("a cut-off product tells the connector so and cannot be marked", async () => {
  fixture = { sources: [sourceOf(buildPriceLines(sameMatches(priceLineLimit + 1), "T1"))] };
  const list = (await lines.getTemplatePriceLines({} as never, { template_id: "T1" })).price_lists[0];
  assert.deepEqual([list.can_mark_checked, "lines_cut_off" in list], [false, true]);
  const calls: unknown[] = [];
  const refused = await lines.applyMarkPricesChecked({ rpc: async (...args: unknown[]) => { calls.push(args); return { data: null, error: null }; } } as never, { template_id: "T1", confirmed: true });
  assert.equal(refused.marked, false);
  assert.equal(calls.length, 0);
});
