/**
 * Decisions behind the builder's "Client brand" action: which rows change, what is stored, what the dialog previews and warns about.
 * Only source_component_data.client_facing is ever written; the real brand, country and supplier are never touched.
 */

import { canTakeBulkPercent } from "@/lib/local/bulk-row-actions";
import type { LocalQuotationItem } from "@/lib/local/quotation-workspace";
import {
  clientFacingMarker,
  readClientFacing,
  resolveClientFacingBrandOrigin,
  withClientFacing,
  type ClientFacing,
  type ClientFacingValue,
} from "./client-facing-brand";

export type ClientBrandMode = "keep" | "custom" | "hidden";
export type ClientBrandChoice = { brand: ClientBrandMode; brandText: string; origin: ClientBrandMode; originText: string };
/** A name the dialog can offer, from the saved list. */
export type SavedBrand = { name: string; country?: string | null };

function value(mode: ClientBrandMode, text: string): ClientFacingValue | null {
  if (mode === "keep") return { mode: "original" };
  if (mode === "hidden") return { mode: "hidden" };
  return text.trim() ? { mode: "custom", value: text.trim() } : null;
}

/** The override to store, or null while a custom name is still empty. */
export function clientBrandPatch(choice: ClientBrandChoice): ClientFacing | null {
  const brand = value(choice.brand, choice.brandText);
  const origin = value(choice.origin, choice.originText);
  return brand && origin ? { brand, origin } : null;
}

/** The dialog opens on the override the rows already share, so changing one part does not clear the other. */
export function clientBrandChoiceFor(rows: readonly LocalQuotationItem[]): ClientBrandChoice {
  const states = rows.map((row) => JSON.stringify(readClientFacing(row.source_component_data)));
  const shared = states.length && states.every((state) => state === states[0]) ? readClientFacing(rows[0].source_component_data) : readClientFacing(null);
  const part = (stored: ClientFacingValue) => ({
    mode: (stored.mode === "original" ? "keep" : stored.mode) as ClientBrandMode,
    text: stored.mode === "custom" ? stored.value : "",
  });
  const brand = part(shared.brand);
  const origin = part(shared.origin);
  return { brand: brand.mode, brandText: brand.text, origin: origin.mode, originText: origin.text };
}

/** Rows that have a brand / origin cell: the same rows that can be priced. */
export const eligibleClientBrandRows = (rows: readonly LocalQuotationItem[]) => rows.filter(canTakeBulkPercent);

