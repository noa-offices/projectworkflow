import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppRole } from "../supabase/types";
import { compareManufacturerUpdate, type ManufacturerPriceDifference } from "../products/manufacturer-update-diff";
import { buildPriceUpdateKit } from "../products/price-update-kit";
import { productTemplateFormSmartWorkspace } from "../products/product-template-form-smart-workspace";
import { parseSmartProductJsonImport } from "../products/smart-product-json-import";
import { MAX_ROWS, searchTerm, trim, unwrap } from "./format";

/** Same roles as the app's Price Updates page (requireProductPricingManager). */
export function canUseMcpPriceTools(role: AppRole | null): boolean {
  return role === "system_owner" || role === "admin_manager" || role === "procurement_manager" || role === "designer";
}

const MAX_JSON_CHARS = 1_500_000;
const DAY = 86_400_000;
const TEMPLATE_COLUMNS = "id,brand_id,template_name,internal_selection_name,template_code,item_code,description,default_specification,origin,supplier_name,currency,pricing_version,desking_size_pricing,variant_pricing,category_pricing,accessory_pricing,last_price_checked_at";
type Row = Record<string, unknown>;

export function priceDraftLink(templateId: string, draftId: string): string {
  return `https://erp.noaoffices.com/products/manage?template=${templateId}&editTemplate=${templateId}&mcpDraft=${draftId}`;
}

const asText = (value: unknown) => typeof value === "string" ? value : "";
const asJson = (value: unknown) => JSON.stringify(Array.isArray(value) ? value : []);

/** The saved template as the Smart Setup workspace the Prices Only screen compares against. */
export async function savedWorkspace(client: SupabaseClient, templateId: string) {
  const template = unwrap(await client.from("product_templates").select(TEMPLATE_COLUMNS).eq("id", templateId).maybeSingle(), "the product") as Row | null;
  if (!template) throw new Error("No product with that id is visible to you.");
  const snapshot: Record<string, string> = {
    template_name: asText(template.template_name), internal_selection_name: asText(template.internal_selection_name),
    template_code: asText(template.template_code), item_code: asText(template.item_code), description: asText(template.description),
    default_specification: asText(template.default_specification), origin: asText(template.origin), supplier_name: asText(template.supplier_name),
    currency: asText(template.currency),
    variant_pricing: asJson(template.variant_pricing), desking_size_pricing: asJson(template.desking_size_pricing),
    category_pricing: asJson(template.category_pricing), modular_item_pricing: "[]", accessory_pricing: asJson(template.accessory_pricing),
  };
  const saved = { variant_pricing: template.variant_pricing, desking_size_pricing: template.desking_size_pricing, category_pricing: template.category_pricing, accessory_pricing: template.accessory_pricing };
  return { template, workspace: productTemplateFormSmartWorkspace(snapshot, saved) };
}

export async function getPriceUpdateKit(client: SupabaseClient, args: { template_id: string }) {
  const { template, workspace } = await savedWorkspace(client, args.template_id);
  const kit = buildPriceUpdateKit(workspace.draft, { templateName: asText(template.template_name) || null, idGaps: workspace.idGaps });
  return {
    template_id: template.id,
    name: template.template_name,
    pricing_version: template.pricing_version,
    last_price_check: template.last_price_checked_at,
    stats: kit.stats,
    warnings: kit.warnings.filter((warning) => !/freshly opened|Unsaved edits/i.test(warning)),
    how_to_use: "Change only price values in current_template_json, keep every id, code and label as it is, then run check_price_update_json. Show the person the old and new prices before saving a draft.",
    instructions: kit.text.slice(0, kit.text.indexOf("\n\nCURRENT_TEMPLATE_JSON:")),
    current_template_json: kit.json,
  };
}

function priceLine(field: ManufacturerPriceDifference) {
  const old = typeof field.currentValue === "number" ? field.currentValue : null;
  const next = typeof field.incomingValue === "number" ? field.incomingValue : null;
  return {
    group: field.groupName,
    item: field.displayName ?? field.supplierCode ?? field.rowId,
    column: field.columnLabel ?? null,
    field: field.field,
    old_price: field.currentValue,
    new_price: field.incomingValue,
    change_percent: old && next !== null ? Math.round(((next - old) / old) * 1000) / 10 : null,
    currency: field.incomingCurrency ?? field.currentCurrency,
    flags: field.warnings?.map((warning) => `${warning.tone}: ${warning.label}`) ?? [],
  };
}

