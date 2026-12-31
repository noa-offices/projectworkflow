import type { SupabaseClient } from "@supabase/supabase-js";
import { galleryAed, isCurrencyRate, type CurrencyRates } from "../products/gallery/gallery-aed";
import { priceRecipe, type GalleryPriceComponent, type GalleryPriceLink, type GalleryPriceTemplate } from "../products/gallery/gallery-price";
import { brandPriceTargets } from "../products/supplier-price-targets";
import type { ProductPriceInput } from "../products/supplier-price-contracts";
import { searchTerm } from "./format";
import { CUSTOM_KEY, duplicateSectionTitles, groupOfRow, MAX_PICK_CUSTOM, MAX_PICK_ITEMS, MAX_PICK_SECTIONS, type QuotePickCustom, type QuotePickDiscount, type QuotePickHistory, type QuotePickItem, type QuotePickLayoutChanges, type QuotePickNewQuote, type QuotePickReplace, type QuotePickSection, type QuotePickSkipped, type QuotePicksPayload } from "../products/quote-picks-draft";
import { allowedMaterials, gradeMismatch, priceColumnsOf, productFinishLinks, type FinishLink } from "./finishes";
import { clientNameMatches } from "./clients";
import { materialDisplayCategory } from "../products/material-classification";

/**
 * Phase 2, step 1: help Claude pick products for a quotation. Read only; nothing is saved.
 * find_quote_products lists the active products of a category with a "from" price in AED and a price band (entry / mid / premium)
 * inside that list. price_quote_item prices one exact configuration with the same pricing code the Product Gallery uses.
 */
const PAGE = 40;
const PRICE_COLUMNS = "id,brand_id,template_name,internal_selection_name,item_code,is_active,lifecycle_status,currency,default_unit_price,pricing_version,variant_pricing,category_pricing,accessory_pricing,desking_size_pricing,origin,sub_category_id,main_category_id";
type TemplateRow = GalleryPriceTemplate & ProductPriceInput & { internal_selection_name: string | null; item_code: string | null; origin: string | null; sub_category_id: string | null; main_category_id: string | null };
export type Band = "entry" | "mid" | "premium";

async function loadRates(client: SupabaseClient): Promise<CurrencyRates> {
  const { data, error } = await client.from("currency_default_rates").select("currency,rate_to_aed");
  if (error || !Array.isArray(data)) return {};
  return Object.fromEntries((data as Array<{ currency: string; rate_to_aed: number }>).filter((row) => isCurrencyRate(row.rate_to_aed)).map((row) => [row.currency, row.rate_to_aed]));
}

/** The lowest main price of a product (accessories and components left out), as currency and amount. */
export function fromPrice(template: ProductPriceInput): { currency: string; amount: number } | null {
  try {
    const lines = brandPriceTargets([template], [], { includeCodeless: true })
      .filter((line) => line.architecture !== "accessory_pricing" && line.architecture !== "product_components" && typeof line.price === "number" && line.price > 0);
    if (!lines.length) return null;
    const lowest = lines.reduce((min, line) => (line.price as number) < (min.price as number) ? line : min);
    return { currency: lowest.currency, amount: lowest.price as number };
  } catch {
    return null;
  }
}

/** Entry / mid / premium by thirds of the priced products in one list. Products without a price get no band. */
export function priceBands(prices: Array<number | null>): Array<Band | null> {
  const sorted = prices.filter((price): price is number => typeof price === "number").sort((a, b) => a - b);
  if (!sorted.length) return prices.map(() => null);
  const cut1 = sorted[Math.floor(sorted.length / 3)] ?? sorted[0];
  const cut2 = sorted[Math.floor((sorted.length * 2) / 3)] ?? sorted[sorted.length - 1];
  return prices.map((price) => price === null ? null : sorted.length < 3 ? "mid" : price < cut1 ? "entry" : price < cut2 ? "mid" : "premium");
}

/** A grade or category column given by its label ("Grade A") or its id ("grade-a"); the stored id is what prices use. */
export function priceColumnId(categoryPricing: unknown, value: string): string {
  const wanted = value.trim().toLowerCase();
  for (const group of Array.isArray(categoryPricing) ? categoryPricing : []) {
    for (const column of Array.isArray((group as { price_columns?: unknown }).price_columns) ? (group as { price_columns: Array<{ id?: unknown; label?: unknown }> }).price_columns : []) {
      if (typeof column.id === "string" && (column.id.toLowerCase() === wanted || (typeof column.label === "string" && column.label.trim().toLowerCase() === wanted))) return column.id;
    }
  }
  return value.trim();
}

/** Linked product choice inside one quotation line (one instance per link). */
export type QuotePickLinked = { link_id: string; qty: number; variant_row_id?: string; category_row_id?: string; price_column?: string; accessory_quantities?: Record<string, number> };

