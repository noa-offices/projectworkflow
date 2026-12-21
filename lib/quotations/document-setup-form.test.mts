import assert from "node:assert/strict";
import test from "node:test";
import { documentSetupFormChanges, keepChangedDocumentSetupFields } from "./document-setup-form";

const quotation = {
  title: "Saved title", legacy_reference: "Old ref", quotation_date: "2026-01-02",
  delivery_terms: "Delivered", notes: "Original intro", overall_discount_type: "percent",
  overall_discount_value: 12.5, payment_terms: "30 days", validity: "60 days",
  vat_percent: 7.5, warranty_terms: "2 years",
};
const setup = {
  header: { reference: "Saved header", contactEmail: "sales@example.com" },
  commercial: { overallDiscountType: "amount", vatPercent: 8.5, termsNote: "Special terms" },
  notes: { clientIntroNote: "Intro", footerNote: "Footer", termsNote: "Special terms" },
  revisionOption: { reason: "Scope updated", internalNote: "Check dimensions" },
};
const options = { discountTypes: new Set(["amount", "percent"]), today: "2026-12-21" };

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

test("Header Details writes no commercial, notes, revision or unrelated project fields", () => {
  const changes = documentSetupFormChanges(form({ contact_name: "New contact" }), quotation, setup, options);
  assert.deepEqual(changes.quotation, {});
  assert.deepEqual(changes.setup, { header: { ...setup.header, contactName: "New contact" } });
  assert.deepEqual(changes.project, { attention_to: "New contact" });
});

test("a blank input explicitly clears its column, setup field or project field", () => {
  const changes = documentSetupFormChanges(form({
    payment_terms: "", client_intro_note: " ", reference: "", contact_email: "",
    footer_note: "", revision_option_reason: "",
  }), quotation, setup, options);
  assert.deepEqual(changes.quotation, { legacy_reference: null, notes: null, payment_terms: null });
  assert.deepEqual(changes.setup, {
    header: { reference: "", contactEmail: "" },
    commercial: { ...setup.commercial, paymentTerms: "" },
    notes: { ...setup.notes, clientIntroNote: "", footerNote: "" },
    revisionOption: { ...setup.revisionOption, reason: "" },
  });
  assert.deepEqual(changes.project, { attention_email: null, project_name: quotation.title });
});

test("numeric fields keep parseFloat and discount clamping, and a valid discount type is saved", () => {
  const changes = documentSetupFormChanges(form({
    vat_percent: "12.5%", overall_discount_value: "-2", overall_discount_type: "amount",
  }), quotation, setup, options);
  assert.deepEqual(changes.quotation, { vat_percent: 12.5, overall_discount_value: 0, overall_discount_type: "amount" });
  assert.deepEqual(changes.setup.commercial, { ...setup.commercial, vatPercent: 12.5, overallDiscountValue: 0 });
});

test("invalid numbers and discount type preserve independent row and setup values", () => {
  const data = form({ vat_percent: "bad", overall_discount_value: "", overall_discount_type: "other" });
  assert.deepEqual(documentSetupFormChanges(data, quotation, setup, options), {
    quotation: {}, setup: {}, project: {},
  });
  const withoutType = documentSetupFormChanges(data, { ...quotation, overall_discount_type: null }, {}, options);
  assert.equal(withoutType.quotation.overall_discount_type, "amount");
  assert.equal(withoutType.setup.commercial?.overallDiscountType, "amount");
});

test("a posted commercial note updates both saved copies and a posted date keeps its existing fallback rule", () => {
  const changes = documentSetupFormChanges(form({
    terms_note: "New terms", quotation_date: "", revision_option_client_note: "Client update",
  }), quotation, setup, options);
  assert.deepEqual(changes.quotation, { quotation_date: options.today });
  assert.deepEqual(changes.setup, {
    header: { ...setup.header, quotationDate: options.today },
    commercial: { ...setup.commercial, termsNote: "New terms" },
    notes: { ...setup.notes, termsNote: "New terms" },
    revisionOption: { ...setup.revisionOption, clientFacingNote: "Client update" },
  });
});

test("a no-edit Save omits displayed defaults and unchanged visibility while retaining routing fields", () => {
  const baseline = form({
    quotation_id: "quote", client_id: "client", project_id: "", return_to: "/quotations/quote",
    reference: "Displayed reference", vat_percent: "5", overall_discount_type: "amount",
    client_intro_note: "Displayed note", "specification.showBrand": "on",
  });
  baseline.append("visibility_fields", "specification.showBrand");
  baseline.append("visibility_fields", "specification.showModel");
  const submitted = new FormData();
  for (const [name, value] of baseline) submitted.append(name, value);
  keepChangedDocumentSetupFields(submitted, baseline);
  assert.deepEqual([...submitted.keys()], ["quotation_id", "client_id", "project_id", "return_to"]);
  assert.deepEqual(documentSetupFormChanges(submitted, quotation, setup, options), {
    quotation: {}, setup: {}, project: {},
  });
});

test("edits from multiple tabs and an explicitly unchecked visibility option survive filtering", () => {
  const baseline = form({ payment_terms: "30 days", footer_note: "Old", "specification.showBrand": "on" });
  baseline.append("visibility_fields", "specification.showBrand");
  baseline.append("visibility_fields", "specification.showModel");
  const submitted = form({ payment_terms: "", footer_note: "New" });
  submitted.append("visibility_fields", "specification.showBrand");
  submitted.append("visibility_fields", "specification.showModel");
  keepChangedDocumentSetupFields(submitted, baseline);
  assert.equal(submitted.get("payment_terms"), "");
  assert.equal(submitted.get("footer_note"), "New");
  assert.deepEqual(submitted.getAll("visibility_fields"), ["specification.showBrand"]);
});
