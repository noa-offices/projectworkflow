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
  /** What Claude saw, for the review table only. */
  unit_price_aed?: number | null;
  unit_price?: string;
  note?: string;
};
export type QuotePickSection = { title: string; kind: "main" | "sub"; items: QuotePickItem[] };
/** A product Claude picked that could not be priced; the person adds it by hand. */
export type QuotePickSkipped = { section: string; name: string; qty: number; reason: string; note?: string };
export type QuotePicksPayload = { title: string; budget?: string; sections: QuotePickSection[]; skipped?: QuotePickSkipped[] };

export const MAX_PICK_SECTIONS = 40;
export const MAX_PICK_ITEMS = 200;

export function parseQuotePicksPayload(value: unknown): QuotePicksPayload | null {
  if (!value || typeof value !== "object") return null;
  const payload = value as Partial<QuotePicksPayload>;
  if (typeof payload.title !== "string" || !Array.isArray(payload.sections)) return null;
  for (const section of payload.sections) {
    if (!section || typeof section.title !== "string" || !Array.isArray(section.items)) return null;
  }
  return payload as QuotePicksPayload;
}

/** The fields the app's "add product" action reads, for one pick (quantity is set afterwards). */
export function addProductFormFields(pick: QuotePickItem, input: { quotationId: string; sectionId: string; variantGroupId?: string | null; categoryGroupId?: string | null; modularGroupOf?: (rowId: string) => string | null; defaultComponentIds: string[] }): Array<[string, string]> {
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
  for (const link of pick.linked ?? []) {
    if (!Number.isInteger(link.qty) || link.qty <= 0) continue;
    const instanceId = `${link.link_id}-default`;
    fields.push(["linked_product_selection", JSON.stringify({ linkId: link.link_id, instanceId, qty: link.qty, categoryRowId: link.category_row_id ?? "", category: link.price_column ?? "", variantRowId: link.variant_row_id ?? "", label: "" })]);
    for (const [accessoryId, qty] of Object.entries(link.accessory_quantities ?? {})) if (Number.isInteger(qty) && qty > 0) fields.push(["linked_product_accessory_qty", JSON.stringify({ linkId: link.link_id, instanceId, accessoryId, qty })]);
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
  const head = `Claude's picks: ${run.added} product${run.added === 1 ? "" : "s"} added.`;
  if (!manual.length) return head;
  const list = manual.slice(0, 6).join("; ");
  return `${head} Add by hand: ${list}${manual.length > 6 ? ` and ${manual.length - 6} more` : ""}.`.slice(0, 900);
}