export function linkedInstanceId(linkId: string): string {
  return `${linkId}-default`;
}

/** The recipe's linked selections, keyed linkId:instanceId like the Product Gallery. */
export function linkedRecipeSelections(linked: QuotePickLinked[]) {
  return Object.fromEntries(linked.filter((choice) => Number.isInteger(choice.qty) && choice.qty > 0).map((choice) => [`${choice.link_id}:${linkedInstanceId(choice.link_id)}`, {
    ...(choice.variant_row_id ? { variant_row_id: choice.variant_row_id } : {}),
    ...(choice.category_row_id ? { category_id: choice.category_row_id } : {}),
    ...(choice.price_column ? { fabric_category: choice.price_column } : {}),
    instance_quantity: choice.qty,
    accessory_quantities: Object.fromEntries(Object.entries(choice.accessory_quantities ?? {}).filter(([, qty]) => Number.isInteger(qty) && qty > 0)),
  }]));
}

/** "yes" when the chosen row's text says a screen is included, "no" when it says none, otherwise "unknown". */
export function screenIncluded(texts: string[]): "yes" | "no" | "unknown" {
  const text = texts.join(" \n ");
  if (/\b(no|without)\s+(desk\s+|fabric\s+)?screens?\b|screens?\s+not\s+included/i.test(text)) return "no";
  if (/\b(includes?|including|with|complete with)\b[^.]{0,60}\bscreens?\b|\bscreens?\b[^.]{0,20}\bincluded\b/i.test(text)) return "yes";
  return "unknown";
}

function rowText(pricing: unknown, rowId: string | undefined): string[] {
  if (!rowId) return [];
  for (const group of Array.isArray(pricing) ? pricing : []) {
    const items = Array.isArray((group as { items?: unknown }).items) ? (group as { items: Array<Record<string, unknown>> }).items : [];
    const row = items.find((item) => item.id === rowId);
    if (row) return [row.specification, row.display_name, row.variant_name].filter((value): value is string => typeof value === "string");
  }
  return [];
}

function chosenRowTexts(template: Record<string, unknown>, args: { variant_row_id?: string; category_row_id?: string; workstation_size_id?: string; modular_quantities?: Record<string, number> }): string[] {
  return [
    ...rowText(template.variant_pricing, args.variant_row_id),
    ...rowText(template.category_pricing, args.category_row_id),
    ...rowText(template.desking_size_pricing, args.workstation_size_id),
    ...Object.keys(args.modular_quantities ?? {}).flatMap((id) => rowText(template.category_pricing, id)),
  ];
}

/** True when the product is priced as a build of parts (starter / intermediate rows in a modular group). */
export function modularBuild(categoryPricing: unknown): boolean {
  return (Array.isArray(categoryPricing) ? categoryPricing : []).some((group) => (group as { pricing_type?: unknown; is_active?: unknown })?.pricing_type === "modular_group" && (group as { is_active?: unknown }).is_active !== false);
}

const toAed = (price: { currency: string; amount: number } | null, rates: CurrencyRates) => price ? galleryAed([price], rates).totalAed ?? null : null;

export async function findQuoteProducts(client: SupabaseClient, args: { sub_category_id?: string; category_id?: string; brand_id?: string; search?: string; offset?: number }) {
  if (!args.sub_category_id && !args.category_id && !args.brand_id && !args.search?.trim()) throw new Error("Give a sub_category_id, category_id, brand_id or search (list_product_categories gives the ids).");
  let query = client.from("product_templates").select(PRICE_COLUMNS).eq("is_active", true).eq("lifecycle_status", "active");
  if (args.sub_category_id) query = query.eq("sub_category_id", args.sub_category_id);
  if (args.category_id) query = query.eq("main_category_id", args.category_id);
  if (args.brand_id) query = query.eq("brand_id", args.brand_id);
  const term = searchTerm(args.search);
  if (term) query = query.or(["template_name", "internal_selection_name", "item_code"].map((column) => `${column}.ilike.%${term}%`).join(","));
  const { data, error } = await query.order("template_name").limit(300);
  if (error) throw new Error("Could not read the products.");
  const templates = (data ?? []) as unknown as TemplateRow[];
  const rates = await loadRates(client);
  const brandIds = [...new Set(templates.map((template) => template.brand_id).filter(Boolean))];
  const brands = brandIds.length ? ((await client.from("brands").select("id,name").in("id", brandIds)).data ?? []) as Array<{ id: string; name: string }> : [];
  const priced = templates.map((template) => {
    const from = fromPrice(template);
    return { template, from, aed: toAed(from, rates) };
  });
  const bands = priceBands(priced.map((item) => item.aed));
  const rows = priced.map((item, index) => ({ ...item, band: bands[index] })).sort((a, b) => (a.aed ?? Infinity) - (b.aed ?? Infinity));
  const offset = args.offset ?? 0;
  return {
    total: rows.length,
    offset,
    next_offset: offset + PAGE < rows.length ? offset + PAGE : null,
    how_to_use: "Bands are entry / mid / premium by thirds of the from-prices in THIS list (cheapest first). A from-price is the lowest main price of the product, before options and grades; AED is approximate when converted with the default rates. Open a candidate with get_product_template to see its models, grades and accessories, then price the exact choice with price_quote_item. Show the person a picks table before anything is saved.",
    products: rows.slice(offset, offset + PAGE).map(({ template, from, aed, band }) => ({
      template_id: template.id,
      name: template.template_name,
      selection_name: template.internal_selection_name,
      code: template.item_code,
      brand: brands.find((brand) => brand.id === template.brand_id)?.name ?? null,
      origin: template.origin,
      from_price: from ? `${from.currency} ${from.amount}` : null,
      from_price_aed: aed,
      band,
      ...(modularBuild(template.category_pricing) ? { build: "parts: price with modular_quantities (starter + intermediates)" } : {}),
    })),
  };
}

