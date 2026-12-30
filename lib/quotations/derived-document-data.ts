import { getCompanyProfile, type CompanyProfile } from "@/lib/company-profile";
import { formatSupplierCodeSummary, supplierCodeEntryParts, type SupplierCodeEntry } from "./supplier-code-summary";
import { resolveDocumentSetup } from "@/lib/quotations/document-setup";
import { loadProjectScope } from "@/lib/projects/project-scope";
import { createClient as createSupabaseClient } from "@/lib/supabase/server";
import { signDocumentImages } from "@/lib/quotations/document-image-signing";

export type DerivedDocumentClient = {
  id: string;
  client_number?: string | null;
  company_name: string;
};

export type DerivedDocumentProject = {
  id: string;
  project_name: string;
  project_year: number | null;
  project_code: string | null;
  location: string | null;
  attention_to: string | null;
  attention_mobile: string | null;
  attention_landline: string | null;
  attention_email: string | null;
  po_box: string | null;
  project_address: string | null;
};

export type DerivedDocumentQuotation = {
  id: string;
  client_id: string;
  delivery_terms: string | null;
  layout_settings?: unknown;
  legacy_reference?: string | null;
  option_no?: number | null;
  overall_discount_type?: string | null;
  overall_discount_value?: number | null;
  payment_terms: string | null;
  project_id: string | null;
  quotation_no: string | null;
  revision_no: number;
  title: string;
  quotation_date: string;
  currency: string;
  subtotal: number;
  discount_total: number;
  vat_percent: number;
  vat_amount: number;
  grand_total: number;
  notes: string | null;
  validity?: string | null;
  warranty_terms?: string | null;
};

export type DerivedDocumentSection = {
  id: string;
  section_title: string;
  section_notes: string | null;
  parent_section_id: string | null;
  section_kind: "main" | "sub";
  sort_order: number;
  is_active: boolean;
};

export type DerivedDocumentItem = {
  id: string;
  section_id: string | null;
  item_type: string;
  source_component_data: unknown;
  manual_serial: string | null;
  item_code_snapshot: string | null;
  item_name_snapshot: string | null;
  brand_name_snapshot: string | null;
  category_name_snapshot: string | null;
  specified_image_url_snapshot: string | null;
  proposed_image_url_snapshot: string | null;
  specification_snapshot: string | null;
  finish_selections_snapshot: unknown;
  selected_options_snapshot: unknown;
  room_name_snapshot: string | null;
  model_snapshot: string | null;
  finish_snapshot: string | null;
  size_snapshot: string | null;
  origin_snapshot: string | null;
  supplier_name_snapshot: string | null;
  qty: number;
  unit_label: string;
  unit_price: number;
  net_total: number;
  currency: string;
  sort_order: number;
  is_optional: boolean;
  include_in_total: boolean;
  is_rate_only: boolean;
  line_style: string;
  is_active: boolean;
  notes: string | null;
};

export type DerivedDocumentData = {
  client: DerivedDocumentClient | null;
  companyProfile: CompanyProfile;
  imageUrlByItemId: Map<string, string | null>;
  items: DerivedDocumentItem[];
  project: DerivedDocumentProject | null;
  quotation: DerivedDocumentQuotation;
  sections: DerivedDocumentSection[];
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function stringFromRecord(record: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }

  return null;
}

function finishSelections(value: unknown) {
  if (Array.isArray(value)) return value.filter(isRecord);
  if (typeof value !== "string") return [];

  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.filter(isRecord) : [];
  } catch {
    return [];
  }
}

export function selectedFinishSummaries(item: Pick<DerivedDocumentItem, "finish_selections_snapshot" | "finish_snapshot">) {
  const selectedFinishes = finishSelections(item.finish_selections_snapshot)
    .filter((finish) => stringFromRecord(finish, ["type"]) !== "material_group_chart")
    .map((finish) => {
      const group = stringFromRecord(finish, ["group_label"]);
      const code = stringFromRecord(finish, ["finish_code"]);
      const name = stringFromRecord(finish, ["finish_name", "finish_value", "value", "name"]);
      const detail = [name, code].filter(Boolean).join(" / ");
      return [group, detail].filter(Boolean).join(": ");
    })
    .filter(Boolean);

  if (selectedFinishes.length > 0) {
    return selectedFinishes;
  }

  return item.finish_snapshot?.trim() ? [item.finish_snapshot.trim()] : [];
}

