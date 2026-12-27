import { LINE_RECIPE_FORM_FIELD, buildLineConfigurationRecipe, parseLineConfigurationRecipe } from "./saved-setups/line-recipe";
import type { SavedSetupPlainState } from "./saved-setups/recipe";

/**
 * Quote picks: Claude's chosen products for a quotation, grouped in sections (floor, room). PURE.
 * Nothing here holds a client name or a quote number. Prices are what Claude saw; the app recalculates when it adds the lines.
 */
export type QuotePickItem = {
  template_id: string;
  name: string;
  qty: number;
  variant_row_id?: string;
  category_row_id?: string;
  price_column?: string;
  workstation_size_id?: string;
  accessory_quantities?: Record<string, number>;
  /** Parts of a build (starter / intermediate row id to quantity). */
  modular_quantities?: Record<string, number>;
  /** Linked products inside this line (screen, pedestal): link id, quantity and the child's choice. */
  linked?: Array<{ link_id: string; qty: number; variant_row_id?: string; category_row_id?: string; price_column?: string; accessory_quantities?: Record<string, number> }>;
  /** Finishes picked from the product's linked material groups (same brand only), by link and material id. Names are for the review table. */
  finishes?: Array<{ link_id: string; material_id: string; group?: string; name?: string; code?: string | null }>;
  /** A line discount set after the app adds the product (for example the discount this client got before). */
  discount?: QuotePickDiscount;
  /** The client history row this pick was rebuilt from, for the review table only. */
  history_id?: string;
  /** What Claude saw, for the review table only. */
  unit_price_aed?: number | null;
  unit_price?: string;
  note?: string;
};
export type QuotePickDiscount = { type: "percent" | "amount"; value: number };
/**
 * A manual item that is not in the Product Library (a local desk, a special piece). It becomes an ordinary manual row, the same
 * as the builder's "+ Item Row": name, code, brand, specification, size, unit, qty, the price the person gave and an optional
 * discount. Its picture (optional) is uploaded by Claude into the draft's private image folder under `key` and copied into the
 * quotation when the row is added.
 */
export type QuotePickCustom = {
  key: string;
  name: string;
  brand?: string;
  code?: string;
  specification?: string;
  size?: string;
  unit?: string;
  qty: number;
  /** The unit price the person gave, in `currency`. */
  unit_price: number;
  currency: string;
  discount?: QuotePickDiscount;
  note?: string;
};
/** A manual item quoted to this client before (client history): added with its old price, discount and picture. */
export type QuotePickHistory = { history_id: string; name: string; qty?: number; unit_price?: number; currency?: string; note?: string };
export type QuotePickSection = { title: string; kind: "main" | "sub"; items: QuotePickItem[]; custom?: QuotePickCustom[]; history?: QuotePickHistory[] };
/** A product Claude picked that could not be priced; the person adds it by hand. */
export type QuotePickSkipped = { section: string; name: string; qty: number; reason: string; note?: string };
/** A new draft quotation the picks page creates (with the app's own quote number) before adding the picks. */
export type QuotePickNewQuote = {
  /** An existing client; when absent, client_name is created as a new client after a duplicate check. */
  client_id?: string;
  client_name: string;
  reference: string;
  contact_person?: string;
  email?: string;
  phone?: string;
  city?: string;
  location?: string;
  /** The sales person's name as said in chat; the page preselects the matching sales manager. */
  salesperson?: string;
};
/** A picks draft that swaps one existing line for a new pick (another variant, size or finish). */
export type QuotePickReplace = { quotation_id: string; line_id: string; version: string; old_name: string | null; old_qty: number };
/**
 * Claude's changes to products already in a quotation, applied from one link: swap a line for another product or choice (qty may
 * change), add a product into an existing section, or switch a line off. `section` points at the payload section that holds the
 * one pick for that change. Old lines are switched off, never deleted.
 */
export type QuotePickLayoutChange =
  | { type: "replace"; line_id: string; old_name: string | null; old_qty: number; section: number }
  | { type: "add"; section_id: string; section: number }
  | { type: "remove"; line_id: string; old_name: string | null; old_qty: number };
export type QuotePickLayoutChanges = { quotation_id: string; version: string; list: QuotePickLayoutChange[] };
export type QuotePicksPayload = { title: string; budget?: string; sections: QuotePickSection[]; skipped?: QuotePickSkipped[]; new_quote?: QuotePickNewQuote; replace?: QuotePickReplace; changes?: QuotePickLayoutChanges };

