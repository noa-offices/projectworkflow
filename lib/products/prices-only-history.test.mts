import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { changedTemplatePriceCells, formatPriceHistoryAmounts } from "./prices-only-history.js";
import { pricesOnlyCheckDefaultReason } from "./prices-only-check-selection.js";

const group = (id: string, row: Record<string, unknown>, extra = {}) => ({ id, ...extra, items: [row] });

test("server diff records every changed price kind with group scope and exact nulls", () => {
  const before = {
    currency: "EUR",
    desking_size_pricing: [{ id: "ws", default_price: 100, additional_price: null }],
    variant_pricing: [group("first", { id: "shared", price: 10 }), group("second", { id: "shared", price: 20 })],
    category_pricing: [
      group("matrix", { id: "seat", prices: { a: 40, b: 50 } }),
      group("module", { id: "seat", prices: { a: 60, b: 70 } }, { pricing_type: "modular_group" }),
      group("direct", { id: "seat", price: 80, prices: {} }, { pricing_type: "modular_group", modular_pricing_mode: "direct" }),
    ],
    accessory_pricing: [
      group("plain", { id: "glide", price: 5, currency: "USD" }),
      group("graded", { id: "cushion", price: null, prices: { a: 10, b: null, c: 0 } }),
    ],
  };
  const after = structuredClone(before);
  Object.assign(after.desking_size_pricing[0], { default_price: 110, additional_price: 15 });
  Object.assign(after.variant_pricing[0].items[0], { price: 12 });
  Object.assign(after.variant_pricing[1].items[0], { specification: "Only a text edit" });
  Object.assign(after.category_pricing[0].items[0], { prices: { a: null, b: 50 } });
  Object.assign(after.category_pricing[1].items[0], { prices: { a: 61, b: 70 } });
  Object.assign(after.category_pricing[2].items[0], { price: 85 });
  Object.assign(after.accessory_pricing[0].items[0], { price: 6 });
  Object.assign(after.accessory_pricing[1].items[0], { prices: { a: 11, b: 0, c: 0 } });
  const { changes } = changedTemplatePriceCells(before, after);
  assert.deepEqual(changes.map(({ source_table, source_record_id, price_field, old_price, new_price, currency }) =>
    [source_table, source_record_id, price_field, old_price, new_price, currency]), [
    ["product_templates.desking_size_pricing", '["legacy-workstation-main","ws"]', "default_price", 100, 110, "EUR"],
    ["product_templates.desking_size_pricing", '["legacy-workstation-main","ws"]', "additional_price", null, 15, "EUR"],
    ["product_templates.variant_pricing", '["first","shared"]', "price", 10, 12, "EUR"],
    ["product_templates.category_pricing", '["matrix","seat"]', "prices.a", 40, null, "EUR"],
    ["product_templates.category_pricing", '["modular","module","seat"]', "prices.a", 60, 61, "EUR"],
    ["product_templates.category_pricing", '["modular","direct","seat"]', "price", 80, 85, "EUR"],
    ["product_templates.accessory_pricing", '["plain","glide"]', "price", 5, 6, "USD"],
    ["product_templates.accessory_pricing", '["graded","cushion"]', "prices.a", 10, 11, "EUR"],
    ["product_templates.accessory_pricing", '["graded","cushion"]', "prices.b", null, 0, "EUR"],
  ]);
  assert.deepEqual(changedTemplatePriceCells(before, before).changes, []);
});

test("legacy modular rows keep their identity when saved in a group, and missing IDs are reported", () => {
  const before = { category_pricing: [{ id: "existing", pricing_type: "modular_item", prices: { grade: 10 } }] };
  const after = { category_pricing: [
    group("modular-group-default", { id: "existing", prices: { grade: 12 } }, { pricing_type: "modular_group" }),
    group("missing-row-id", { prices: { grade: 3 } }),
  ] };
  const result = changedTemplatePriceCells(before, after);
  assert.equal(result.missingIds, 1);
  assert.deepEqual(result.changes.map(({ old_price, new_price }) => [old_price, new_price]), [[10, 12]]);
});

test("history display distinguishes a cleared price, a previously empty price, and numeric zero", () => {
  const format = (price: number) => `EUR ${price}`;
  assert.deepEqual(formatPriceHistoryAmounts(null, null, format), { old: "Was empty", new: "Empty" });
  assert.deepEqual(formatPriceHistoryAmounts(0, 0, format), { old: "EUR 0", new: "EUR 0" });
  const page = readFileSync(new URL("../../app/products/templates/page.tsx", import.meta.url), "utf8");
  assert.match(page, /formatPriceHistoryAmounts\(history\.old_price, history\.new_price/);
  assert.match(page, /formatPriceHistoryAmounts\(history\.old_default_unit_price, history\.new_default_unit_price/);
});

test("automatic release sign-off requires full coverage and all red changes selected", () => {
  assert.equal(pricesOnlyCheckDefaultReason(0, 0, 0), null);
  assert.match(pricesOnlyCheckDefaultReason(1, 0, 0) ?? "", /unmatched/i);
  assert.match(pricesOnlyCheckDefaultReason(0, 1, 0) ?? "", /missing/i);
  assert.match(pricesOnlyCheckDefaultReason(0, 0, 1) ?? "", /flagged/i);
});

test("the approved migration contains only the nullable-column change and history has no quotation path", () => {
  const migration = readFileSync(new URL("../../supabase/migrations/20261209090000_detail_price_history_nullable_new_price.sql", import.meta.url), "utf8");
  assert.equal(migration.replace(/^--.*$/gm, "").trim(), "ALTER TABLE public.product_template_detail_price_history ALTER COLUMN new_price DROP NOT NULL;");
  for (const path of ["./prices-only-history.ts", "./prices-only-history.server.ts"]) {
    assert.doesNotMatch(readFileSync(new URL(path, import.meta.url), "utf8"), /quotation/);
  }
});