export async function priceQuoteItem(client: SupabaseClient, args: {
  template_id: string;
  variant_row_id?: string;
  category_row_id?: string;
  price_column?: string;
  workstation_size_id?: string;
  accessory_quantities?: Record<string, number>;
  modular_quantities?: Record<string, number>;
  linked?: QuotePickLinked[];
  gallery_item_id?: string;
}) {
  let recipe: unknown;
  const [{ data: template }, { data: components }, { data: links }] = await Promise.all([
    client.from("product_templates").select(PRICE_COLUMNS).eq("id", args.template_id).maybeSingle(),
    client.from("product_components").select("id,template_id,option_type,component_group,qty,unit_price,currency,calculation_data,is_default_selected,sort_order").eq("template_id", args.template_id).eq("is_active", true).eq("is_default_selected", true),
    client.from("product_template_linked_families").select("id,parent_template_id,linked_template_id,is_required,allow_multiple,add_to_parent_price,default_qty").eq("parent_template_id", args.template_id).eq("is_active", true),
  ]);
  if (!template) throw new Error("No active product with that id is visible to you.");
  const linkRows = (links ?? []) as GalleryPriceLink[];
  const unknownLink = (args.linked ?? []).find((choice) => !linkRows.some((link) => link.id === choice.link_id));
  if (unknownLink) return { priced: false, reason: "unknown_linked_product", what_to_do: `link_id ${unknownLink.link_id} is not linked to this product. Use the link_id values from get_product_template's linked_products.` };
  const childIds = [...new Set(linkRows.filter((link) => (args.linked ?? []).some((choice) => choice.link_id === link.id)).map((link) => link.linked_template_id))];
  const { data: children } = childIds.length ? await client.from("product_templates").select(PRICE_COLUMNS).in("id", childIds) : { data: [] };
  const linkedTemplates = new Map(((children ?? []) as unknown as Array<GalleryPriceTemplate & { id: string }>).map((child) => [child.id, child]));
  const linked = (args.linked ?? []).map((choice) => {
    const child = linkedTemplates.get(linkRows.find((link) => link.id === choice.link_id)?.linked_template_id ?? "") as { category_pricing?: unknown } | undefined;
    return choice.price_column && child ? { ...choice, price_column: priceColumnId(child.category_pricing, choice.price_column) } : choice;
  });
  const column = args.price_column ? priceColumnId(template.category_pricing, args.price_column) : undefined;
  if (args.gallery_item_id) {
    const { data, error } = await client.from("product_gallery_items").select("template_id,recipe").eq("id", args.gallery_item_id).maybeSingle<{ template_id: string; recipe: unknown }>();
    if (error || !data) throw new Error("That gallery configuration was not found.");
    if (data.template_id !== args.template_id) throw new Error("That gallery configuration belongs to another product.");
    recipe = data.recipe;
  } else {
    recipe = {
      recipe_version: 1,
      template_id: args.template_id,
      selections: {
        ...(args.variant_row_id ? { variant_row_id: args.variant_row_id } : {}),
        ...(args.category_row_id ? { category_row_id: args.category_row_id, ...(groupOfRow(template.category_pricing, args.category_row_id) ? { category_group_id: groupOfRow(template.category_pricing, args.category_row_id) } : {}) } : {}),
        ...(column ? { fabric_category: column } : {}),
        ...(args.workstation_size_id ? { workstation_size_id: args.workstation_size_id } : {}),
        modular_quantities: args.modular_quantities ?? {}, pricing_accessory_quantities: args.accessory_quantities ?? {}, component_accessory_quantities: {},
        skipped_accessory_group_ids: [], required_overrides: {}, component_option_selections: {}, accessory_category_choices: {},
      },
      finishes: [], selected_image: null, linked: { instances: {}, selections: linkedRecipeSelections(linked) },
    };
  }
  const price = priceRecipe(template as unknown as GalleryPriceTemplate, recipe, { components: (components ?? []) as GalleryPriceComponent[], links: linkRows, linkedTemplates });
  if (price.status !== "priced") {
    return {
      priced: false,
      reason: price.reason,
      ...(price.problems?.length ? { problems: price.problems.slice(0, 10) } : {}),
      what_to_do: modularBuild(template.category_pricing) && !Object.values(args.modular_quantities ?? {}).some((qty) => qty > 0)
        ? "This product is built from parts (for example a bench run of 1 starter plus intermediates). Read get_product_template and pass modular_quantities by row id (starter and intermediate rows), plus accessory_quantities for trays or covers."
        : "A choice is missing or no longer valid. Read get_product_template and pass the ids exactly: variant_row_id for a model row; or category_row_id plus price_column (the grade or size column) for a price matrix; or modular_quantities (row id to quantity) for a product built from starter and intermediate parts; or workstation_size_id. Required accessories follow the product's rules.",
    };
  }
  const aed = galleryAed(price.sourceTotals, await loadRates(client));
  const screen = screenIncluded(chosenRowTexts(template, args));
  return {
    priced: true,
    screen_included: screen,
    ...(linked.length ? { linked } : {}),
    ...(screen !== "yes" && linkRows.length ? { linked_products: "This product has linked products (for example screens and pedestals); see get_product_template's linked_products and pass them in linked." } : {}),
    unit_price: price.sourceTotals.map((line) => `${line.currency} ${line.amount}`).join(" + "),
    unit_price_aed: aed.totalAed ?? null,
    ...(aed.missing.length ? { no_default_rate_for: aed.missing } : {}),
    ...(price.warnings?.length ? { warnings: price.warnings, warnings_note: "Warnings only (for example cabinets that don't fill the chosen top): the item can still be added. Tell the person; never put them in the specification." } : {}),
    note: "Unit price for qty 1 with the product's default required options, before any quotation discount. Use it in the picks table; the quotation itself recalculates when it is created.",
  };
}