/** Same-named sections: a picks section whose title is already a section of the quotation (case and spaces ignored). */
export function duplicateSectionTitles(pickTitles: string[], existingTitles: Array<string | null>): string[] {
  const key = (title: string) => title.trim().replace(/\s+/g, " ").toLowerCase();
  const existing = new Set(existingTitles.filter((title): title is string => Boolean(title?.trim())).map(key));
  return [...new Set(pickTitles.filter((title) => existing.has(key(title))).map((title) => title.trim()))];
}

/** One finish as the app's add action reads it: the same fields the Product Library sends for a recommended finish. */
export type FinishFormRow = {
  link_id: string;
  material_id: string;
  material_group_id: string;
  brand_name: string;
  group_label: string;
  group_sort_order?: number | null;
  material_category: string;
  code: string;
  name: string;
  description: string;
  image_url: string;
  show_in_specification: boolean;
  show_in_quotation: boolean;
};

export function finishFormFields(rows: FinishFormRow[]): Array<[string, string]> {
  const fields: Array<[string, string]> = [];
  rows.forEach((row, index) => {
    fields.push(
      ["finish_id[]", `selected-linked-${row.material_id}-${index}`],
      ["finish_source_type[]", "brand_material"],
      ["finish_source_scope[]", "linked"],
      ["finish_brand_material_id[]", row.material_id],
      ["finish_material_group_id[]", row.material_group_id],
      ["finish_product_template_material_group_id[]", row.link_id],
      ["finish_brand_name[]", row.brand_name],
      ["finish_group_label[]", row.group_label],
      ["finish_group_sort_order[]", row.group_sort_order == null ? "" : String(row.group_sort_order)],
      ["finish_material_category[]", row.material_category],
      ["finish_code[]", row.code],
      ["finish_name[]", row.name],
      ["finish_description[]", row.description],
      ["finish_image_url[]", row.image_url],
      ["finish_sort_order[]", String(index)],
    );
    if (row.show_in_specification) fields.push([`finish_show_in_specification_${index}`, "on"]);
    if (row.show_in_quotation) fields.push([`finish_show_in_quotation_${index}`, "on"]);
  });
  return fields;
}

export const MAX_PICK_SECTIONS = 40;
export const MAX_PICK_ITEMS = 200;
export const MAX_PICK_CUSTOM = 100;
export const CUSTOM_KEY = /^custom-[a-z0-9-]{1,40}$/;

/** Every entry of a section: library products, manual items and client-history items. */
export function sectionEntryCount(section: { items: unknown[]; custom?: unknown[]; history?: unknown[] }): number {
  return section.items.length + (section.custom?.length ?? 0) + (section.history?.length ?? 0);
}

export function parseQuotePicksPayload(value: unknown): QuotePicksPayload | null {
  if (!value || typeof value !== "object") return null;
  const payload = value as Partial<QuotePicksPayload>;
  if (typeof payload.title !== "string" || !Array.isArray(payload.sections)) return null;
  for (const section of payload.sections) {
    if (!section || typeof section.title !== "string" || !Array.isArray(section.items)) return null;
    if (section.custom !== undefined && !Array.isArray(section.custom)) return null;
    if (section.history !== undefined && !Array.isArray(section.history)) return null;
  }
  return payload as QuotePicksPayload;
}

/**
 * Where a picks section goes in the quotation. In the builder a main section is only a header (a floor or a building): its
 * own products are not shown. So a main section that holds products is added as a section of its own (a sub section with no
 * parent), which shows its rows; a main section without products stays a header for the sub sections after it.
 */
export type PickSectionPlacement = "main" | "sub" | "standalone";
export function pickSectionPlacement(section: { kind: string; items: unknown[]; custom?: unknown[]; history?: unknown[] }): PickSectionPlacement {
  if (section.kind === "main") return sectionEntryCount(section) ? "standalone" : "main";
  return "sub";
}

/** Splits a quantity into n parts as evenly as possible (the first parts take the remainder). */
export function spread(total: number, parts: number): number[] {
  const base = Math.floor(total / parts);
  return Array.from({ length: parts }, (_, index) => base + (index < total % parts ? 1 : 0));
}

type PickLink = NonNullable<QuotePickItem["linked"]>[number];

/**
 * The linked product instances of a pick, as the add action receives them. The add action takes accessories only on a linked
 * product of quantity 1 (the builder handles more). When the link allows several, 4 screens with 4 brackets go in as 4 screens
 * of 1 with their brackets spread over them: same items, same total.
 */
