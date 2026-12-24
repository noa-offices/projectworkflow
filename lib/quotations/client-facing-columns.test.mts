import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  columnWidthPercentages,
  getPdfColumns,
  QuotationPdfDocument,
  specificationMetadataSettings,
  type Quotation,
  type QuotationItem,
  type QuotationPdfDocumentData,
} from "../../components/quotations/quotation-pdf-document";
import { FALLBACK_COMPANY_PROFILE } from "../company-profile";
import { withClientFacing, type ClientFacing } from "./client-facing-brand";
import {
  clientOriginCell,
  clientSupplierNotesText,
  clientSupplierText,
  excelBrandOriginText,
} from "./client-facing-columns";
import { resolveDocumentSetup } from "./document-setup";
import { DEFAULT_QUOTATION_PDF_SETTINGS } from "./quotation-pdf-settings";

const custom = (value: string) => ({ mode: "custom", value }) as const;
const hidden = { mode: "hidden" } as const;

const real = {
  brand_name_snapshot: "Realbrand",
  origin_snapshot: "Realland",
  supplier_name_snapshot: "Realsupplier Trading",
  supplier_notes_snapshot: "Order from Realsupplier",
  notes: "Row note",
};

function item(patch: Partial<ClientFacing> | null) {
  return patch ? { ...real, client_facing: withClientFacing({}, patch).client_facing } : { ...real };
}

type Cell = { brand_name_snapshot: string | null; origin_snapshot: string | null; supplier_name_snapshot: string | null; client_facing?: unknown };

const originCell = (row: Cell) =>
  clientOriginCell({ brandName: row.brand_name_snapshot, origin: row.origin_snapshot, supplier: row.supplier_name_snapshot, clientFacing: row.client_facing });

function texts(row: ReturnType<typeof item> & { client_facing?: unknown }) {
  return {
    cell: originCell(row),
    supplier: clientSupplierText(row),
    notes: clientSupplierNotesText(row),
    excel: excelBrandOriginText(row),
  };
}

const unchanged = {
  cell: { primaryLine: "Realbrand - Realland", supplier: "Realsupplier Trading" },
  supplier: "Realsupplier Trading",
  notes: "Row note\nOrder from Realsupplier",
  excel: "REALBRAND - REALLAND",
};

test("rows without an override print exactly what they printed before", () => {
  assert.deepEqual(texts(item(null)), unchanged);
  assert.deepEqual(texts({ ...real, client_facing: null }), unchanged);

  const blank = { brand_name_snapshot: null, origin_snapshot: null, supplier_name_snapshot: null, supplier_notes_snapshot: null, notes: null };
  assert.deepEqual(originCell(blank), { primaryLine: null, supplier: null });
  assert.equal(clientSupplierText(blank), "-");
  assert.equal(clientSupplierNotesText(blank), "-");
  assert.equal(excelBrandOriginText(blank), "-");
  assert.equal(excelBrandOriginText({ ...blank, supplier_name_snapshot: "Only Supplier" }), "ONLY SUPPLIER");
});

test("a custom brand hides the real supplier and supplier notes", () => {
  assert.deepEqual(texts(item({ brand: custom("LAS Projects") })), {
    cell: { primaryLine: "LAS Projects - Realland", supplier: null },
    supplier: "-",
    notes: "Row note",
    excel: "LAS PROJECTS - REALLAND",
  });
});

test("a hidden brand leaves only the country", () => {
  assert.deepEqual(texts(item({ brand: hidden })), {
    cell: { primaryLine: "Realland", supplier: null },
    supplier: "-",
    notes: "Row note",
    excel: "REALLAND",
  });
});

test("changing or hiding only the country keeps brand, supplier and notes", () => {
  assert.deepEqual(texts(item({ origin: custom("Italy") })), {
    ...unchanged,
    cell: { primaryLine: "Realbrand - Italy", supplier: "Realsupplier Trading" },
    excel: "REALBRAND - ITALY",
  });
  assert.deepEqual(texts(item({ origin: hidden })), {
    ...unchanged,
    cell: { primaryLine: "Realbrand", supplier: "Realsupplier Trading" },
    excel: "REALBRAND",
  });
});

test("hiding both prints a dash", () => {
  assert.deepEqual(texts(item({ brand: hidden, origin: hidden })), {
    cell: { primaryLine: null, supplier: null },
    supplier: "-",
    notes: "Row note",
    excel: "-",
  });
});