export function quotePicksLink(draftId: string, quotationId?: string | null): string {
  return quotationId
    ? `https://erp.noaoffices.com/quotations/${quotationId}/local-builder?claude_picks=${draftId}`
    : `https://erp.noaoffices.com/quotations/claude-picks/${draftId}`;
}

export type PickInput = { template_id: string; qty: number; variant_row_id?: string; category_row_id?: string; price_column?: string; workstation_size_id?: string; accessory_quantities?: Record<string, number>; modular_quantities?: Record<string, number>; linked?: QuotePickLinked[]; finishes?: Array<{ link_id: string; material_id: string }>; discount?: QuotePickDiscount; history_id?: string; note?: string };
export type CustomPickInput = { key?: string; name: string; brand?: string; code?: string; specification?: string; size?: string; unit?: string; qty: number; unit_price: number; currency?: string; discount?: QuotePickDiscount; note?: string };
export type HistoryPickInput = { history_id: string; qty?: number; note?: string };
type SectionInput = { title: string; kind?: "main" | "sub"; items?: PickInput[]; custom?: CustomPickInput[]; history?: HistoryPickInput[] };

/** A discount that the app can store: percent 0-100 or a positive amount per unit. */
export function cleanDiscount(discount: QuotePickDiscount | undefined): QuotePickDiscount | undefined {
  if (!discount || !(discount.value > 0)) return undefined;
  if (discount.type === "percent") return discount.value <= 100 ? { type: "percent", value: Math.round(discount.value * 100) / 100 } : undefined;
  return discount.type === "amount" ? { type: "amount", value: Math.round(discount.value * 100) / 100 } : undefined;
}