export function linkedInstances(pick: QuotePickItem, multipleLinkIds?: ReadonlySet<string>) {
  const result: Array<{ link: PickLink; instanceId: string; qty: number; accessories: Record<string, number> }> = [];
  for (const link of pick.linked ?? []) {
    if (!Number.isInteger(link.qty) || link.qty <= 0) continue;
    const accessories = Object.entries(link.accessory_quantities ?? {}).filter(([, qty]) => Number.isInteger(qty) && qty > 0);
    const split = link.qty > 1 && accessories.length > 0 && multipleLinkIds?.has(link.link_id) === true && link.qty <= 50;
    const instances = split ? link.qty : 1;
    const shares = accessories.map(([accessoryId, qty]) => [accessoryId, spread(qty, instances)] as const);
    for (let index = 0; index < instances; index += 1) {
      const instanceId = index === 0 ? `${link.link_id}-default` : `linked-instance-claude-${link.link_id}-${index + 1}`;
      result.push({ link, instanceId, qty: split ? 1 : link.qty, accessories: Object.fromEntries(shares.filter(([, parts]) => parts[index] > 0).map(([id, parts]) => [id, parts[index]])) });
    }
  }
  return result;
}

/**
 * The configuration_recipe form field the Product Library sends with every product, built from the same choices as
 * addProductFormFields. The builder needs it on the line to offer Reconfigure (change variant, size, finish or image by hand).
 * Returns no field when the recipe does not pass the app's own check, exactly like the Product Library.
 */
export function pickConfigurationRecipeField(pick: QuotePickItem, input: { variantGroupId?: string | null; categoryGroupId?: string | null; multipleLinkIds?: ReadonlySet<string>; finishes?: FinishFormRow[] }): Array<[string, string]> {
  const instances = linkedInstances(pick, input.multipleLinkIds);
  const linkIds = [...new Set(instances.map((instance) => instance.link.link_id))];
  const state: SavedSetupPlainState = {
    templateId: pick.template_id,
    variantRowId: pick.variant_row_id ?? null,
    variantGroupId: pick.variant_row_id ? input.variantGroupId ?? null : null,
    categoryGroupId: pick.category_row_id ? input.categoryGroupId ?? null : null,
    categoryRowId: pick.category_row_id ?? null,
    fabricCategory: pick.price_column ?? null,
    workstationSizeId: pick.workstation_size_id ?? null,
    modularQuantities: Object.fromEntries(Object.entries(pick.modular_quantities ?? {}).filter(([, qty]) => Number.isInteger(qty) && qty > 0)),
    pricingAccessoryQuantities: Object.fromEntries(Object.entries(pick.accessory_quantities ?? {}).filter(([, qty]) => Number.isInteger(qty) && qty > 0)),
    componentAccessoryQuantities: {},
    finishes: (input.finishes ?? []).map((row, index) => ({
      id: `selected-linked-${row.material_id}-${index}`, source_type: "brand_material", source_scope: "linked", brand_material_id: row.material_id,
      material_group_id: row.material_group_id, product_template_material_group_id: row.link_id, brand_name: row.brand_name, group_label: row.group_label,
      ...(row.group_sort_order == null ? {} : { group_sort_order: row.group_sort_order }), material_category: row.material_category,
      finish_code: row.code, finish_name: row.name, finish_description: row.description, finish_image_url: row.image_url,
      show_in_quotation: row.show_in_quotation, show_in_specification: row.show_in_specification, sort_order: index,
    })),
    selectedImage: null,
    linkedInstances: Object.fromEntries(linkIds.map((linkId) => [linkId, instances.filter((instance) => instance.link.link_id === linkId).map((instance) => instance.instanceId)])),
    linkedSelections: Object.fromEntries(instances.map((instance) => [`${instance.link.link_id}:${instance.instanceId}`, {
      variantRowId: instance.link.variant_row_id ?? null,
      categoryId: instance.link.category_row_id ?? null,
      fabricCategory: instance.link.price_column ?? null,
      quantity: instance.qty,
      accessoryQuantities: instance.accessories,
    }])),
    specificationEdited: false,
    editedSpecification: null,
  };
  const recipe = buildLineConfigurationRecipe(state);
  return parseLineConfigurationRecipe(recipe, pick.template_id) ? [[LINE_RECIPE_FORM_FIELD, JSON.stringify(recipe)]] : [];
}

