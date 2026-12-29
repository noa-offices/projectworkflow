import type { SupabaseClient } from "@supabase/supabase-js";
import { buildBrandPriceCheckProducts, MAX_BRAND_CHECK_PRODUCTS, type BrandCheckInputProduct, type BrandCheckLiveProduct, type BrandPriceCheckPayload } from "../products/brand-price-check-draft";
import { latestPassedManualRelease, loadManualPriceState, resolveManualFamilyStatus } from "../products/manual-price-check";
import { manualLineFromTarget } from "../products/manual-price-lines";
import { supplierBrandTargets, supplierBusinessDate, supplierRows } from "../products/supplier-price-repository";
import { trim } from "./format";

/**
 * Bulk price check for a manual price check Brand. Claude reads every product's price lines, compares them with the supplier's
 * new price list, and saves ONE draft. Nothing changes until the person opens it and presses the one button in the app.
 */
const PAGE = 25;

export function brandPriceCheckLink(brandId: string, draftId: string): string {
  return `https://erp.noaoffices.com/products/price-updates/supplier-sources?brand=${brandId}&mcpDraft=${draftId}`;
}

async function loadBrand(client: SupabaseClient, brandId: string) {
  const brand = (await supplierRows<{ id: string; name: string; price_check_mode: string | null }>(client, "brands", "id,name,price_check_mode", { id: brandId, is_active: true })).at(0);
  if (!brand) throw new Error("Brand not found.");
  if (brand.price_check_mode === "supplier_codes") throw new Error(`${brand.name} uses supplier code price lists (Supplier Sources imports), not a manual price list. Check its products one at a time with get_template_price_lines (find them with search_product_templates).`);
  const state = (await loadManualPriceState(client, [brand.id])).get(brand.id);
  const today = supplierBusinessDate();
  const release = state ? latestPassedManualRelease(state.releases, today) : null;
  if (!state || !release) throw new Error("This brand has no released manual price list yet. Use New price list released on its Supplier Sources page first, or this brand uses supplier code imports instead.");
  const { targets, templates } = await supplierBrandTargets(client, brand.id, null, { includeCodeless: true });
  const live = new Map<string, BrandCheckLiveProduct>();
  for (const template of templates) live.set(template.id, { templateId: template.id, name: String(template.template_name ?? ""), pricingVersion: String(template.pricing_version), lines: [] });
  for (const target of targets) live.get(target.template_id)?.lines.push(manualLineFromTarget(target));
  return { brand, state, release, today, live };
}

export async function getBrandPriceLines(client: SupabaseClient, args: { brand_id: string; search?: string; only_due?: boolean; offset?: number }) {
  const { brand, state, release, today, live } = await loadBrand(client, args.brand_id);
  const search = args.search?.trim().toLowerCase();
  const rows = [...live.values()]
    .map((product) => ({ product, status: resolveManualFamilyStatus({ state, templateId: product.templateId, pricingVersion: product.pricingVersion, businessDate: today }).status }))
    .filter(({ product, status }) => (!search || product.name.toLowerCase().includes(search)) && (!args.only_due || status !== "price_checked"))
    .sort((a, b) => a.product.name.localeCompare(b.product.name));
  const offset = args.offset ?? 0;
  return {
    brand: brand.name,
    price_list_released: release.effectiveFrom,
    total_products: rows.length,
    offset,
    next_offset: offset + PAGE < rows.length ? offset + PAGE : null,
    how_to_check: "Compare each line's price with the supplier's new price list (same currency as shown). A line with parts is priced from several supplier codes: compare it with the sum of each part's list price x its quantity, never with one code; if any part is missing from the list, leave that product out (not_found) rather than guess. Then call save_brand_price_check_draft with every product: result matches (all prices equal), changed (give each changed line_key and new_price) or not_found (not in the price list; add a short note). Do not guess: if a product or size is unclear, use not_found with a note.",
    products: rows.slice(offset, offset + PAGE).map(({ product, status }) => ({
      template_id: product.templateId,
      product: product.name,
      status: status === "price_checked" ? "checked" : "due",
      lines: product.lines.filter((line) => line.price !== null).map((line) => ({ line_key: line.key, row: line.rowName ?? line.code, ...(line.modelCode ? { code: line.modelCode } : {}), ...(line.parts ? { parts: line.parts } : {}), column: line.columnName ?? line.label, price: line.price, currency: line.currency })),
    })),
  };
}

export async function saveBrandPriceCheckDraft(client: SupabaseClient, args: { brand_id: string; products: BrandCheckInputProduct[]; title?: string; draft_id?: string }) {
  if (args.products.length > MAX_BRAND_CHECK_PRODUCTS) throw new Error(`Send at most ${MAX_BRAND_CHECK_PRODUCTS} products in one draft.`);
  const { brand, state, release, today, live } = await loadBrand(client, args.brand_id);
  const { products, problems } = buildBrandPriceCheckProducts(args.products, live);
  if (problems.length) return { saved: false as const, reason: "Fix these and save again. Nothing was saved.", problems: problems.slice(0, 50), problems_total: problems.length };
  const payload: BrandPriceCheckPayload = { brandId: brand.id, releaseId: release.id, releaseEffectiveFrom: release.effectiveFrom, products };
  const title = (trim(args.title?.trim() || `${brand.name} price check, list of ${release.effectiveFrom}`, 200) ?? "Price check").slice(0, 200);
  const counts = { matches: products.filter((item) => item.result === "matches").length, changed: products.filter((item) => item.result === "changed").length, not_found: products.filter((item) => item.result === "not_found").length };
  const included = new Set(products.map((item) => item.templateId));
  const dueLeftOut = [...live.values()].filter((product) => !included.has(product.templateId) && resolveManualFamilyStatus({ state, templateId: product.templateId, pricingVersion: product.pricingVersion, businessDate: today }).status !== "price_checked").map((product) => product.name);
  const { data, error } = await client.rpc("mcp_save_draft", {
    p_kind: "brand_price_check",
    p_title: title,
    p_payload: payload,
    p_check_report: { ...counts, due_left_out: dueLeftOut.length },
    p_brand_id: brand.id,
    p_focus: null,
    p_draft_id: args.draft_id ?? null,
  });
  if (error || typeof data !== "string") {
    console.error("[mcp] draft write failed", { what: "brand price check", code: error?.code });
    throw new Error(error?.message && /^Draft not found/.test(error.message) ? error.message : "Could not save the price check draft.");
  }
  return {
    saved: true as const,
    draft_id: data,
    title,
    ...counts,
    price_changes: products.reduce((sum, item) => sum + item.changes.length, 0),
    due_products_not_included: dueLeftOut.slice(0, 50),
    open_link: brandPriceCheckLink(brand.id, data),
    next_step: "Give the person open_link. It opens the brand's Supplier Sources page with this check; they review it and press one button to save the changed prices and mark the matching products checked. Nothing changes until they press it.",
  };
}