export function documentItemTitle(item: Pick<DerivedDocumentItem, "item_name_snapshot" | "model_snapshot" | "item_code_snapshot">) {
  return item.item_name_snapshot || item.model_snapshot || item.item_code_snapshot || "Quotation Item";
}


function splitSupplierCodes(value: string | null | undefined) {
  return (value ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

function arrayRecords(value: unknown) {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function addSupplierCodeEntries(
  entries: SupplierCodeEntry[],
  seenEntries: Set<string>,
  seenCodes: Set<string>,
  codeValue: string | null | undefined,
  label: string | null | undefined,
  options: { skipSeenCodes?: boolean; parts?: SupplierCodeEntry["parts"] | null } = {},
) {
  const normalizedLabel = label?.trim() || "Item";
  const codes = splitSupplierCodes(codeValue);
  const uniqueCodes = codes.filter((code, index) =>
    codes.findIndex((candidate) => candidate.toLowerCase() === code.toLowerCase()) === index
  );

  // A row priced from several supplier lines lists every part, even when the row itself has no code yet.
  if (options.parts?.length) {
    const parts = options.parts;
    const partsKey = `${normalizedLabel.toLowerCase()}::parts::${parts.map((part) => `${part.code.toLowerCase()}*${part.quantity}`).join("+")}`;
    if (seenEntries.has(partsKey)) return;
    seenEntries.add(partsKey);
    for (const code of [...uniqueCodes, ...parts.map((part) => part.code)]) {
      seenCodes.add(code.toLowerCase());
      seenEntries.add(`${normalizedLabel.toLowerCase()}::${code.toLowerCase()}`);
    }
    entries.push({ code: parts.map((part) => part.code).join(" / "), label: normalizedLabel, parts });
    return;
  }

  const nextCodes: string[] = [];

  for (const code of uniqueCodes) {
    const codeKey = code.toLowerCase();
    if (options.skipSeenCodes && seenCodes.has(codeKey)) {
      continue;
    }

    const dedupeKey = `${normalizedLabel.toLowerCase()}::${code.toLowerCase()}`;
    if (seenEntries.has(dedupeKey)) {
      continue;
    }

    seenEntries.add(dedupeKey);
    seenCodes.add(codeKey);
    nextCodes.push(code);
  }

  if (nextCodes.length) {
    entries.push({
      code: nextCodes.join(" / "),
      label: normalizedLabel,
    });
  }
}

/** How many of a snapshot row one unit of the quotation line holds (accessory / modular / linked quantity); 1 when not given. */
function entryQuantity(record: Record<string, unknown>) {
  const value = typeof record.qty === "number" ? record.qty : typeof record.qty === "string" ? Number(record.qty) : NaN;
  return Number.isFinite(value) && value > 0 ? value : 1;
}

function supplierCodeLabel(record: Record<string, unknown>, fallback: string) {
  return stringFromRecord(record, [
    "item_name",
    "display_name",
    "variant_name",
    "label",
    "template_name",
    "group_name",
    "component_name",
    "name",
  ]) ?? fallback;
}

function compactSupplierCodeLabel(value: string | null | undefined, fallback: string) {
  const normalized = value?.trim() || fallback;
  return normalized
    .replace(/\s*\/\s*/g, " / ")
    .replace(/\s+/g, " ")
    .trim();
}

export function collectSupplierCodeSummary(sourceData: unknown): SupplierCodeEntry[] {
  const itemRecord = isRecord(sourceData) && "source_component_data" in sourceData ? sourceData : null;
  const sourceRecord = itemRecord && isRecord(itemRecord.source_component_data)
    ? itemRecord.source_component_data
    : isRecord(sourceData)
      ? sourceData
      : null;
  if (!sourceRecord) return [];

  const entries: SupplierCodeEntry[] = [];
  const seenEntries = new Set<string>();
  const seenCodes = new Set<string>();

  const desking = isRecord(sourceRecord.desking) ? sourceRecord.desking : null;
  if (desking) {
    addSupplierCodeEntries(
      entries,
      seenEntries,
      seenCodes,
      stringFromRecord(desking, ["base_supplier_price_list_code"]),
      "Base",
    );
    addSupplierCodeEntries(
      entries,
      seenEntries,
      seenCodes,
      stringFromRecord(desking, ["additional_supplier_price_list_code"]),
      "Additional",
    );
  }

  const variantPricing = isRecord(sourceRecord.variant_pricing) ? sourceRecord.variant_pricing : null;
  if (variantPricing) {
    addSupplierCodeEntries(
      entries,
      seenEntries,
      seenCodes,
      stringFromRecord(variantPricing, ["supplier_price_list_code"]),
      "Main",
      { parts: supplierCodeEntryParts(variantPricing.price_components) },
    );
  }

  // Native System / Base: its own supplier code, labelled "System". The selected_options mirror entry is skipped below.
  const systemPricing = isRecord(sourceRecord.system_pricing) ? sourceRecord.system_pricing : null;
  const systemRow = systemPricing && isRecord(systemPricing.row) ? systemPricing.row : null;
  if (systemRow) {
    addSupplierCodeEntries(
      entries,
      seenEntries,
      seenCodes,
      stringFromRecord(systemRow, ["supplier_price_list_code"]),
      "System",
    );
  }

  const modularPricing = isRecord(sourceRecord.modular_pricing) ? sourceRecord.modular_pricing : null;
  const modularItems = modularPricing && Array.isArray(modularPricing.items) ? modularPricing.items : [];
  for (const item of modularItems) {
    if (!isRecord(item)) continue;
    addSupplierCodeEntries(
      entries,
      seenEntries,
      seenCodes,
      stringFromRecord(item, ["supplier_price_list_code"]),
      compactSupplierCodeLabel(supplierCodeLabel(item, "Modular item"), "Modular"),
      { parts: supplierCodeEntryParts(item.price_components, entryQuantity(item)) },
    );
  }

  const categoryPricing = isRecord(sourceRecord.category_pricing) ? sourceRecord.category_pricing : null;
  const selectedRow = categoryPricing && isRecord(categoryPricing.selected_row) ? categoryPricing.selected_row : null;
  if (selectedRow) {
    addSupplierCodeEntries(
      entries,
      seenEntries,
      seenCodes,
      stringFromRecord(selectedRow, ["supplier_price_list_code"]),
      "Main",
      { parts: supplierCodeEntryParts(selectedRow.price_components) },
    );
  }

  const addOns = isRecord(sourceRecord.add_ons) ? sourceRecord.add_ons : null;
  const addOnGroups = addOns && Array.isArray(addOns.groups) ? addOns.groups : [];
  for (const group of addOnGroups) {
    if (!isRecord(group)) continue;
    const items = Array.isArray(group.items) ? group.items : [];
    for (const item of items) {
      if (!isRecord(item)) continue;
      addSupplierCodeEntries(
        entries,
        seenEntries,
        seenCodes,
        stringFromRecord(item, ["supplier_price_list_code"]),
        compactSupplierCodeLabel(supplierCodeLabel(item, "Accessory"), "Accessory"),
        { parts: supplierCodeEntryParts(item.price_components, entryQuantity(item)) },
      );
    }
  }

  const linkedProducts = isRecord(sourceRecord.linked_products) ? sourceRecord.linked_products : null;
  const linkedItems = linkedProducts && Array.isArray(linkedProducts.items) ? linkedProducts.items : [];
  for (const item of linkedItems) {
    if (!isRecord(item)) continue;
    addSupplierCodeEntries(
      entries,
      seenEntries,
      seenCodes,
      stringFromRecord(item, ["supplier_price_list_code"]),
      compactSupplierCodeLabel(supplierCodeLabel(item, "Linked product"), "Linked product"),
      { parts: supplierCodeEntryParts(item.price_components, entryQuantity(item)) },
    );

    const accessories = Array.isArray(item.accessories) ? item.accessories : [];
    for (const accessory of accessories) {
      if (!isRecord(accessory)) continue;
      addSupplierCodeEntries(
        entries,
        seenEntries,
        seenCodes,
        stringFromRecord(accessory, ["supplier_price_list_code"]),
        compactSupplierCodeLabel(supplierCodeLabel(accessory, "Add-on"), "Add-on"),
        { parts: supplierCodeEntryParts(accessory.price_components, entryQuantity(accessory)) },
      );
    }
  }

  const selectedOptions = [
    ...arrayRecords(sourceRecord.selected_options),
    ...arrayRecords(sourceRecord.selected_options_snapshot),
    ...arrayRecords(itemRecord?.selected_options_snapshot),
  ];
  for (const option of selectedOptions) {
    if (option.item_type === "system_pricing") continue;
    addSupplierCodeEntries(
      entries,
      seenEntries,
      seenCodes,
      stringFromRecord(option, ["supplier_price_list_code", "component_code"]),
      compactSupplierCodeLabel(supplierCodeLabel(option, "Option"), "Option"),
      { parts: supplierCodeEntryParts(option.price_components, entryQuantity(option)) },
    );

    const selectedVariant = isRecord(option.selected_variant) ? option.selected_variant : null;
    if (selectedVariant) {
      addSupplierCodeEntries(
        entries,
        seenEntries,
        seenCodes,
        stringFromRecord(selectedVariant, ["supplier_price_list_code"]),
        compactSupplierCodeLabel(supplierCodeLabel(selectedVariant, "Option"), "Option"),
        { parts: supplierCodeEntryParts(selectedVariant.price_components) },
      );
    }

    const accessories = Array.isArray(option.accessories) ? option.accessories : [];
    for (const accessory of accessories) {
      if (!isRecord(accessory)) continue;
      addSupplierCodeEntries(
        entries,
        seenEntries,
        seenCodes,
        stringFromRecord(accessory, ["supplier_price_list_code"]),
        compactSupplierCodeLabel(supplierCodeLabel(accessory, "Add-on"), "Add-on"),
        { parts: supplierCodeEntryParts(accessory.price_components, entryQuantity(accessory)) },
      );
    }
  }

  addSupplierCodeEntries(
    entries,
    seenEntries,
    seenCodes,
    stringFromRecord(sourceRecord, ["supplier_price_list_code"]),
    "Main",
    { skipSeenCodes: true },
  );

  return entries;
}

export { formatSupplierCodeSummary, type SupplierCodeEntry } from "./supplier-code-summary";

/** The line's supplier codes for one unit; a row with parts lists every part (Purchase Order, RFQ only). */
export function supplierPriceListCodeFromSourceData(sourceData: unknown, lineQuantity = 1) {
  const entries = collectSupplierCodeSummary(sourceData);

  if (!entries.length) {
    return null;
  }

  return formatSupplierCodeSummary(entries, lineQuantity);
}

export function isDocumentItem(item: Pick<DerivedDocumentItem, "item_type" | "line_style" | "is_active">) {
  if (!item.is_active) return false;
  if (["heading", "note", "blank", "subtotal"].includes(item.item_type)) return false;
  if (["heading", "note", "no_quote"].includes(item.line_style)) return false;
  return true;
}

export function projectContactLine(project?: DerivedDocumentProject | null) {
  return [
    project?.attention_to ? `Attn: ${project.attention_to}` : null,
    project?.attention_mobile ? `Mob: ${project.attention_mobile}` : null,
    project?.attention_landline ? `Tel: ${project.attention_landline}` : null,
    project?.attention_email ? `Email: ${project.attention_email}` : null,
    project?.po_box ? `PO Box: ${project.po_box}` : null,
  ]
    .filter(Boolean)
    .join(" / ");
}

export function itemGroupLabel(item: Pick<DerivedDocumentItem, "supplier_name_snapshot" | "brand_name_snapshot">) {
  const supplier = item.supplier_name_snapshot?.trim();
  if (supplier) {
    return { label: supplier, type: "Supplier" as const };
  }

  const brand = item.brand_name_snapshot?.trim();
  if (brand) {
    return { label: brand, type: "Brand" as const };
  }

  return { label: "Unassigned Supplier", type: "Unassigned Supplier" as const };
}

export function preferredItemImageUrl(item: Pick<DerivedDocumentItem, "id">, imageUrlByItemId: Map<string, string | null>) {
  return imageUrlByItemId.get(item.id) ?? null;
}

/**
 * projectScope: the Project's documents (purchase order, RFQ, order confirmation, delivery note) read the Project's frozen copy when it has one.
 * The quotation's own exports leave it off and read the live quotation.
 */
export async function loadQuotationDerivedDocumentData(id: string, options: { projectScope?: boolean } = {}): Promise<DerivedDocumentData | null> {
  const supabase = await createSupabaseClient();
  const companyProfile = await getCompanyProfile();
  const scope = options.projectScope
    ? await loadProjectScope<DerivedDocumentItem, DerivedDocumentSection, DerivedDocumentQuotation>(supabase, id, {
        headerColumns: "id,client_id,project_id,quotation_no,revision_no,title,quotation_date,currency,subtotal,discount_total,vat_percent,vat_amount,grand_total,payment_terms,validity,delivery_terms,warranty_terms,notes,legacy_reference,option_no,layout_settings,overall_discount_type,overall_discount_value",
        sectionColumns: "id,section_title,section_notes,parent_section_id,section_kind,sort_order,is_active",
        sectionOrder: [["sort_order", true], ["section_title", true]],
        itemColumns: "id,section_id,item_type,source_component_data,manual_serial,item_code_snapshot,item_name_snapshot,brand_name_snapshot,category_name_snapshot,specified_image_url_snapshot,proposed_image_url_snapshot,specification_snapshot,finish_selections_snapshot,selected_options_snapshot,room_name_snapshot,model_snapshot,finish_snapshot,size_snapshot,origin_snapshot,supplier_name_snapshot,qty,unit_label,unit_price,net_total,currency,sort_order,is_optional,include_in_total,is_rate_only,line_style,is_active,notes",
        itemOrder: [["sort_order", true], ["id", true]],
      })
    : null;
  const { data: quotation, error: quotationError } = scope
    ? { data: scope.header, error: null }
    : await supabase
        .from("quotations")
        .select("id,client_id,project_id,quotation_no,revision_no,title,quotation_date,currency,subtotal,discount_total,vat_percent,vat_amount,grand_total,payment_terms,validity,delivery_terms,warranty_terms,notes,legacy_reference,option_no,layout_settings,overall_discount_type,overall_discount_value")
        .eq("id", id)
        .maybeSingle<DerivedDocumentQuotation>();

  if (quotationError) {
    console.error("DERIVED DOCUMENT QUOTATION ERROR", (quotationError as { message: string }).message);
  }

  if (!quotation) return null;

  const projectId = validUuidOrNull(quotation.project_id);
  const [
    clientResponse,
    projectResponse,
    sectionsResponse,
    itemsResponse,
  ] = await Promise.all([
    supabase
      .from("clients")
      .select("id,client_number,company_name")
      .eq("id", quotation.client_id)
      .maybeSingle<DerivedDocumentClient>(),
    projectId
      ? supabase
          .from("projects")
          .select("id,project_name,project_year,project_code,location,attention_to,attention_mobile,attention_landline,attention_email,po_box,project_address")
          .eq("id", projectId)
          .maybeSingle<DerivedDocumentProject>()
      : Promise.resolve({ data: null }),
    scope
      ? Promise.resolve({ data: scope.sections })
      : supabase
          .from("quotation_sections")
          .select("id,section_title,section_notes,parent_section_id,section_kind,sort_order,is_active")
          .eq("quotation_id", id)
          .eq("is_active", true)
          .order("sort_order", { ascending: true })
          .order("section_title", { ascending: true })
          .returns<DerivedDocumentSection[]>(),
    scope
      ? Promise.resolve({ data: scope.items })
      : supabase
          .from("quotation_items")
          .select("id,section_id,item_type,source_component_data,manual_serial,item_code_snapshot,item_name_snapshot,brand_name_snapshot,category_name_snapshot,specified_image_url_snapshot,proposed_image_url_snapshot,specification_snapshot,finish_selections_snapshot,selected_options_snapshot,room_name_snapshot,model_snapshot,finish_snapshot,size_snapshot,origin_snapshot,supplier_name_snapshot,qty,unit_label,unit_price,net_total,currency,sort_order,is_optional,include_in_total,is_rate_only,line_style,is_active,notes")
          .eq("quotation_id", id)
          .eq("is_active", true)
          .order("sort_order", { ascending: true })
          .order("id", { ascending: true })
          .returns<DerivedDocumentItem[]>(),
  ]);

  const activeItems = (itemsResponse.data ?? []).filter(isDocumentItem);
  const resolvedDocumentSetup = resolveDocumentSetup({
    client: clientResponse.data ?? null,
    project: projectResponse.data ?? null,
    quotation,
  });
  const resolvedProject = projectResponse.data
    ? {
        ...projectResponse.data,
        attention_email: resolvedDocumentSetup.header.contactEmail || projectResponse.data.attention_email,
        attention_landline: resolvedDocumentSetup.header.telephone || projectResponse.data.attention_landline,
        attention_mobile: resolvedDocumentSetup.header.contactPhone || projectResponse.data.attention_mobile,
        attention_to: resolvedDocumentSetup.header.contactName || projectResponse.data.attention_to,
        location: resolvedDocumentSetup.header.location || projectResponse.data.location,
        po_box: resolvedDocumentSetup.header.poBox || projectResponse.data.po_box,
        project_address: resolvedDocumentSetup.header.projectAddress || projectResponse.data.project_address,
        project_name: resolvedDocumentSetup.header.reference || projectResponse.data.project_name,
      }
    : {
        id: "document-setup",
        attention_email: resolvedDocumentSetup.header.contactEmail || null,
        attention_landline: resolvedDocumentSetup.header.telephone || null,
        attention_mobile: resolvedDocumentSetup.header.contactPhone || null,
        attention_to: resolvedDocumentSetup.header.contactName || null,
        location: resolvedDocumentSetup.header.location || null,
        po_box: resolvedDocumentSetup.header.poBox || null,
        project_address: resolvedDocumentSetup.header.projectAddress || null,
        project_code: null,
        project_name: resolvedDocumentSetup.header.reference,
        project_year: null,
      };
  const images = activeItems.map((item) => [
    item.id, item.proposed_image_url_snapshot ?? item.specified_image_url_snapshot,
  ] as const);
  const resolveImages = await signDocumentImages(supabase.storage, images, "DERIVED DOCUMENT IMAGE SIGN ERROR");
  const imageUrlByItemId = new Map(resolveImages(images));

  const itemsBySection = new Map<string, DerivedDocumentItem[]>();

  for (const item of activeItems) {
    const key = item.section_id ?? "unsectioned";
    itemsBySection.set(key, [...(itemsBySection.get(key) ?? []), item]);
  }

  const sections = [
    ...(sectionsResponse.data ?? []),
    ...(itemsBySection.has("unsectioned")
      ? [{
          id: "unsectioned",
          section_title: "General Items",
          section_notes: null,
          parent_section_id: null,
          section_kind: "sub" as const,
          sort_order: 999999,
          is_active: true,
        }]
      : []),
  ];

  return {
    client: clientResponse.data ?? null,
    companyProfile,
    imageUrlByItemId,
    items: activeItems,
    project: resolvedProject,
    quotation,
    sections,
  };
}

function validUuidOrNull(value: string | null | undefined) {
  const trimmed = value?.trim();

  return trimmed && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(trimmed)
    ? trimmed
    : null;
}