test("the Excel export reads the override from the full JSON field", () => {
  assert.equal(
    excelBrandOriginText({ ...real, source_component_data: withClientFacing({ template_code: "T1" }, { brand: custom("LAS Projects"), origin: custom("Italy") }) }),
    "LAS PROJECTS - ITALY",
  );
});

test("an overridden brand leaks neither the real brand nor the real supplier", () => {
  for (const brand of [custom("LAS Projects"), hidden]) {
    for (const origin of [undefined, custom("Italy"), hidden]) {
      const out = JSON.stringify(texts(item({ brand, origin })));
      assert.doesNotMatch(out, /realbrand|realsupplier/i, out);
    }
  }
});

function pdf(row: Partial<QuotationItem>) {
  const quotation: Quotation = {
    id: "quote", client_id: "client", project_id: null, quotation_no: "QN-0001-001",
    revision_no: 0, title: "Fitout", quotation_date: "2026-12-24",
    status: "draft", layout_mode: "internal_costing",
    layout_settings: { columns: [{ key: "supplier_name", visible: true }, { key: "supplier_notes", visible: true }] },
    currency: "AED", vat_percent: 5, overall_discount_type: "amount", overall_discount_value: 0,
    subtotal: 100, discount_total: 0, vat_amount: 5, grand_total: 105,
    payment_terms: null, validity: null, delivery_terms: null, warranty_terms: null, notes: null,
  };
  const section = {
    id: "section", section_title: "Desks", section_notes: null, parent_section_id: null,
    section_kind: "sub" as const, sort_order: 0, is_active: true,
  };
  const items: QuotationItem[] = [{
    id: "item", section_id: section.id, item_type: "product", manual_serial: null,
    item_code_snapshot: "D-1", item_name_snapshot: "Desk", specification_snapshot: "Laminated top",
    specified_image_url_snapshot: null, proposed_image_url_snapshot: null, finish_selections_snapshot: null,
    room_name_snapshot: null, model_snapshot: null, finish_snapshot: null, size_snapshot: null,
    warranty_snapshot: null, qty: 1, unit_label: "ea", unit_price: 100, discount_type: "amount", discount_value: 0,
    net_price: 100, net_total: 100, currency: "AED", sort_order: 0, is_optional: false,
    line_style: "normal", is_rate_only: false, is_active: true, cell_layout: null,
    ...real,
    ...row,
  }];
  const pdfColumns = getPdfColumns(quotation.layout_mode, quotation.layout_settings);
  const data: QuotationPdfDocumentData = {
    quotation, optionLabel: null, client: null, project: null, companyProfile: FALLBACK_COMPANY_PROFILE, hasLogo: false,
    documentSetup: resolveDocumentSetup({ quotation }), defaultQuotationNotes: "Thank you.",
    customPrintableImageUrlByItemAndColumnId: new Map(), finishImageUrlByItemAndFinishId: new Map(),
    itemsBySection: new Map([[section.id, items]]), pdfColumns, pdfColumnWidths: columnWidthPercentages(pdfColumns),
    printableSections: [section], proposedImageUrlByItemId: new Map(), sectionById: new Map([[section.id, section]]),
    sectionTotals: new Map([[section.id, 100]]), mainSectionIds: new Set(), mainSectionTotals: new Map(),
    specifiedImageUrlByItemId: new Map(), metadataSettings: specificationMetadataSettings(quotation.layout_settings),
    visibleColumnKeys: new Set(pdfColumns.map((column) => column.key)),
  };
  return renderToStaticMarkup(createElement(QuotationPdfDocument, { data, settings: DEFAULT_QUOTATION_PDF_SETTINGS, printMode: true }));
}

test("the rendered PDF shows the real values without an override", () => {
  const html = pdf({});

  for (const value of ["Realbrand - Realland", "Realsupplier Trading", "Order from Realsupplier"]) {
    assert.ok(html.includes(value), value);
  }
});

test("the rendered PDF shows only the client-facing values with an override", () => {
  const html = pdf({ client_facing: withClientFacing({}, { brand: custom("LAS Projects"), origin: custom("Italy") }).client_facing });

  assert.ok(html.includes("LAS Projects - Italy"));
  assert.ok(html.includes("Row note"));
  assert.doesNotMatch(html, /realbrand|realsupplier|realland/i);
});

test("the PDF loader selects only the override, not the whole JSON field", () => {
  const loader = readFileSync("lib/quotations/quotation-pdf-document-data.ts", "utf8");

  assert.ok(loader.includes("client_facing:source_component_data->client_facing"));
  assert.equal(loader.match(/source_component_data/g)?.length, 1);
});
