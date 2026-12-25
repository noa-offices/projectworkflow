/**
 * A bulk price check Claude prepares for a manual price check Brand: for every product, whether its prices match the new
 * supplier price list, which lines change, or that it was not found. Pure rules only; the app re-checks everything when the
 * person presses the one button, and saving still goes through the normal price writer and "Mark prices as checked".
 */
import { parsePriceInput, type ManualPriceLine } from "./manual-price-lines";

export type BrandPriceCheckResult = "matches" | "changed" | "not_found";
export type BrandPriceCheckChange = { key: string; row: string; column: string; oldPrice: number; newPrice: number; currency: string };
export type BrandPriceCheckProduct = {
  templateId: string;
  name: string;
  pricingVersion: string;
  result: BrandPriceCheckResult;
  /** Every editable line's price as Claude saw it, so a product edited since is never marked checked by mistake. */
  seen: Record<string, number>;
  changes: BrandPriceCheckChange[];
  note?: string;
};
export type BrandPriceCheckPayload = { brandId: string; releaseId: string; releaseEffectiveFrom: string; products: BrandPriceCheckProduct[] };

export const MAX_BRAND_CHECK_PRODUCTS = 500;

export type BrandCheckInputProduct = { template_id: string; result: BrandPriceCheckResult; changes?: Array<{ line_key: string; new_price: number }>; note?: string };
export type BrandCheckLiveProduct = { templateId: string; name: string; pricingVersion: string; lines: ManualPriceLine[] };

/** Checks Claude's findings against the live lines. Returns the products to store, or the problems to fix first. */
export function buildBrandPriceCheckProducts(input: BrandCheckInputProduct[], live: Map<string, BrandCheckLiveProduct>): { products: BrandPriceCheckProduct[]; problems: string[] } {
  const problems: string[] = [];
  const seenTemplates = new Set<string>();
  const products: BrandPriceCheckProduct[] = [];
  for (const item of input) {
    const product = live.get(item.template_id);
    if (!product) { problems.push(`${item.template_id}: not an active product of this brand.`); continue; }
    if (seenTemplates.has(item.template_id)) { problems.push(`${product.name}: listed twice.`); continue; }
    seenTemplates.add(item.template_id);
    const editable = product.lines.filter((line) => line.price !== null);
    const seen = Object.fromEntries(editable.map((line) => [line.key, line.price as number]));
    const changes: BrandPriceCheckChange[] = [];
    const keys = new Set<string>();
    for (const change of item.result === "changed" ? item.changes ?? [] : []) {
      const line = editable.find((candidate) => candidate.key === change.line_key);
      if (!line) { problems.push(`${product.name}: line ${change.line_key} is not one of its prices.`); continue; }
      if (keys.has(line.key)) { problems.push(`${product.name}: line ${change.line_key} is listed twice.`); continue; }
      keys.add(line.key);
      const parsed = parsePriceInput(String(change.new_price));
      if (!parsed.ok) { problems.push(`${product.name} ${line.rowName ?? line.code} ${line.columnName ?? ""}: ${parsed.message}`); continue; }
      if (parsed.value === line.price) continue;
      changes.push({ key: line.key, row: line.rowName ?? line.code, column: line.columnName ?? line.label, oldPrice: line.price as number, newPrice: parsed.value, currency: line.currency });
    }
    if (item.result !== "not_found" && !editable.length) { problems.push(`${product.name}: has no prices to check.`); continue; }
    const result: BrandPriceCheckResult = item.result === "not_found" ? "not_found" : changes.length ? "changed" : "matches";
    products.push({ templateId: product.templateId, name: product.name, pricingVersion: product.pricingVersion, result, seen, changes, ...(item.note?.trim() ? { note: item.note.trim().slice(0, 300) } : {}) });
  }
  return { products, problems };
}

export type BrandCheckApplyPlan =
  | { action: "save_and_mark"; changes: Array<{ key: string; newPrice: number }> }
  | { action: "mark_only" }
  | { action: "stop"; reason: string };

/**
 * What the one button does for one product now. Prices untouched since Claude looked: save the changes, then mark checked.
 * Prices already equal to the new ones (saved earlier, for example a second press): only mark checked. Anything else: stop.
 */
export function brandCheckApplyPlan(product: BrandPriceCheckProduct, liveLines: ManualPriceLine[]): BrandCheckApplyPlan {
  if (product.result === "not_found") return { action: "stop", reason: "Not found in the price list." };
  const live = new Map(liveLines.filter((line) => line.price !== null).map((line) => [line.key, line.price as number]));
  const seenKeys = Object.keys(product.seen);
  if (live.size !== seenKeys.length || seenKeys.some((key) => !live.has(key))) return { action: "stop", reason: "Its price lines changed since Claude checked. Open Update prices for this product." };
  const target = new Map(seenKeys.map((key) => [key, product.seen[key]]));
  for (const change of product.changes) target.set(change.key, change.newPrice);
  if (seenKeys.every((key) => live.get(key) === target.get(key))) return { action: "mark_only" };
  if (seenKeys.every((key) => live.get(key) === product.seen[key])) return { action: "save_and_mark", changes: product.changes.map((change) => ({ key: change.key, newPrice: change.newPrice })) };
  return { action: "stop", reason: "Its prices were edited since Claude checked. Open Update prices for this product." };
}

export function parseBrandPriceCheckPayload(value: unknown): BrandPriceCheckPayload | null {
  if (!value || typeof value !== "object") return null;
  const payload = value as Partial<BrandPriceCheckPayload>;
  if (typeof payload.brandId !== "string" || typeof payload.releaseId !== "string" || !Array.isArray(payload.products)) return null;
  return payload as BrandPriceCheckPayload;
}
