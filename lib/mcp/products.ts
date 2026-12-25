import { finishGroupsSummary } from "./finishes";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildProductTemplateSetupPlanningPrompt,
  extractionPromptFocuses,
  getProductTemplateAiExtractionPrompt,
  productTemplateSetupPlanningFocuses,
  type ExtractionPromptFocus,
  type ProductTemplateSetupPlanningFocus,
} from "../products/product-template-ai-extraction-prompt";
import { MAX_ROWS, searchTerm, trim, unwrap } from "./format";

/** "full" is deliberately not offered. */
export const EXTRACTION_FOCUSES = extractionPromptFocuses.filter((focus) => focus !== "full") as [ExtractionPromptFocus, ...ExtractionPromptFocus[]];
export const PLANNING_FOCUSES = [...productTemplateSetupPlanningFocuses] as [ProductTemplateSetupPlanningFocus, ...ProductTemplateSetupPlanningFocus[]];

const MAX_PART = 30_000;

/** Splits at line breaks where it can; joining the parts gives back the exact text. */
export function splitIntoParts(text: string): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > MAX_PART) {
    const lineBreak = rest.lastIndexOf("\n", MAX_PART - 1);
    const cut = lineBreak > MAX_PART / 2 ? lineBreak + 1 : MAX_PART;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  return [...parts, rest];
}

/** Each focus is 117k-159k characters (planning 47k-62k), too large for one tool result. */
export function setupGuide(args: { focus?: string; planning_focus?: string; part?: number }): string {
  const focus = EXTRACTION_FOCUSES.find((value) => value === args.focus);
  const planning = PLANNING_FOCUSES.find((value) => value === args.planning_focus);
  if (Boolean(focus) === Boolean(planning)) throw new Error("Give exactly one focus (extraction) or planning_focus.");
  const parts = splitIntoParts(focus ? getProductTemplateAiExtractionPrompt(focus) : buildProductTemplateSetupPlanningPrompt(planning));
  const part = args.part ?? 1;
  if (part > parts.length) throw new Error(`There is no part ${part}; this guide has ${parts.length} parts.`);
  const next = part < parts.length ? `Call again with part=${part + 1}. Read every part before writing JSON.` : "This is the last part.";
  return `PART ${part} OF ${parts.length}. ${next}\n\n${parts[part - 1]}`;
}

type Row = Record<string, unknown> & { id: string };
const page = (offset = 0) => [offset, offset + MAX_ROWS - 1] as const;

export async function listBrands(client: SupabaseClient, args: { search?: string; offset?: number }) {
  let query = client.from("brands").select("id,name", { count: "exact" }).eq("is_active", true);
  const term = searchTerm(args.search);
  if (term) query = query.ilike("name", `%${term}%`);
  const result = await query.order("name").range(...page(args.offset));
  return { total: result.count, offset: args.offset ?? 0, brands: unwrap(result, "brands") };
}

export async function listProductCategories(client: SupabaseClient, args: { brand_id?: string; search?: string; offset?: number }) {
  let query = client.from("product_categories").select("id,brand_id,parent_id,name", { count: "exact" }).eq("is_active", true);
  if (args.brand_id) query = query.eq("brand_id", args.brand_id);
  const term = searchTerm(args.search);
  if (term) query = query.ilike("name", `%${term}%`);
  const result = await query.order("sort_order").order("name").range(...page(args.offset));
  return { total: result.count, offset: args.offset ?? 0, categories: unwrap(result, "categories") };
}

async function namesById(client: SupabaseClient, table: "brands" | "product_categories", ids: unknown[]) {
  const wanted = [...new Set(ids.filter((value): value is string => typeof value === "string"))];
  if (!wanted.length) return new Map<string, string>();
  const rows = unwrap(await client.from(table).select("id,name").in("id", wanted), table) as Array<{ id: string; name: string }> | null;
  return new Map((rows ?? []).map((row) => [row.id, row.name]));
}