/** Checks Claude's manual items and gives each a key (custom-1, custom-2 ...) for its picture. Pure. */
export function checkCustomItems(sections: SectionInput[], defaultCurrency: string): { problems: string[]; sections: QuotePickCustom[][] } {
  const problems: string[] = [];
  const used = new Set<string>();
  let next = 0;
  const result = sections.map((section) => (section.custom ?? []).map((item) => {
    const name = item.name?.trim();
    if (!name) problems.push(`${section.title}: a manual item needs a name.`);
    if (!Number.isInteger(item.qty) || item.qty < 1) problems.push(`${section.title}: ${name || "manual item"} needs a whole qty of 1 or more.`);
    if (!(item.unit_price >= 0)) problems.push(`${section.title}: ${name || "manual item"} needs a unit price (the price the person gave).`);
    if (item.discount && !cleanDiscount(item.discount)) problems.push(`${section.title}: ${name || "manual item"} has a discount the app can't store (percent 0-100, or an amount above 0).`);
    let key = item.key?.trim().toLowerCase();
    if (key && !CUSTOM_KEY.test(key)) { problems.push(`${section.title}: key ${item.key} must look like custom-1 (letters, digits, dashes).`); key = undefined; }
    if (key && used.has(key)) problems.push(`${section.title}: key ${key} is used twice.`);
    if (!key) { do { next += 1; key = `custom-${next}`; } while (used.has(key)); }
    used.add(key);
    const discount = cleanDiscount(item.discount);
    return {
      key, name: (name ?? "").slice(0, 300), qty: item.qty, unit_price: Math.round(item.unit_price * 100) / 100,
      currency: (item.currency?.trim() || defaultCurrency).toUpperCase().slice(0, 8),
      ...(item.brand?.trim() ? { brand: item.brand.trim().slice(0, 120) } : {}),
      ...(item.code?.trim() ? { code: item.code.trim().slice(0, 80) } : {}),
      ...(item.specification?.trim() ? { specification: item.specification.trim().slice(0, 4000) } : {}),
      ...(item.size?.trim() ? { size: item.size.trim().slice(0, 300) } : {}),
      ...(item.unit?.trim() ? { unit: item.unit.trim().slice(0, 30) } : {}),
      ...(discount ? { discount } : {}),
      ...(item.note?.trim() ? { note: item.note.trim().slice(0, 300) } : {}),
    };
  }));
  return { problems, sections: result };
}

/** The client's manual history items Claude chose, read again: they must belong to this client. */
async function checkHistoryItems(client: SupabaseClient, sections: SectionInput[], clientId: string | null): Promise<{ problems: string[]; sections: QuotePickHistory[][] }> {
  const wanted = [...new Set(sections.flatMap((section) => (section.history ?? []).map((item) => item.history_id)))];
  if (!wanted.length) return { problems: [], sections: sections.map(() => []) };
  if (!clientId) return { problems: ["Client history items need a known client: give quotation_no of the client's draft quotation, or new_quote with the client's client_id."], sections: sections.map(() => []) };
  const { data, error } = await client.from("client_quote_history").select("id,client_id,kind,item_name,qty,currency,last_unit_price").in("id", wanted);
  if (error) return { problems: ["Could not read the client history. Only sales roles can use it."], sections: sections.map(() => []) };
  const rows = new Map(((data ?? []) as Array<{ id: string; client_id: string; kind: string; item_name: string; qty: number | null; currency: string; last_unit_price: number | string }>).map((row) => [row.id, row]));
  const problems: string[] = [];
  const result = sections.map((section) => (section.history ?? []).flatMap((item) => {
    const row = rows.get(item.history_id);
    if (!row) { problems.push(`${section.title}: history item ${item.history_id} was not found.`); return []; }
    if (row.client_id !== clientId) { problems.push(`${section.title}: ${row.item_name} belongs to another client's history.`); return []; }
    if (row.kind !== "custom") { problems.push(`${section.title}: ${row.item_name} is a library product; put its pick from get_client_history into items instead.`); return []; }
    if (item.qty !== undefined && (!Number.isInteger(item.qty) || item.qty < 1)) { problems.push(`${section.title}: ${row.item_name} needs a whole qty of 1 or more.`); return []; }
    return [{ history_id: row.id, name: row.item_name, ...(item.qty ? { qty: item.qty } : {}), unit_price: Number(row.last_unit_price), currency: row.currency, ...(item.note?.trim() ? { note: item.note.trim().slice(0, 300) } : {}) }];
  }));
  return { problems, sections: result };
}
type NewQuoteInput = Omit<QuotePickNewQuote, "client_name"> & { client_name?: string; confirm_new_client?: boolean };
type FinishTemplate = { id: string; template_name: string; brand_id: string | null; category_pricing: unknown };

/** Checks each picked finish against the product's linked groups (same brand only) and its price grade. */
async function checkFinishes(client: SupabaseClient, template: FinishTemplate, item: PickInput, priceColumn: string | undefined, cache: Map<string, FinishLink[]>) {
  const problems: string[] = [];
  const notes: string[] = [];
  const links = cache.get(template.id) ?? await productFinishLinks(client, template.id, template.brand_id);
  cache.set(template.id, links);
  const finishes: NonNullable<QuotePickItem["finishes"]> = [];
  for (const finish of item.finishes ?? []) {
    const link = links.find((row) => row.id === finish.link_id);
    const [material] = link && template.brand_id ? await allowedMaterials(client, link, template.brand_id, { ids: [finish.material_id] }) : [];
    if (!link || !material) { problems.push(`${template.template_name}: finish ${finish.material_id} is not offered for this product. Use find_finishes; only the product's linked groups of its own brand can be used.`); continue; }
    const grade = materialDisplayCategory(material);
    const wanted = gradeMismatch(grade, priceColumnsOf(template.category_pricing), priceColumn);
    if (wanted) problems.push(`${template.template_name}: ${material.material_name} is grade ${grade}, but the price is for another grade. Use price_column ${wanted}, or pick a finish of the priced grade.`);
    finishes.push({ link_id: link.id, material_id: material.id, group: link.label_override?.trim() || link.group.group_name, name: material.material_name, code: material.material_code });
  }
  for (const link of links.filter((row) => row.is_required && !finishes.some((finish) => finish.link_id === row.id))) {
    notes.push(`${template.template_name}: no ${link.label_override?.trim() || link.group.group_name} picked; the person picks it in the builder.`);
  }
  return { problems, notes, finishes };
}

