import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { collectSupplierCodeSummary, supplierPriceListCodeFromSourceData } from "./derived-document-data.js";
import { formatSupplierCodeSummary, supplierCodeSummaryText } from "./supplier-code-summary.js";

// Quotation line snapshots shaped like OXI Desk v2: the selected Base / Model row is copied whole into variant_pricing.
const run4 = { source_component_data: { variant_pricing: { id: "run4", variant_name: "Run of 4 desks", supplier_price_list_code: "111 353", price: 1204, price_components: [{ code: "111 353", quantity: 1 }, { code: "111 641", quantity: 3 }] } } };
const bench8 = { source_component_data: { variant_pricing: { id: "bench8", variant_name: "Bench 8 persons", supplier_price_list_code: "", price: 2400, price_components: [{ code: "112 001", quantity: 1 }, { code: "112 002", quantity: 3 }] } } };

test("a Purchase Order / RFQ line from a 4-desk run lists every part, multiplied by the line quantity", () => {
  assert.equal(supplierPriceListCodeFromSourceData(run4), "Main 111 353 x 1, 111 641 x 3");
  assert.equal(supplierPriceListCodeFromSourceData(run4, 2), "Main 111 353 x 2, 111 641 x 6");
  assert.equal(supplierCodeSummaryText(collectSupplierCodeSummary(run4), 3), "Main 111 353 x 3, 111 641 x 9");
});

test("an 8-person bench saved before its starter code was set still lists all its parts", () => {
  assert.equal(supplierPriceListCodeFromSourceData(bench8, 1), "Main 112 001 x 1, 112 002 x 3");
});

test("accessory parts are multiplied by the accessory quantity and the line quantity; rows without parts keep their single code", () => {
  const line = { source_component_data: {
    variant_pricing: { id: "single", variant_name: "Single desk", supplier_price_list_code: "111 353", price: 391 },
    add_ons: { groups: [{ group_name: "Screens", items: [
      { item_name: "Screen pair", qty: 2, supplier_price_list_code: "883", price_components: [{ code: "883", quantity: 1 }, { code: "884", quantity: 1 }] },
      { item_name: "Cable tray", qty: 1, supplier_price_list_code: "900" },
    ] }] },
    selected_options: [{ item_name: "Screen pair", qty: 2, supplier_price_list_code: "883" }],
  } };
  assert.equal(supplierPriceListCodeFromSourceData(line, 2), "Main 111 353 | Screen pair 883 x 4, 884 x 4 | Cable tray 900");
});

test("invalid saved parts fall back to the single code, and a line without codes has none", () => {
  const line = { source_component_data: { variant_pricing: { supplier_price_list_code: "111 353", price_components: [{ code: "", quantity: 1 }] } } };
  assert.equal(supplierPriceListCodeFromSourceData(line, 5), "Main 111 353");
  assert.equal(supplierPriceListCodeFromSourceData({ source_component_data: {} }), null);
  assert.equal(supplierCodeSummaryText([], 2), null);
  assert.equal(formatSupplierCodeSummary([{ label: "Main", code: "A", parts: [{ code: "A", quantity: 1 }] }], 1.5), "Main A x 1.5");
});

test("supplier codes and parts never reach client documents (quotation PDF and Excel, order confirmation, delivery note)", () => {
  const clientDocuments = [
    "app/quotations/[id]/pdf/page.tsx",
    "app/quotations/[id]/order-confirmation/page.tsx",
    "app/quotations/[id]/delivery-note/page.tsx",
    "components/quotations/export-excel-button.tsx",
    "components/quotations/quotation-pdf-preview-editor.tsx",
  ];
  for (const file of clientDocuments) {
    const source = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
    for (const word of ["supplier_price_list_code", "price_components", "collectSupplierCodeSummary", "supplierPriceListCodeFromSourceData", "supplier-code-summary", "supplier_code_entries"]) {
      assert.equal(source.includes(word), false, `${file} must not use ${word}`);
    }
  }
});