export async function searchProductTemplates(client: SupabaseClient, args: { text?: string; brand_id?: string; category_id?: string; offset?: number }) {
  let query = client.from("product_templates").select(
    "id,brand_id,main_category_id,sub_category_id,template_name,internal_selection_name,item_code,is_active,lifecycle_status,last_price_checked_at",
    { count: "exact" },
  );
  if (args.brand_id) query = query.eq("brand_id", args.brand_id);
  if (args.category_id) query = query.or(`main_category_id.eq.${args.category_id},sub_category_id.eq.${args.category_id}`);
  const term = searchTerm(args.text);
  if (term) query = query.or(["template_name", "internal_selection_name", "template_code", "item_code"].map((column) => `${column}.ilike.%${term}%`).join(","));
  const result = await query.order("template_name").order("id").range(...page(args.offset));
  const rows = (unwrap(result, "products") ?? []) as Row[];
  const [brands, categories] = await Promise.all([
    namesById(client, "brands", rows.map((row) => row.brand_id)),
    namesById(client, "product_categories", rows.flatMap((row) => [row.main_category_id, row.sub_category_id])),
  ]);
  return {
    total: result.count,
    offset: args.offset ?? 0,
    products: rows.map((row) => ({
      id: row.id,
      name: row.template_name,
      selection_name: row.internal_selection_name,
      item_code: row.item_code,
      brand: brands.get(row.brand_id as string) ?? null,
      category: categories.get(row.main_category_id as string) ?? null,
      sub_category: categories.get(row.sub_category_id as string) ?? null,
      status: row.is_active ? row.lifecycle_status ?? "active" : "inactive",
      last_price_check: row.last_price_checked_at,
    })),
  };
}

const MONEY_KEY = /price|cost|markup|margin|amount|discount/i;
const isNumberLike = (value: unknown) => typeof value === "number" || (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim()));

/** Keeps the shape and names of the saved pricing JSON, drops money values unless keepMoney, and shows 25 entries of long lists. */
export function structureOnly(value: unknown, offset = 0, depth = 0, keepMoney = false): unknown {
  if (typeof value === "string") return trim(value);
  if (Array.isArray(value)) {
    const start = value.length > MAX_ROWS ? offset : 0;
    const shown = value.slice(start, start + MAX_ROWS).map((entry) => structureOnly(entry, offset, depth + 1, keepMoney));
    return value.length > MAX_ROWS ? { total: value.length, shown_from: start, entries: shown } : shown;
  }
  if (!value || typeof value !== "object") return value;
  if (depth > 8) return "(nested deeper)";
  return Object.fromEntries(Object.entries(value).flatMap(([key, entry]) => {
    if (!keepMoney && MONEY_KEY.test(key)) {
      if (isNumberLike(entry) || entry === null) return [];
      // { "Column A": 100 }: keep the column names only.
      if (entry && typeof entry === "object" && !Array.isArray(entry) && Object.values(entry).every((item) => item === null || isNumberLike(item))) {
        return [[`${key}_columns`, Object.keys(entry)]];
      }
    }
    return [[key, structureOnly(entry, offset, depth + 1, keepMoney)]];
  }));
}

/** includePrices: the caller decides it from the role (same rule as the Product Gallery price rows). */
export async function getProductTemplate(client: SupabaseClient, args: { template_id: string; row_offset?: number }, includePrices = false) {
  const template = unwrap(await client.from("product_templates")
    .select("id,brand_id,main_category_id,sub_category_id,template_name,internal_selection_name,template_code,item_code,description,default_specification,material_suggestions,origin,supplier_name,unit_label,currency,is_active,lifecycle_status,last_price_checked_at,desking_size_pricing,variant_pricing,category_pricing,accessory_pricing")
    .eq("id", args.template_id)
    .maybeSingle(), "the product") as Row | null;
  if (!template) throw new Error("No product with that id is visible to you.");
  const [brands, categories] = await Promise.all([
    namesById(client, "brands", [template.brand_id]),
    namesById(client, "product_categories", [template.main_category_id, template.sub_category_id]),
  ]);
  const filled = (value: unknown) => Array.isArray(value) ? value.length > 0 : Boolean(value && typeof value === "object" && Object.keys(value).length);
  const sections = ["desking_size_pricing", "variant_pricing", "category_pricing", "accessory_pricing"].filter((key) => filled(template[key]));
  return {
    id: template.id,
    name: template.template_name,
    selection_name: template.internal_selection_name,
    template_code: template.template_code,
    item_code: template.item_code,
    brand: brands.get(template.brand_id as string) ?? null,
    category: categories.get(template.main_category_id as string) ?? null,
    sub_category: categories.get(template.sub_category_id as string) ?? null,
    status: template.is_active ? template.lifecycle_status ?? "active" : "inactive",
    last_price_check: template.last_price_checked_at,
    origin: template.origin,
    supplier: template.supplier_name,
    unit: template.unit_label,
    currency: template.currency,
    description: trim(template.description as string | null, 2000),
    specification: trim(template.default_specification as string | null, 4000),
    pricing_sections: sections,
    prices_included: includePrices,
    pricing: Object.fromEntries(sections.map((key) => [key, structureOnly(template[key], args.row_offset ?? 0, 0, includePrices)])),
    material_groups: structureOnly(template.material_suggestions, args.row_offset ?? 0, 0, includePrices),
    linked_products: await linkedProducts(client, template.id as string, includePrices),
    // Finishes the person can pick for this product (same brand only); list them with find_finishes.
    finish_groups: await finishGroupsSummary(client, template.id as string, (template.brand_id as string | null) ?? null),
  };
}

