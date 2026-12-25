/**
 * PDF Extractor price list JSON, stored item by item so Claude can read only the part it needs through the connector.
 * The extractor has several export shapes (price records, price list view rows, nested { records: [...] } files), so each
 * item keeps its full original fields in `data` and only a few common fields are pulled out for searching.
 */
export const PRICE_LIST_JSON_MAX_RECORDS = 60000;
export const PRICE_LIST_JSON_CHUNK = 300;
const MAX_DATA_CHARS = 12000;

export type PriceListJsonRecord = { code: string | null; name: string | null; section: string | null; price: number | null; currency: string | null; page: number | null; data: Record<string, unknown> };

const ARRAY_KEYS = ["records", "price_records", "rows", "items", "articles", "data", "prices"];
const CODE_KEYS = ["supplier_code", "order_no", "item_code", "article_code", "article_no", "code", "model_code", "sku"];
const NAME_KEYS = ["model", "model_name", "family", "subfamily", "item_label", "option_item", "choice_label", "option_choice", "column_label", "name", "description"];
const SECTION_KEYS = ["category", "section", "group_label", "option_group", "item_type", "type"];
const PRICE_KEYS = ["price", "unit_price", "list_price", "net_price"];
const PAGE_KEYS = ["file_page", "page"];

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): string | null => {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return typeof value === "string" && value.trim() ? value.trim() : null;
};
const clip = (value: string | null, max: number) => (value && value.length > max ? value.slice(0, max) : value);

function findItems(root: unknown): unknown[] | null {
  if (Array.isArray(root)) return root;
  if (!isObject(root)) return null;
  for (const key of ARRAY_KEYS) if (Array.isArray(root[key]) && (root[key] as unknown[]).some(isObject)) return root[key] as unknown[];
  // Otherwise the largest list of objects anywhere at the top level.
  const lists = Object.values(root).filter((value): value is unknown[] => Array.isArray(value) && value.some(isObject));
  return lists.sort((a, b) => b.length - a.length)[0] ?? null;
}

function number(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const clean = value.replace(/[^\d.,-]/g, "");
  if (!clean) return null;
  // "1.234,50" (European) and "1,234.50" both become 1234.5.
  const normalized = /,\d{1,2}$/.test(clean) ? clean.replace(/\./g, "").replace(",", ".") : clean.replace(/,/g, "");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function pick(item: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) { const value = text(item[key]); if (value) return value; }
  return null;
}

/** One item as stored. Empty fields are left out of `data`; an oversized raw text is shortened. */
export function normalizePriceListJsonRecord(item: unknown): PriceListJsonRecord | null {
  if (!isObject(item)) return null;
  const data: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(item)) {
    if (value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length)) continue;
    data[key] = typeof value === "string" && value.length > 2000 ? value.slice(0, 2000) : value;
  }
  if (!Object.keys(data).length) return null;
  if (JSON.stringify(data).length > MAX_DATA_CHARS) return null;
  const names = [...new Set(NAME_KEYS.map((key) => text(item[key])).filter((value): value is string => Boolean(value)))];
  let price: number | null = null;
  for (const key of PRICE_KEYS) { price = number(item[key]); if (price !== null) break; }
  const pageValue = PAGE_KEYS.map((key) => number(item[key])).find((value) => value !== null) ?? null;
  return {
    code: clip(pick(item, CODE_KEYS), 200),
    name: clip(names.join(" · ") || null, 500),
    section: clip(pick(item, SECTION_KEYS), 500),
    price,
    currency: clip(text(item.currency), 10),
    page: pageValue !== null && Number.isInteger(pageValue) ? pageValue : null,
    data,
  };
}

export type PriceListJsonParse = { ok: true; items: unknown[]; usable: number; skipped: number } | { ok: false; message: string };

/** Reads the file in the browser: finds the list of items and counts how many can be stored. */
export function parsePriceListJson(textValue: string): PriceListJsonParse {
  let root: unknown;
  try { root = JSON.parse(textValue); } catch { return { ok: false, message: "This file is not valid JSON." }; }
  const items = findItems(root);
  if (!items?.length) return { ok: false, message: "No list of price items was found in this JSON." };
  if (items.length > PRICE_LIST_JSON_MAX_RECORDS) return { ok: false, message: `This file has ${items.length} items; at most ${PRICE_LIST_JSON_MAX_RECORDS} can be stored. Split it by section.` };
  const usable = items.filter((item) => normalizePriceListJsonRecord(item) !== null).length;
  if (!usable) return { ok: false, message: "None of the items could be read." };
  return { ok: true, items: items.filter((item) => normalizePriceListJsonRecord(item) !== null), usable, skipped: items.length - usable };
}
