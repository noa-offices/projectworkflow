import assert from "node:assert/strict";
import test from "node:test";
import { normalizePriceListJsonRecord, parsePriceListJson } from "./price-list-json";

test("price records from the extractor keep their fields and get searchable columns", () => {
  const record = normalizePriceListJsonRecord({ brand: "interstuhl", file_page: 12, model_code: "5100", order_no: "51A0", item_label: "Every", column_label: "Group 1", price: 812, currency: "EUR", group_label: "Chairs", raw_row_text: null });
  assert.deepEqual(record && { code: record.code, name: record.name, section: record.section, price: record.price, page: record.page }, { code: "51A0", name: "Every · Group 1", section: "Chairs", price: 812, page: 12 });
  assert.equal("raw_row_text" in (record?.data ?? {}), false);
});

test("prices written as text are read in both styles", () => {
  assert.equal(normalizePriceListJsonRecord({ supplier_code: "A1", price: "1.234,50" })?.price, 1234.5);
  assert.equal(normalizePriceListJsonRecord({ supplier_code: "A1", price: "1,234.50" })?.price, 1234.5);
  assert.equal(normalizePriceListJsonRecord({ supplier_code: "A1", price: "on request" })?.price, null);
});

test("the item list is found in plain and nested files", () => {
  const plain = parsePriceListJson(JSON.stringify([{ code: "A" }, { code: "B" }, {}]));
  assert.ok(plain.ok && plain.usable === 2 && plain.skipped === 1);
  const nested = parsePriceListJson(JSON.stringify({ brand: "x", records: [{ code: "A" }] }));
  assert.ok(nested.ok && nested.usable === 1);
  assert.equal(parsePriceListJson("{oops").ok, false);
  assert.equal(parsePriceListJson(JSON.stringify({ brand: "x" })).ok, false);
});
