import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  buildQuotationPdfPages,
  columnWidthPercentages,
  getPdfColumns,
  QuotationPdfDocument,
  specificationMetadataSettings,
  type Quotation,
  type QuotationItem,
  type QuotationPdfDocumentData,
} from "../../components/quotations/quotation-pdf-document";
import { FALLBACK_COMPANY_PROFILE } from "../company-profile";
import { resolveDocumentSetup } from "./document-setup";
import { quotationOptionDisplayLabel } from "./option-display-label";
import { DEFAULT_QUOTATION_PDF_SETTINGS, type QuotationPdfSettings } from "./quotation-pdf-settings";

const original = { quotation_no: "QN-0007-001", option_no: 1, is_active: true };
const first = { quotation_no: "QN-0007-001-OPT2", option_no: 2, is_active: true };
const second = { quotation_no: "QN-0007-001-OPT3", option_no: 3, is_active: true };

test("a folder without options keeps the Original label and hides the PDF option line", () => {
  assert.deepEqual(quotationOptionDisplayLabel(original, [original]), { label: "Original", folderHasOptions: false });
});

test("the original and added options display sequentially from Option 1", () => {
  assert.deepEqual(quotationOptionDisplayLabel(original, [original, first]), { label: "Option 1", folderHasOptions: true });
  assert.deepEqual([original, first, second].map((row) => quotationOptionDisplayLabel(row, [original, first, second]).label), [
    "Option 1", "Option 2", "Option 3",
  ]);
});

test("revisions retain the joined label and later OPT tokens take precedence", () => {
  assert.equal(quotationOptionDisplayLabel({ ...first, quotation_no: "QN-0007-001-OPT2-R1" }).label, "Option 2 / Revision 1");
  assert.equal(quotationOptionDisplayLabel({ ...first, quotation_no: "QN-0007-001-OPT2-R1-OPT3-R2" }).label, "Revision 1 / Option 3 / Revision 2");
  const originalRevision = { ...original, quotation_no: "QN-0007-001-R1" };
  assert.equal(quotationOptionDisplayLabel(originalRevision, [first]).label, "Option 1 / Revision 1");
  assert.equal(quotationOptionDisplayLabel(originalRevision, [original]).label, "Revision 1");
});

test("variation labels retain their format with or without an option token", () => {
  assert.equal(quotationOptionDisplayLabel({ ...original, quotation_no: "QN-0007-001-V2" }, [first]).label, "Variation 2");
  assert.equal(quotationOptionDisplayLabel({ ...first, quotation_no: "QN-0007-001-OPT2-R1-V2" }).label, "Option 2 / Revision 1 / Variation 2");
});

test("a legacy option without a numeric suffix displays its stored option number", () => {
  const legacy = { ...first, quotation_no: "QN-0007-001-OPT-A" };
  assert.equal(quotationOptionDisplayLabel(legacy).label, "Option 2");
  assert.equal(quotationOptionDisplayLabel(original, [legacy]).label, "Option 1");
  assert.equal(quotationOptionDisplayLabel({ ...first, quotation_no: null }).label, "Option 2");
  assert.equal(quotationOptionDisplayLabel({ ...original, quotation_no: null }).label, "Original");
});

test("inactive siblings do not activate labels, but a displayed inactive option labels itself", () => {
  const inactive = { ...first, is_active: false };
  assert.equal(quotationOptionDisplayLabel(original, [inactive]).label, "Original");
  assert.deepEqual(quotationOptionDisplayLabel(inactive, [original]), { label: "Option 2", folderHasOptions: true });
});

test("options in another root on the same project do not change the original", () => {
  assert.equal(quotationOptionDisplayLabel(original, [{ ...first, quotation_no: "QN-0007-002-OPT1" }]).label, "Original");
});