/** The fields the app's "add product" action reads, for one pick (quantity is set afterwards). */
export function addProductFormFields(pick: QuotePickItem, input: { quotationId: string; sectionId: string; variantGroupId?: string | null; categoryGroupId?: string | null; modularGroupOf?: (rowId: string) => string | null; defaultComponentIds: string[]; multipleLinkIds?: ReadonlySet<string> }): Array<[string, string]> {
  const fields: Array<[string, string]> = [
    ["quotation_id", input.quotationId],
    ["section_id", input.sectionId],
    ["template_id", pick.template_id],
  ];
  if (pick.variant_row_id) {
    fields.push(["variant_pricing_row_id", pick.variant_row_id]);
    if (input.variantGroupId) fields.push(["variant_pricing_group_id", input.variantGroupId]);
  }
  if (pick.category_row_id) {
    fields.push(["category_pricing_row_id", pick.category_row_id]);
    if (input.categoryGroupId) fields.push(["category_pricing_group_id", input.categoryGroupId]);
  }
  if (pick.price_column) fields.push(["category_pricing_category", pick.price_column]);
  if (pick.workstation_size_id) fields.push(["desking_size_id", pick.workstation_size_id]);
  for (const [id, qty] of Object.entries(pick.modular_quantities ?? {})) {
    if (!Number.isInteger(qty) || qty <= 0) continue;
    const group = input.modularGroupOf?.(id);
    fields.push(["modular_item_selection", group ? `${group}:${id}:${qty}` : `${id}:${qty}`]);
  }
  for (const instance of linkedInstances(pick, input.multipleLinkIds)) {
    const link = instance.link;
    fields.push(["linked_product_selection", JSON.stringify({ linkId: link.link_id, instanceId: instance.instanceId, qty: instance.qty, categoryRowId: link.category_row_id ?? "", category: link.price_column ?? "", variantRowId: link.variant_row_id ?? "", label: "" })]);
    for (const [accessoryId, qty] of Object.entries(instance.accessories)) fields.push(["linked_product_accessory_qty", JSON.stringify({ linkId: link.link_id, instanceId: instance.instanceId, accessoryId, qty })]);
  }
  for (const [id, qty] of Object.entries(pick.accessory_quantities ?? {})) if (Number.isInteger(qty) && qty > 0) fields.push(["accessory_pricing_qty", `${id}:${qty}`]);
  for (const id of input.defaultComponentIds) fields.push(["selected_component_id", id]);
  return fields;
}

/** The group that holds a row id in a pricing column (variant_pricing or category_pricing), or null. */
export function groupOfRow(pricing: unknown, rowId: string | undefined): string | null {
  if (!rowId) return null;
  for (const group of Array.isArray(pricing) ? pricing as Array<{ id?: unknown; items?: unknown }> : []) {
    if (Array.isArray(group.items) && group.items.some((row) => (row as { id?: unknown })?.id === rowId) && typeof group.id === "string") return group.id;
  }
  return null;
}

/** Reads the message a server action put in its redirect URL ("…?message=Product%20added…"). */
export function redirectMessage(error: unknown): { url: string; message: string } | null {
  const digest = (error as { digest?: unknown } | null)?.digest;
  if (typeof digest !== "string" || !digest.startsWith("NEXT_REDIRECT")) return null;
  const url = digest.split(";")[2] ?? "";
  try {
    return { url, message: new URL(url, "https://x.invalid").searchParams.get("message") ?? "" };
  } catch {
    return { url, message: "" };
  }
}

/** One short line for the builder's notice. */
export function quotePicksSummary(run: { added: number; problems: Array<{ name: string; reason: string }> }, addByHand: string[]): string {
  const manual = [...run.problems.map((problem) => `${problem.name} (${problem.reason})`), ...addByHand];
  const head = `Claude's picks: ${run.added} item${run.added === 1 ? "" : "s"} added.`;
  if (!manual.length) return head;
  const list = manual.slice(0, 6).join("; ");
  return `${head} Add by hand: ${list}${manual.length > 6 ? ` and ${manual.length - 6} more` : ""}.`.slice(0, 900);
}

/**
 * The fields the app's own row autosave reads to fill a new manual row (the row itself is made by the app's blank-row action).
 * Same-currency price goes straight in; a price in another currency goes in as 0 so no unconverted number reaches the totals.
 */
export function customRowFields(item: QuotePickCustom, quoteCurrency: string | null | undefined): { fields: Array<[string, string]>; currencyMismatch: boolean } {
  const quote = (quoteCurrency || "AED").trim().toUpperCase();
  const mismatch = item.currency.trim().toUpperCase() !== quote;
  const discount = item.discount && item.discount.value > 0 && !mismatch ? item.discount : null;
  const fields: Array<[string, string]> = [
    ["item_name_snapshot", item.name],
    ["item_code_snapshot", item.code ?? ""],
    ["specification_snapshot", item.specification ?? ""],
    ["size_snapshot", item.size ?? ""],
    ["unit_label", item.unit?.trim() || "Pc"],
    ["qty", String(item.qty)],
    ["unit_price", String(mismatch ? 0 : item.unit_price)],
    ["discount_type", discount?.type ?? "amount"],
    ["discount_value", String(discount?.value ?? 0)],
  ];
  return { fields, currencyMismatch: mismatch };
}
