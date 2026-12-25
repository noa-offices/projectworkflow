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
  };
}
