import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { formatQuotationNumber } from "../projectworkflow-numbering";
import { buildQuotationDocumentNumber, nextQuotationOptionSequence, quotationOptionNoFromQuotationNo } from "../quotation-options";
import { resolveDocumentSetup } from "./document-setup";
import { quotationOptionDisplayLabel } from "./option-display-label";

const root = "QN-0007-001";

test("the first option is 2, and stray OPT1 continues at OPT2", () => {
  assert.equal(nextQuotationOptionSequence([{ quotation_no: root }], root), 2);
  assert.equal(nextQuotationOptionSequence([{ quotation_no: `${root}-OPT1` }], root), 2);
  assert.equal(nextQuotationOptionSequence([{ quotation_no: `${root}-OPT2` }], root), 3);
});

test("surviving branches reserve the highest sequence across gaps, archives and nested branches", () => {
  const rows = [
    { quotation_no: `${root}-OPT2` },
    { quotation_no: `${root}-OPT5-R1`, is_active: false },
    { quotation_no: `${root}-OPT4-OPT3` },
    { quotation_no: "QN-0007-002-OPT9" },
  ];
  assert.equal(nextQuotationOptionSequence(rows, `${root}-OPT2-R2`), 6);
  assert.equal(nextQuotationOptionSequence(rows.filter((row) => row.is_active !== false), root), 5);
});

test("formatters and parsers agree on numeric options and preserve originals, revisions and letter codes", () => {
  assert.equal(formatQuotationNumber(7, 1), root);
  assert.equal(formatQuotationNumber(7, 1, { type: "option" }), `${root}-OPT2`);
  assert.equal(formatQuotationNumber(7, 1, { type: "revision" }), `${root}-R1`);
  assert.equal(buildQuotationDocumentNumber({ projectNumber: root, optionNo: 1 }), root);
  assert.equal(buildQuotationDocumentNumber({ projectNumber: root, optionNo: 2, revisionNo: 1 }), `${root}-OPT2-R1`);
  assert.equal(quotationOptionNoFromQuotationNo(`${root}-OPT2-R1-V1`), 2);
  assert.equal(quotationOptionNoFromQuotationNo(`${root}-V1`), 1);
  assert.equal(quotationOptionNoFromQuotationNo(`${root}-OPT-A-R1`), 2);
});

test("the PDF display label and Document Setup sequence match OPT2, including the legacy column fallback", () => {
  const option = { quotation_no: `${root}-OPT2`, option_no: 2 };
  assert.equal(quotationOptionDisplayLabel({ quotation_no: root, option_no: 1 }, [option]).label, "Option 1");
  assert.equal(quotationOptionDisplayLabel(option).label, "Option 2");
  assert.equal(quotationOptionDisplayLabel({ quotation_no: `${root}-OPT1`, option_no: 2 }).label, "Option 1");
  for (const quotation of [option, { ...option, quotation_no: null }]) {
    const { revisionOption } = resolveDocumentSetup({ quotation });
    assert.equal(revisionOption.sequenceLabel, "OPT2");
    assert.equal(revisionOption.type, "Option");
  }
  const original = resolveDocumentSetup({ quotation: { quotation_no: root, option_no: 1 } }).revisionOption;
  assert.equal(original.type, "Original");
  assert.equal(original.sequenceLabel, null);
});

test("create and copy-as-option use the same sequence for the number, column and title", () => {
  const source = readFileSync("app/quotations/actions.ts", "utf8");
  const copy = source.slice(source.indexOf('if (mode === "duplicate" && duplicateDestinationMode === "existing_enquiry")'), source.indexOf('if (mode === "revision") {', source.indexOf('if (mode === "duplicate" && duplicateDestinationMode === "existing_enquiry")')));
  assert.match(copy, /optionNo = nextQuotationOptionSequence\(siblingQuotations \?\? \[\], destinationParentQuotationNo\)/);
  assert.ok(copy.includes('quotationNo = `${destinationParentQuotationNo}-OPT${optionNo}`'));
  assert.ok(copy.includes('title = `${baseOptionTitle(source.title)} - Option ${optionNo}`'));
  assert.match(source, /optionNo = nextQuotationOptionSequence\(siblingQuotations \?\? \[\], parentQuotationNo\)/);
  assert.ok(source.includes('quotationNo = `${parentQuotationNo}-OPT${optionNo}`'));
});
