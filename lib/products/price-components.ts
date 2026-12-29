/**
 * A product row priced from several supplier lines, for example a run of 3 desks = 1 x starter (111 606) + 2 x add-on (111 656).
 * Saved on the row as `price_components` (snake case, like the row's other saved fields) and in Smart Setup JSON as
 * `priceComponents`. The supplier price check compares the row price with the sum of part price x quantity, never with one part.
 *
 * Pure: used by the price targets, the Smart Setup draft parser, the saved-to-draft round trip and the connector change patches.
 */
import { normalizeManufacturerCode } from "./manufacturer-code";

export type PriceComponent = { code: string; quantity: number };

export const MAX_PRICE_COMPONENTS = 20;
export const MAX_PRICE_COMPONENT_QUANTITY = 999;

const compact = (code: string) => normalizeManufacturerCode(code).replace(/\s+/g, "");

/**
 * Reads saved or JSON parts. `none` = the row has no parts (absent, null or an empty list). `invalid` = something is there but it is
 * not a clean list, with the reason; such a row must never fall back to its single code. Codes are kept as written (trimmed).
 */
export function readPriceComponents(value: unknown): { kind: "none" } | { kind: "parts"; parts: PriceComponent[] } | { kind: "invalid"; reason: string } {
  if (value === undefined || value === null) return { kind: "none" };
  if (!Array.isArray(value)) return { kind: "invalid", reason: "Parts must be a list of { code, quantity }." };
  if (!value.length) return { kind: "none" };
  if (value.length > MAX_PRICE_COMPONENTS) return { kind: "invalid", reason: `A row can have at most ${MAX_PRICE_COMPONENTS} parts.` };
  const parts: PriceComponent[] = []; const seen = new Set<string>();
  for (const [index, raw] of value.entries()) {
    const item = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
    const code = typeof item?.code === "string" ? item.code.trim() : "";
    if (!code) return { kind: "invalid", reason: `Part ${index + 1} has no supplier code.` };
    const quantity = item?.quantity;
    if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_PRICE_COMPONENT_QUANTITY) return { kind: "invalid", reason: `Part ${index + 1} (${code}) needs a whole quantity from 1 to ${MAX_PRICE_COMPONENT_QUANTITY}.` };
    const key = compact(code);
    if (seen.has(key)) return { kind: "invalid", reason: `Code ${code} is listed twice. Give it once with its full quantity.` };
    seen.add(key);
    parts.push({ code, quantity });
  }
  return { kind: "parts", parts };
}

/** "111 606 x 1 + 111 656 x 2". Display only. */
export function priceComponentsText(parts: ReadonlyArray<{ code: string; quantity: number }>): string {
  return parts.map((part) => `${part.code} x ${part.quantity}`).join(" + ");
}

/** Sum of price x quantity, rounded to cents. */
export function priceComponentsTotal(parts: ReadonlyArray<{ price: number; quantity: number }>): number {
  return Math.round(parts.reduce((sum, part) => sum + part.price * part.quantity, 0) * 100) / 100;
}

/**
 * The `price_components` to keep on a saved row, for every save path that rebuilds rows field by field (form editors, server parsers,
 * Smart Setup adapters). Valid parts are kept as { code, quantity }; anything else that is there is kept exactly as it was, so the price
 * check still reports it instead of the row silently losing its parts. Absent or empty: nothing is added.
 */
export function persistedPriceComponents(value: unknown): { price_components?: Array<{ code: string; quantity: number }> } {
  const parts = readPriceComponents(value);
  if (parts.kind === "parts") return { price_components: parts.parts.map((part) => ({ code: part.code, quantity: part.quantity })) };
  if (parts.kind === "invalid" && value !== undefined && value !== null) return { price_components: structuredClone(value) as Array<{ code: string; quantity: number }> };
  return {};
}