export function clientBrandUpdates(rows: readonly LocalQuotationItem[], patch: ClientFacing) {
  const next = JSON.stringify(patch);
  return rows
    .filter((row) => JSON.stringify(readClientFacing(row.source_component_data)) !== next)
    .map((row) => ({ id: row.id, source_component_data: withClientFacing(row.source_component_data, patch) }));
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

export function clientBrandMessage(patch: ClientFacing, changed: number, skipped: number) {
  const action = patch.brand.mode === "original" && patch.origin.mode === "original" ? "cleared" : "set";
  return `Client brand ${action} on ${plural(changed, "row")}${skipped ? ` (${skipped} skipped: no brand on that row type)` : ""}.`;
}

export function clientBrandPreview(row: LocalQuotationItem, patch: ClientFacing) {
  const shown = resolveClientFacingBrandOrigin({
    brandName: row.brand_name_snapshot,
    origin: row.origin_snapshot,
    sourceComponentData: withClientFacing(row.source_component_data, patch),
  });
  return `Client will see: ${[shown.brand?.trim(), shown.origin?.trim()].filter(Boolean).join(" - ") || "nothing"}`;
}

/** The note in the builder's origin cell for a row with an override, or null. */
export function clientBrandNote(row: LocalQuotationItem, view: "client" | "internal") {
  const real = { brandName: row.brand_name_snapshot, origin: row.origin_snapshot, sourceComponentData: row.source_component_data };
  if (view === "internal") return clientFacingMarker(real);
  const shown = resolveClientFacingBrandOrigin(real);
  if (!shown.overridden) return null;
  return `Client sees: ${[shown.brand?.trim(), shown.origin?.trim()].filter(Boolean).join(" - ") || "nothing"}`;
}

const distinct = (values: Array<string | null | undefined>) => {
  const byKey = new Map<string, string>();
  for (const entry of values) {
    const text = entry?.trim();
    if (text) byKey.set(text.toLowerCase(), text);
  }
  return [...byKey.values()];
};

export function clientBrandSuggestions(items: readonly LocalQuotationItem[], savedBrands: readonly SavedBrand[]) {
  const used = items.map((item) => readClientFacing(item.source_component_data));
  // Saved names first, then names used on this quotation that the list does not already have.
  const saved = distinct(savedBrands.map((brand) => brand.name));
  const savedKeys = new Set(saved.map((name) => name.toLowerCase()));
  const own = distinct(used.map((state) => (state.brand.mode === "custom" ? state.brand.value : null)));
  return {
    brands: [...saved, ...own.filter((name) => !savedKeys.has(name.toLowerCase()))],
    countries: distinct([
      ...items.map((item) => item.origin_snapshot),
      ...used.map((state) => (state.origin.mode === "custom" ? state.origin.value : null)),
      ...savedBrands.map((brand) => brand.country),
    ]).sort((left, right) => left.localeCompare(right)),
  };
}

const savedBrandFor = (name: string, savedBrands: readonly SavedBrand[]) =>
  savedBrands.find((brand) => brand.name.trim().toLowerCase() === name.trim().toLowerCase());

export const savedBrandCountryFor = (name: string, savedBrands: readonly SavedBrand[]) =>
  savedBrandFor(name, savedBrands)?.country?.trim() || null;

/** Only a custom name that is not on the list yet can be added to it. */
export const canOfferAddToList = (choice: ClientBrandChoice, savedBrands: readonly SavedBrand[]) =>
  choice.brand === "custom" && Boolean(choice.brandText.trim()) && !savedBrandFor(choice.brandText, savedBrands);

/**
 * Fills in the picked brand's country. Only "keep the real country", or a country the list itself
 * filled in before, is replaced; a country the user chose stays.
 */
export function withSavedCountry(choice: ClientBrandChoice, savedBrands: readonly SavedBrand[], countryFromList: boolean) {
  if (choice.origin !== "keep" && !countryFromList) return { choice, countryFromList: false };
  const country = choice.brand === "custom" ? savedBrandCountryFor(choice.brandText, savedBrands) : null;
  if (country) return { choice: { ...choice, origin: "custom" as const, originText: country }, countryFromList: true };
  return { choice: countryFromList ? { ...choice, origin: "keep" as const, originText: "" } : choice, countryFromList: false };
}

export function sentQuotationWarning(status: string) {
  if (status === "draft") return null;
  return `This quotation is already ${status.replaceAll("_", " ")}. The client may have seen the real brand. Documents downloaded from now on will show the new brand.`;
}

const supplierKey = (row: LocalQuotationItem) => row.supplier_name_snapshot?.trim().toLowerCase() ?? "";

/** The Delivery Note groups by real supplier, so unselected rows that still show the real brand keep printing its name. */
export function sharedSupplierWarnings(allItems: readonly LocalQuotationItem[], selectedIds: readonly string[]) {
  const selected = new Set(selectedIds);
  const active = eligibleClientBrandRows(allItems.filter((row) => row.is_active !== false));
  const names = new Map<string, string>();
  for (const row of active) if (selected.has(row.id) && supplierKey(row) && !names.has(supplierKey(row))) names.set(supplierKey(row), row.supplier_name_snapshot!.trim());
  return [...names].flatMap(([key, name]) => {
    const others = active.filter((row) => !selected.has(row.id) && supplierKey(row) === key && readClientFacing(row.source_component_data).brand.mode === "original").length;
    if (!others) return [];
    const one = others === 1;
    return [`The supplier "${name}" is also on ${others} other ${one ? "row that still shows" : "rows that still show"} the real brand. The Delivery Note heading will still show the real supplier for ${one ? "that row" : "those rows"}. Select all of that supplier's rows to hide it.`];
  });
}

export function clientBrandTextWarning(rows: readonly LocalQuotationItem[]) {
  const count = rows.filter((row) => {
    const brand = row.brand_name_snapshot?.trim().toLowerCase() ?? "";
    return brand.length >= 3 && [row.item_name_snapshot, row.model_snapshot, row.item_code_snapshot, row.specification_snapshot, row.finish_snapshot, row.size_snapshot, row.notes]
      .some((text) => text?.toLowerCase().includes(brand));
  }).length;
  if (!count) return null;
  return `${count} selected ${count === 1 ? "row mentions the real brand in its text" : "rows mention the real brand in their text"} (item name or specification). The client will still see it there.`;
}