/** The new quotation's client: an existing one by id, or a new name that matches no client. */
async function checkNewQuote(client: SupabaseClient, input: NewQuoteInput): Promise<{ problem?: string; close?: string[]; value?: QuotePickNewQuote }> {
  const reference = input.reference?.trim();
  if (!reference) return { problem: "new_quote.reference (the project or reference name) is required." };
  const clean = (value?: string, max = 200) => value?.trim() ? value.trim().slice(0, max) : undefined;
  const extra = { reference: reference.slice(0, 200), contact_person: clean(input.contact_person), email: clean(input.email), phone: clean(input.phone, 40), city: clean(input.city, 80), location: clean(input.location), salesperson: clean(input.salesperson, 120) };
  if (input.client_id) {
    const { data } = await client.from("clients").select("id,company_name").eq("id", input.client_id).maybeSingle();
    const row = data as { id: string; company_name: string | null } | null;
    if (!row) return { problem: "That client_id is not a client visible to you. Use find_clients." };
    return { value: { client_id: row.id, client_name: row.company_name ?? "Client", ...extra } };
  }
  const name = input.client_name?.trim();
  if (!name) return { problem: "Give new_quote.client_id of an existing client (find_clients) or new_quote.client_name for a new one." };
  const matches = await clientNameMatches(client, name);
  if (matches.exact) return { problem: `${matches.exact.name} already exists. Pass new_quote.client_id ${matches.exact.client_id} instead of a new client.` };
  if (matches.close.length && !input.confirm_new_client) return { problem: `Clients with a similar name exist: ${matches.close.map((row) => row.name).join(", ")}. Ask the person whether it is one of them (then pass its client_id), or set confirm_new_client true to make a new client.`, close: matches.close.map((row) => row.client_id) };
  return { value: { client_name: name.slice(0, 200), ...extra } };
}