type LinkRow = { id: string; label: string | null; linked_template_id: string; is_required: boolean; allow_multiple: boolean; add_to_parent_price: boolean; default_qty: number | string | null };
type ChildRow = { id: string; template_name: string; sub_category_id: string | null; variant_pricing: unknown; category_pricing: unknown; accessory_pricing: unknown };

/** Products linked to this one (screens, pedestals, desk accessories): added inside the same quotation line with price_quote_item's linked. */
async function linkedProducts(client: SupabaseClient, templateId: string, includePrices: boolean) {
  const links = (unwrap(await client.from("product_template_linked_families")
    .select("id,label,linked_template_id,is_required,allow_multiple,add_to_parent_price,default_qty,sort_order")
    .eq("parent_template_id", templateId).eq("is_active", true).order("sort_order"), "linked products") ?? []) as LinkRow[];
  if (!links.length) return [];
  const children = (unwrap(await client.from("product_templates").select("id,template_name,sub_category_id,variant_pricing,category_pricing,accessory_pricing")
    .in("id", links.map((link) => link.linked_template_id)).eq("is_active", true), "linked products") ?? []) as ChildRow[];
  const subCategories = await namesById(client, "product_categories", children.map((child) => child.sub_category_id));
  return links.flatMap((link) => {
    const child = children.find((row) => row.id === link.linked_template_id);
    if (!child) return [];
    const rows = (pricing: unknown, kind: string) => (Array.isArray(pricing) ? pricing : []).flatMap((group) => {
      const items = Array.isArray((group as { items?: unknown }).items) ? (group as { items: Array<Record<string, unknown>> }).items : [];
      const groupName = (group as { group_name?: unknown }).group_name;
      if ((group as { is_active?: unknown }).is_active === false) return [];
      return items.filter((row) => row.is_active !== false && typeof row.id === "string").map((row) => ({
        kind, row_id: row.id, ...(typeof groupName === "string" && groupName ? { group: groupName } : {}),
        name: row.display_name ?? row.variant_name ?? row.item_name ?? null, dimension: row.dimension ?? null,
        ...(includePrices ? { price: row.price ?? row.prices ?? null, currency: row.currency ?? null } : {}),
      }));
    });
    // Both kinds can be picked: a price-matrix row with its price column (e.g. a fabric screen and its grade),
    // or a model row with no matrix row (e.g. a melamine or glass screen). Each row carries its group (family) name.
    const matrix = rows(child.category_pricing, "category_row_id");
    const models = rows(child.variant_pricing, "variant_row_id");
    const choices = [...matrix, ...models];
    const priceColumns = [...new Set((Array.isArray(child.category_pricing) ? child.category_pricing : []).flatMap((group) =>
      Array.isArray((group as { price_columns?: unknown }).price_columns) ? (group as { price_columns: Array<{ id?: unknown }> }).price_columns.map((column) => column.id).filter((id): id is string => typeof id === "string") : []))];
    return [{
      link_id: link.id,
      label: link.label || child.template_name,
      product: child.template_name,
      product_id: child.id,
      sub_category: subCategories.get(child.sub_category_id ?? "") ?? null,
      required: link.is_required,
      several_allowed: link.allow_multiple,
      price_added_to_line: link.add_to_parent_price,
      choose_with: matrix.length && models.length ? "category_row_id + price_column, or variant_row_id alone" : matrix.length ? "category_row_id + price_column" : "variant_row_id",
      ...(matrix.length && priceColumns.length ? { price_columns: priceColumns } : {}),
      choices: choices.slice(0, 120),
      ...(choices.length > 120 ? { more_choices: choices.length - 120 } : {}),
      accessory_groups: (Array.isArray(child.accessory_pricing) ? child.accessory_pricing as Array<Record<string, unknown>> : []).filter((group) => group.is_active !== false).slice(0, 15).map((group) => ({
        group: group.group_name ?? group.id,
        required: group.group_is_required === true,
        items: rows([group], "accessory_id").slice(0, 8),
      })),
    }];
  });
}
