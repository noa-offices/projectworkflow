import type { SupabaseClient } from "@supabase/supabase-js";
import { galleryAed, isCurrencyRate, type CurrencyRates } from "../products/gallery/gallery-aed";
import { priceRecipe, type GalleryPriceComponent, type GalleryPriceLink, type GalleryPriceTemplate } from "../products/gallery/gallery-price";
import { brandPriceTargets } from "../products/supplier-price-targets";
import type { ProductPriceInput } from "../products/supplier-price-contracts";
import { searchTerm } from "./format";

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
  gallery_item_id?: string;
}) {
  let recipe: unknown;
  const [{ data: template }, { data: components }, { data: links }] = await Promise.all([
    client.from("product_templates").select(PRICE_COLUMNS).eq("id", args.template_id).maybeSingle(),
    client.from("product_components").select("id,template_id,option_type,component_group,qty,unit_price,currency,calculation_data,is_default_selected,sort_order").eq("template_id", args.template_id).eq("is_active", true).eq("is_default_selected", true),
    client.from("product_template_linked_families").select("id,parent_template_id,linked_template_id,is_required,allow_multiple,add_to_parent_price,default_qty").eq("parent_template_id", args.template_id),
  ]);
  if (!template) throw new Error("No active product with that id is visible to you.");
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
        ...(args.category_row_id ? { category_row_id: args.category_row_id } : {}),
        ...(column ? { fabric_category: column } : {}),
        ...(args.workstation_size_id ? { workstation_size_id: args.workstation_size_id } : {}),
        modular_quantities: {}, pricing_accessory_quantities: args.accessory_quantities ?? {}, component_accessory_quantities: {},
        skipped_accessory_group_ids: [], required_overrides: {}, component_option_selections: {}, accessory_category_choices: {},
      },
      finishes: [], selected_image: null, linked: { instances: {}, selections: {} },
    };
  }
  const price = priceRecipe(template as unknown as GalleryPriceTemplate, recipe, { components: (components ?? []) as GalleryPriceComponent[], links: (links ?? []) as GalleryPriceLink[], linkedTemplates: new Map() });
  if (price.status !== "priced") {
    return {
      priced: false,
      reason: price.reason,
      what_to_do: "A choice is missing or no longer valid. Read get_product_template and pass the ids exactly: variant_row_id for a model row, or category_row_id plus price_column (the grade or category label) for a price matrix, or workstation_size_id. Required accessories follow the product's rules.",
    };
  }
  const aed = galleryAed(price.sourceTotals, await loadRates(client));
  return {
    priced: true,
    unit_price: price.sourceTotals.map((line) => `${line.currency} ${line.amount}`).join(" + "),
    unit_price_aed: aed.totalAed ?? null,
    ...(aed.missing.length ? { no_default_rate_for: aed.missing } : {}),
    note: "Unit price for qty 1 with the product's default required options, before any quotation discount. Use it in the picks table; the quotation itself recalculates when it is created.",
  };
}
