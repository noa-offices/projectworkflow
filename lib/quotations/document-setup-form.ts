import { documentVisibilityFieldMarker } from "./document-visibility-form";

export type DocumentSetupQuotationFields = {
  title: string;
  legacy_reference: string | null;
  quotation_date: string | null;
  delivery_terms: string | null;
  notes: string | null;
  overall_discount_type: string | null;
  overall_discount_value: number | null;
  payment_terms: string | null;
  validity: string | null;
  vat_percent: number | null;
  warranty_terms: string | null;
};

const routingFields = new Set(["quotation_id", "client_id", "project_id", "return_to"]);

export function keepChangedDocumentSetupFields(formData: FormData, initial: FormData) {
  const visibilityFields = formData.getAll(documentVisibilityFieldMarker);
  formData.delete(documentVisibilityFieldMarker);
  for (const field of visibilityFields) {
    if (typeof field === "string" && formData.get(field) !== initial.get(field)) {
      formData.append(documentVisibilityFieldMarker, field);
    }
  }
  for (const field of new Set(formData.keys())) {
    if (field !== documentVisibilityFieldMarker && !routingFields.has(field) && formData.get(field) === initial.get(field)) {
      formData.delete(field);
    }
  }
}

const headerFields = {
  client_display_name: "clientDisplayName",
  contact_email: "contactEmail",
  contact_name: "contactName",
  contact_phone: "contactPhone",
  location: "location",
  po_box: "poBox",
  project_address: "projectAddress",
  telephone: "telephone",
} as const;
const projectFields = {
  contact_email: "attention_email",
  contact_name: "attention_to",
  contact_phone: "attention_mobile",
  location: "location",
  po_box: "po_box",
  project_address: "project_address",
  telephone: "attention_landline",
} as const;
const commercialFields = {
  delivery_terms: "deliveryTerms",
  payment_terms: "paymentTerms",
  validity: "validity",
  warranty_terms: "warrantyTerms",
} as const;
const noteFields = {
  client_closing_note: "clientClosingNote",
  client_intro_note: "clientIntroNote",
  delivery_install_note: "deliveryInstallNote",
  exclusion_note: "exclusionNote",
  footer_note: "footerNote",
  internal_note: "internalNote",
  terms_note: "termsNote",
} as const;
const revisionFields = {
  revision_option_client_note: "clientFacingNote",
  revision_option_internal_note: "internalNote",
  revision_option_reason: "reason",
} as const;

type Section = "header" | "commercial" | "notes" | "revisionOption";
type SetupRecord = Record<string, unknown>;

function setupRecord(value: unknown): SetupRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as SetupRecord : {};
}

export function documentSetupFormChanges(
  formData: FormData,
  saved: DocumentSetupQuotationFields,
  existingSetup: SetupRecord,
  { discountTypes, today }: { discountTypes: ReadonlySet<string>; today: string },
) {
  const quotation: Partial<DocumentSetupQuotationFields> = {};
  const project: Record<string, string | null> = {};
  const setup: Partial<Record<Section, SetupRecord>> = {};

  function text(name: string) {
    if (!formData.has(name)) return undefined;
    const value = formData.get(name);
    return typeof value === "string" ? value.trim() : undefined;
  }

  function setSetup(section: Section, key: string, value: string | number) {
    const values = setup[section] ??= { ...setupRecord(existingSetup[section]) };
    values[key] = value;
  }

  for (const [field, key] of Object.entries(headerFields)) {
    const value = text(field);
    if (value !== undefined) setSetup("header", key, value);
  }
  for (const [field, key] of Object.entries(projectFields)) {
    const value = text(field);
    if (value !== undefined) project[key] = value || null;
  }
  const reference = text("reference");
  if (reference !== undefined) {
    quotation.legacy_reference = reference || null;
    if (reference) quotation.title = reference;
    project.project_name = reference || saved.title;
    setSetup("header", "reference", reference);
  }
  const date = text("quotation_date");
  if (date !== undefined) {
    quotation.quotation_date = date || today;
    setSetup("header", "quotationDate", quotation.quotation_date);
  }

  for (const field of Object.keys(commercialFields) as (keyof typeof commercialFields)[]) {
    const value = text(field);
    if (value === undefined) continue;
    quotation[field] = value || null;
    setSetup("commercial", commercialFields[field], value);
  }
  const vat = Number.parseFloat(text("vat_percent") ?? "");
  if (Number.isFinite(vat)) {
    quotation.vat_percent = vat;
    setSetup("commercial", "vatPercent", vat);
  }
  const discount = Number.parseFloat(text("overall_discount_value") ?? "");
  if (Number.isFinite(discount)) {
    quotation.overall_discount_value = Math.max(discount, 0);
    setSetup("commercial", "overallDiscountValue", quotation.overall_discount_value);
  }
  const discountType = text("overall_discount_type");
  if (discountType !== undefined) {
    if (discountTypes.has(discountType)) {
      quotation.overall_discount_type = discountType;
      setSetup("commercial", "overallDiscountType", discountType);
    } else if (!saved.overall_discount_type) {
      const setupType = setupRecord(existingSetup.commercial).overallDiscountType;
      if (typeof setupType === "string" && discountTypes.has(setupType)) {
        quotation.overall_discount_type = setupType;
      } else {
        quotation.overall_discount_type = "amount";
        if (!setupType) setSetup("commercial", "overallDiscountType", "amount");
      }
    }
  }

  for (const [field, key] of Object.entries(noteFields)) {
    const value = text(field);
    if (value === undefined) continue;
    setSetup("notes", key, value);
    if (field === "client_intro_note") quotation.notes = value || null;
    if (field === "terms_note") setSetup("commercial", "termsNote", value);
  }
  for (const [field, key] of Object.entries(revisionFields)) {
    const value = text(field);
    if (value !== undefined) setSetup("revisionOption", key, value);
  }

  return { quotation, project, setup };
}