export async function checkPriceUpdateJson(client: SupabaseClient, args: { template_id: string; json: string; offset?: number }) {
  if (args.json.length > MAX_JSON_CHARS) return { status: "blocked" as const, blocking: ["The JSON is larger than Prices Only accepts (1.5 MB)."], saved: false };
  const { template, workspace } = await savedWorkspace(client, args.template_id);
  const parsed = parseSmartProductJsonImport(args.json, { pricesOnly: true });
  if (parsed.kind !== "valid" || !parsed.validation.draft) {
    const blocking = parsed.kind === "validation" ? parsed.validation.errors.map((issue) => `${issue.path}: ${trim(issue.message, 300)}`) : ["message" in parsed ? parsed.message : "Invalid JSON."];
    return { status: "blocked" as const, blocking: blocking.slice(0, MAX_ROWS), blocking_total: blocking.length, saved: false };
  }
  const diff = compareManufacturerUpdate(workspace, parsed.validation.draft);
  const changed = Object.values(diff.sections).flatMap((section) => section.matchedItems).flatMap((item) => item.priceFields.filter((field) => field.priceChanged));
  const offset = args.offset ?? 0;
  const notMatched = Object.values(diff.sections).flatMap((section) => section.newCandidates.map((item) => item.incoming.displayName ?? item.incoming.supplierCode ?? item.incoming.rowId));
  const blocking: string[] = [];
  if (!changed.length) blocking.push("No price changes were found against the saved product.");
  return {
    status: blocking.length ? "blocked" as const : "ok" as const,
    blocking,
    template_id: template.id,
    name: template.template_name,
    summary: diff.coverage,
    changed_prices_total: changed.length,
    changed_prices: changed.slice(offset, offset + MAX_ROWS).map(priceLine),
    offset,
    not_in_saved_product: notMatched.slice(0, MAX_ROWS),
    not_in_new_json: diff.summary.notFoundInImportedSource,
    ambiguous: diff.summary.ambiguousMatches,
    structural_differences: diff.summary.structuralDifferences,
    saved: false,
  };
}

export async function savePriceUpdateDraft(client: SupabaseClient, args: { template_id: string; json: string; title?: string; draft_id?: string }) {
  const check = await checkPriceUpdateJson(client, args);
  if (check.status !== "ok") return { ...check, saved: false as const, reason: "The prices do not pass the check yet. Fix them and save again." };
  let payload: unknown;
  try { payload = JSON.parse(args.json); } catch { return { saved: false as const, reason: "Send the JSON exactly as it should be pasted, with no text around it." }; }
  const title = (trim(args.title?.trim() || `New prices: ${check.name ?? "product"}`, 200) ?? "New prices").slice(0, 200);
  const brand = unwrap(await client.from("product_templates").select("brand_id").eq("id", args.template_id).maybeSingle(), "the product") as { brand_id: string | null } | null;
  const { data, error } = await client.rpc("mcp_save_draft", {
    p_kind: "template_price_update",
    p_title: title,
    p_payload: payload,
    p_check_report: { summary: check.summary, changed_prices_total: check.changed_prices_total },
    p_brand_id: brand?.brand_id ?? null,
    p_focus: null,
    p_draft_id: args.draft_id ?? null,
    p_target_record_id: args.template_id,
  });
  if (error || typeof data !== "string") {
    console.error("[mcp] draft write failed", { what: "price draft", code: error?.code });
    throw new Error(error?.message && /^Draft not found/.test(error.message) ? error.message : "Could not save the price draft.");
  }
  return {
    saved: true as const,
    draft_id: data,
    title,
    open_link: priceDraftLink(args.template_id, data),
    next_step: "Give the person open_link. It opens this product's Prices Only review with old and new prices; they choose which to apply and press Save. No price changes until they save.",
    changed_prices_total: check.changed_prices_total,
    summary: check.summary,
  };
}

type Brand = { id: string; name: string; last_price_list_checked_at: string | null; price_list_check_interval_days: number | null; price_check_mode: string | null };
type Batch = { id: string; brand_id: string; title: string | null; status: string; created_at: string; expected_matches: number | null };

export async function listPriceUpdateStatus(client: SupabaseClient, args: { search?: string; only_due?: boolean; offset?: number }) {
  const offset = args.offset ?? 0;
  let query = client.from("brands").select("id,name,last_price_list_checked_at,price_list_check_interval_days,price_check_mode").eq("is_active", true);
  const term = searchTerm(args.search);
  if (term) query = query.ilike("name", `%${term}%`);
  const brands = (unwrap(await query.order("name"), "brands") ?? []) as Brand[];
  const now = Date.now();
  const rows = brands.map((brand) => {
    const interval = brand.price_list_check_interval_days;
    const due = interval && brand.last_price_list_checked_at ? new Date(new Date(brand.last_price_list_checked_at).getTime() + interval * DAY) : null;
    return { brand, dueDate: due, isDue: !brand.last_price_list_checked_at || (due !== null && due.getTime() <= now) };
  }).filter((row) => !args.only_due || row.isDue);
  const page = rows.slice(offset, offset + MAX_ROWS);
  const batches = page.length ? (unwrap(await client.from("supplier_price_batches").select("id,brand_id,title,status,created_at,expected_matches")
    .in("brand_id", page.map((row) => row.brand.id)).is("completed_at", null).is("abandoned_at", null).order("created_at", { ascending: false }), "price reviews") ?? []) as Batch[] : [];
  return {
    total: rows.length,
    offset,
    brands: page.map(({ brand, dueDate, isDue }) => ({
      id: brand.id,
      name: brand.name,
      check_method: brand.price_check_mode,
      last_price_list_check: brand.last_price_list_checked_at,
      next_check_due: dueDate ? dueDate.toISOString().slice(0, 10) : null,
      due_now: isDue,
      open_reviews: batches.filter((batch) => batch.brand_id === brand.id).map((batch) => ({ id: batch.id, title: batch.title, status: batch.status, started: batch.created_at.slice(0, 10), lines: batch.expected_matches })),
    })),
  };
}