function pdfFixture(quotationNo: string, optionLabel: string | null, revisionNo: number): QuotationPdfDocumentData {
  const quotation: Quotation = {
    id: "quote", client_id: "client", project_id: null, quotation_no: quotationNo,
    revision_no: revisionNo, title: "Workstation Fitout", quotation_date: "2026-12-21",
    status: "draft", layout_mode: "standard_proposal", layout_settings: null, currency: "AED",
    vat_percent: 5, overall_discount_type: "amount", overall_discount_value: 0,
    subtotal: 1800, discount_total: 0, vat_amount: 90, grand_total: 1890,
    payment_terms: null, validity: null, delivery_terms: null, warranty_terms: null, notes: null,
  };
  const section = {
    id: "section", section_title: "Workstations", section_notes: null, parent_section_id: null,
    section_kind: "sub" as const, sort_order: 0, is_active: true,
  };
  const items = Array.from({ length: 18 }, (_, index): QuotationItem => ({
    id: `item-${index}`, section_id: section.id, item_type: "product", manual_serial: null,
    item_code_snapshot: `D-${index}`, item_name_snapshot: "Desk",
    brand_name_snapshot: null, specified_image_url_snapshot: null, proposed_image_url_snapshot: null,
    specification_snapshot: "Workstation with a laminated top", finish_selections_snapshot: null,
    room_name_snapshot: null, model_snapshot: null, finish_snapshot: null, size_snapshot: null,
    origin_snapshot: null, warranty_snapshot: null, supplier_name_snapshot: null, supplier_notes_snapshot: null,
    qty: 1, unit_label: "ea", unit_price: 100, discount_type: "amount", discount_value: 0,
    net_price: 100, net_total: 100, currency: "AED", sort_order: index, is_optional: false,
    line_style: "normal", is_rate_only: false, is_active: true, cell_layout: null, notes: null,
  }));
  const pdfColumns = getPdfColumns(quotation.layout_mode, quotation.layout_settings);
  return {
    quotation, optionLabel, client: null, project: null, companyProfile: FALLBACK_COMPANY_PROFILE, hasLogo: false,
    documentSetup: resolveDocumentSetup({ quotation }), defaultQuotationNotes: "Thank you.",
    customPrintableImageUrlByItemAndColumnId: new Map(), finishImageUrlByItemAndFinishId: new Map(),
    itemsBySection: new Map([[section.id, items]]), pdfColumns, pdfColumnWidths: columnWidthPercentages(pdfColumns),
    printableSections: [section], proposedImageUrlByItemId: new Map(), sectionById: new Map([[section.id, section]]),
    sectionTotals: new Map([[section.id, 1800]]), mainSectionIds: new Set(), mainSectionTotals: new Map(),
    specifiedImageUrlByItemId: new Map(), metadataSettings: specificationMetadataSettings(quotation.layout_settings),
    visibleColumnKeys: new Set(pdfColumns.map((column) => column.key)),
  };
}

export function renderOptionPdfFixture(
  data: QuotationPdfDocumentData = pdfFixture("QN-0007-001-OPT2-R1", "Option 2 / Revision 1", 1),
  settings: QuotationPdfSettings = DEFAULT_QUOTATION_PDF_SETTINGS,
  printMode = true,
) {
  return renderToStaticMarkup(createElement(QuotationPdfDocument, { data, settings, printMode }));
}

test("plain PDF markup and pagination stay the same with no option label", () => {
  const plain = pdfFixture(original.quotation_no, null, 0);
  assert.equal(renderOptionPdfFixture(plain), renderOptionPdfFixture({ ...plain, optionLabel: undefined }));
  assert.doesNotMatch(renderOptionPdfFixture(plain), />Option<\/dt>/);
});

test("first and compact continuation PDF headers each carry the option on the same page as the reference", () => {
  const cases = [
    [original.quotation_no, "Option 1", 0],
    [first.quotation_no, "Option 2", 0],
    [`${first.quotation_no}-R1`, "Option 2 / Revision 1", 1],
  ] as const;
  for (const [number, label, revision] of cases) {
    const data = pdfFixture(number, label, revision);
    const pages = buildQuotationPdfPages(data);
    assert.ok(pages.some((page) => page.type === "items" && !page.showFullHeader));
    for (const printMode of [false, true]) {
      const headers = renderOptionPdfFixture(data, DEFAULT_QUOTATION_PDF_SETTINGS, printMode).match(/<header\b[\s\S]*?<\/header>/g) ?? [];
      assert.equal(headers.length, pages.length);
      for (const header of headers) {
        assert.ok(header.includes(number));
        assert.equal((header.match(/>Option<\/dt>/g) ?? []).length, 1);
        assert.ok(header.includes(`>${label}</dd>`));
      }
      assert.equal(headers[0]?.includes(">Revision</dt>"), revision > 0);
    }
  }
});