/** Saves the picks the person agreed to as ONE draft. Every item is priced again first; one that cannot be priced is listed as "add by hand" and the rest are saved. */
export async function saveQuotePicksDraft(client: SupabaseClient, args: { title: string; budget?: string; quotation_no?: string; new_quote?: NewQuoteInput; sections: SectionInput[]; draft_id?: string; replace?: QuotePickReplace; changes?: QuotePickLayoutChanges; new_sections_ok?: boolean }) {
  const items = args.sections.flatMap((section) => section.items ?? []);
  const customCount = args.sections.reduce((sum, section) => sum + (section.custom?.length ?? 0), 0);
  const historyCount = args.sections.reduce((sum, section) => sum + (section.history?.length ?? 0), 0);
  if (!items.length && !customCount && !historyCount) return { saved: false as const, reason: "Add at least one product, manual item or client history item." };
  if ((args.replace || args.changes) && (customCount || historyCount)) return { saved: false as const, reason: "A line replacement takes library products only." };
  if (customCount + historyCount > MAX_PICK_CUSTOM) return { saved: false as const, reason: `At most ${MAX_PICK_CUSTOM} manual and history items in one draft.` };
  if (args.quotation_no?.trim() && args.new_quote) return { saved: false as const, reason: "Give either quotation_no (an existing draft quotation) or new_quote, not both." };
  let newQuote: QuotePickNewQuote | undefined;
  if (args.new_quote) {
    const checked = await checkNewQuote(client, args.new_quote);
    if (!checked.value) return { saved: false as const, reason: checked.problem ?? "Check new_quote.", ...(checked.close ? { similar_client_ids: checked.close } : {}) };
    newQuote = checked.value;
  }
  if (args.sections.length > MAX_PICK_SECTIONS || items.length > MAX_PICK_ITEMS) return { saved: false as const, reason: `At most ${MAX_PICK_SECTIONS} sections and ${MAX_PICK_ITEMS} products in one draft.` };
  let quotation: { id: string; quotation_no: string; title: string | null; client_id?: string | null; currency?: string | null } | null = null;
  if (args.replace || args.changes) {
    // A line replacement or layout change: the caller (saveLineReplacement / saveLayoutChanges) already checked the quotation can be edited and the lines exist.
    const { data } = await client.from("quotations").select("id,quotation_no,title").eq("id", (args.replace ?? args.changes)!.quotation_id).maybeSingle();
    if (!data) return { saved: false as const, reason: "No matching quotation is visible to you." };
    quotation = data as { id: string; quotation_no: string; title: string | null };
  } else if (args.quotation_no?.trim()) {
    const { data } = await client.from("quotations").select("id,quotation_no,title,status,is_active,client_id,currency").ilike("quotation_no", args.quotation_no.trim()).eq("is_active", true).limit(2);
    const rows = (data ?? []) as Array<{ id: string; quotation_no: string; title: string | null; status: string; client_id: string | null; currency: string | null }>;
    if (rows.length !== 1) return { saved: false as const, reason: `No single active quotation numbered ${args.quotation_no.trim()} is visible to you. Ask the person for the exact number, or save without quotation_no.` };
    if (rows[0].status !== "draft") return { saved: false as const, reason: `${rows[0].quotation_no} is not a draft any more, so picks cannot be added to it. Ask for a draft quotation.` };
    quotation = rows[0];
    if (!args.new_sections_ok) {
      // Picks always add new sections. A room that is already in the quotation usually means the person wants its products changed.
      const { data: existing } = await client.from("quotation_sections").select("section_title").eq("quotation_id", rows[0].id).eq("is_active", true).limit(500);
      const same = duplicateSectionTitles(args.sections.map((section) => section.title), ((existing ?? []) as Array<{ section_title: string | null }>).map((row) => row.section_title));
      if (same.length) return {
        saved: false as const,
        reason: `${rows[0].quotation_no} already has ${same.length === 1 ? "a section" : "sections"} named ${same.join(", ")}. Picks would add a second one at the end and leave the old products in place. To change, swap, add or remove products in the rooms already there (the same layout), use get_quotation_lines and save_layout_changes. Only if the person wants extra new sections with these names, save again with new_sections_ok true.`,
        existing_sections: same,
      };
    }
  }
  const problems: string[] = [];
  const customCheck = checkCustomItems(args.sections, (quotation?.currency || "AED").toUpperCase());
  problems.push(...customCheck.problems);
  const historyCheck = await checkHistoryItems(client, args.sections, quotation?.client_id ?? newQuote?.client_id ?? null);
  problems.push(...historyCheck.problems);
  const skipped: QuotePickSkipped[] = [];
  const names = new Map<string, string>();
  const templateIds = [...new Set(items.map((item) => item.template_id))];
  const { data: templates } = await client.from("product_templates").select("id,template_name,brand_id,category_pricing").in("id", templateIds).eq("is_active", true);
  for (const template of (templates ?? []) as FinishTemplate[]) names.set(template.id, template.template_name);
  const finishLinks = new Map<string, FinishLink[]>();
  const finishNotes: string[] = [];
  const sections: QuotePickSection[] = [];
  for (const [sectionIndex, section] of args.sections.entries()) {
    const picks: QuotePickItem[] = [];
    const sectionItems = section.items ?? [];
    for (let start = 0; start < sectionItems.length; start += 6) {
      const priced = await Promise.all(sectionItems.slice(start, start + 6).map(async (item) => {
        const template = (templates ?? []).find((row) => row.id === item.template_id) as FinishTemplate | undefined;
        const price_column = item.price_column && template ? priceColumnId(template.category_pricing, item.price_column) : item.price_column;
        const name = names.get(item.template_id);
        if (!name || !template) return { item, problem: `${item.template_id}: not an active product.` };
        if (item.discount && !cleanDiscount(item.discount)) return { item, problem: `${name}: the discount must be a percent of 0-100 or an amount above 0.` };
        item = { ...item, ...(cleanDiscount(item.discount) ? { discount: cleanDiscount(item.discount) } : { discount: undefined }) };
        const finishCheck = await checkFinishes(client, template, item, price_column, finishLinks);
        finishNotes.push(...finishCheck.notes);
        if (finishCheck.problems.length) return { item, problem: finishCheck.problems.join(" ") };
        item = { ...item, finishes: finishCheck.finishes };
        const result = await priceQuoteItem(client, { ...item, price_column });
        if (!result.priced || !("unit_price" in result) || typeof result.unit_price !== "string") return { item, skip: { section: section.title.slice(0, 200), name, qty: item.qty, reason: "reason" in result && result.reason === "unresolved_choices" ? "A choice is missing; add it by hand in the builder." : "Could not be priced; add it by hand in the builder.", ...(item.note ? { note: item.note.slice(0, 300) } : {}) } };
        return { item: { ...item, price_column, ...("linked" in result && Array.isArray(result.linked) ? { linked: result.linked } : {}) }, name, result: { unit_price: result.unit_price, unit_price_aed: result.unit_price_aed ?? null } };
      }));
      for (const entry of priced) {
        if ("problem" in entry) { problems.push(entry.problem as string); continue; }
        if ("skip" in entry) { skipped.push(entry.skip as QuotePickSkipped); continue; }
        picks.push({ ...entry.item, name: entry.name as string, unit_price: entry.result.unit_price, unit_price_aed: entry.result.unit_price_aed ?? null, ...(entry.item.note ? { note: entry.item.note.slice(0, 300) } : {}) });
      }
    }
    const custom = customCheck.sections[sectionIndex] ?? [];
    const history = historyCheck.sections[sectionIndex] ?? [];
    sections.push({ title: section.title.slice(0, 200), kind: section.kind ?? "sub", items: picks, ...(custom.length ? { custom } : {}), ...(history.length ? { history } : {}) });
  }
  if (problems.length) return { saved: false as const, reason: "Fix these and save again. Nothing was saved.", problems: problems.slice(0, 50) };
  if (!sections.some((section) => section.items.length || section.custom?.length || section.history?.length)) return { saved: false as const, reason: "None of the products could be priced, so nothing was saved. Check the choice ids with price_quote_item.", skipped };
  if (args.changes && skipped.length) return { saved: false as const, reason: "Some products could not be priced, so nothing was saved. Check their choice ids with price_quote_item.", skipped };
  const payload: QuotePicksPayload = { title: args.title.slice(0, 200), ...(args.budget ? { budget: args.budget.slice(0, 40) } : {}), sections, ...(skipped.length ? { skipped } : {}), ...(newQuote ? { new_quote: newQuote } : {}), ...(args.replace ? { replace: args.replace } : {}), ...(args.changes ? { changes: args.changes } : {}) };
  const totalAed = sections.flatMap((section) => section.items).reduce((sum, item) => sum + (item.unit_price_aed ?? 0) * item.qty, 0)
    + sections.flatMap((section) => section.custom ?? []).reduce((sum, item) => sum + (item.currency === "AED" ? item.unit_price * item.qty : 0), 0)
    + sections.flatMap((section) => section.history ?? []).reduce((sum, item) => sum + (item.currency === "AED" ? (item.unit_price ?? 0) * (item.qty ?? 1) : 0), 0);
  const customKeys = sections.flatMap((section) => (section.custom ?? []).map((item) => ({ key: item.key, name: item.name })));
  const { data, error } = await client.rpc("mcp_save_draft", {
    p_kind: "quote_picks", p_title: payload.title, p_payload: payload,
    p_check_report: { sections: sections.length, products: items.length - skipped.length, add_by_hand: skipped.length, approx_total_aed: Math.round(totalAed), finishes: sections.flatMap((section) => section.items).reduce((sum, item) => sum + (item.finishes?.length ?? 0), 0), ...(customCount ? { manual_items: customCount } : {}), ...(historyCount ? { history_items: historyCount } : {}), ...(newQuote ? { new_quote: true } : {}) },
    p_brand_id: null, p_focus: null, p_draft_id: args.draft_id ?? null, p_target_record_id: quotation?.id ?? null,
  });
  if (error || typeof data !== "string") throw new Error(error?.message && /^Draft not found/.test(error.message) ? error.message : "Could not save the quote picks.");
  return {
    saved: true as const,
    draft_id: data,
    sections: sections.length,
    products: items.length - skipped.length,
    ...(customCount ? { manual_items: customKeys, manual_items_note: "To add a picture to a manual item, call get_draft_image_upload_links (or attach_draft_image) with this draft_id and row_id = the item's key, before the person opens the link. Manual items are added as ordinary rows with the price the person gave." } : {}),
    ...(historyCount ? { history_items: historyCount } : {}),
    approx_total_aed: Math.round(totalAed),
    priced_sections: sections.map((section) => section.items.map((item) => ({ name: item.name, qty: item.qty, unit_price_aed: item.unit_price_aed ?? null }))),
    ...(skipped.length ? { add_by_hand: skipped.map((item) => `${item.section} – ${item.name} × ${item.qty}`), add_by_hand_note: "These could not be priced, so they are listed on the picks page to add by hand; they are not in approx_total_aed. Tell the person." } : {}),
    open_link: quotePicksLink(data, quotation?.id),
    ...(quotation ? { quotation: `${quotation.quotation_no}${quotation.title ? ` · ${quotation.title}` : ""}` } : {}),
    ...(finishNotes.length ? { finish_notes: finishNotes.slice(0, 20) } : {}),
    next_step: quotation
      ? `Give the person open_link. It opens ${quotation.quotation_no} in the quotation builder and adds the products there with the app's normal pricing and the picked finishes, then shows what was added. Nothing is added before they open it.`
      : newQuote
        ? `Give the person open_link. There they check ${newQuote.client_id ? "the client" : "the new client"} (${newQuote.client_name}), the reference and the sales person, and press Create quotation and add; the app makes the client${newQuote.client_id ? "" : " (if still new)"} and a Draft quotation with its own number, adds the products and opens the builder. Nothing is created before that.`
        : "Give the person open_link. There they choose one of their draft quotations and press Add to this quotation; the app adds the sections and products with its normal pricing. Nothing is added before that.",
  };
}
