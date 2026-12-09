import { LEGACY_BASE_MODEL_GROUP_ID } from "./base-model-pricing-groups";
import type { ManufacturerPriceDifference, ManufacturerPricingType } from "./manufacturer-update-diff";
import { LEGACY_WORKSTATION_GROUP_ID } from "./workstation-pricing-groups";

type JsonRow = Record<string, unknown>;

export type ManufacturerPricingFormState = {
  deskingSizePricing: JsonRow[];
  variantPricing: JsonRow[];
  categoryPricing: JsonRow[];
  modularPricing: JsonRow[];
  accessoryPricing: JsonRow[];
};

export type ManufacturerPricePatchResult =
  | { ok: true; state: ManufacturerPricingFormState }
  | { ok: false; errors: string[] };

const parseRows = (value: string | undefined) => {
  try {
    const parsed: unknown = JSON.parse(value || "[]");
    return Array.isArray(parsed) ? parsed.filter((item): item is JsonRow => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
  } catch { return []; }
};

export function manufacturerPricingFormStateFromSnapshot(snapshot: Record<string, string>): ManufacturerPricingFormState {
  return {
    deskingSizePricing: parseRows(snapshot.desking_size_pricing),
    variantPricing: parseRows(snapshot.variant_pricing),
    categoryPricing: parseRows(snapshot.category_pricing),
    modularPricing: parseRows(snapshot.modular_item_pricing),
    accessoryPricing: parseRows(snapshot.accessory_pricing),
  };
}

export function manufacturerPricePatchKey(patch: ManufacturerPriceDifference) {
  return [patch.pricingType, patch.groupId, patch.rowId, patch.columnId ?? "", patch.field].join("\u0000");
}

function rowsForGroup(rows: JsonRow[], pricingType: ManufacturerPricingType, groupId: string) {
  const groupRows = (entry: JsonRow) => Array.isArray(entry.items) ? entry.items.filter((item): item is JsonRow => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [entry];
  if (pricingType === "base_model" && groupId === LEGACY_BASE_MODEL_GROUP_ID) {
    const legacyRows = rows.filter((entry) => Array.isArray(entry.items)
      ? entry.id === LEGACY_BASE_MODEL_GROUP_ID
      : entry.pricing_type !== "base_model_group");
    return { rows: legacyRows.flatMap(groupRows) };
  }
  if (pricingType === "workstation" && groupId === LEGACY_WORKSTATION_GROUP_ID) {
    return { rows: rows.flatMap(groupRows) };
  }
  const groups = rows.filter((entry) => entry.id === groupId);
  if (groups.length !== 1) return { rows: [] };
  return { rows: groupRows(groups[0]), group: groups[0] };
}

function sourceRows(state: ManufacturerPricingFormState, pricingType: ManufacturerPricingType) {
  if (pricingType === "workstation") return state.deskingSizePricing;
  if (pricingType === "base_model") return state.variantPricing;
  if (pricingType === "category_matrix") return state.categoryPricing;
  if (pricingType === "modular") return state.modularPricing;
  return state.accessoryPricing;
}

function priceValue(row: JsonRow, patch: ManufacturerPriceDifference) {
  if (patch.pricingType === "workstation") return patch.field === "additional_price" ? row.additional_price : row.default_price;
  if (patch.columnId) return priceCells(row)[patch.columnId];
  return row.price;
}

function priceCells(row: JsonRow): JsonRow {
  return row.prices && typeof row.prices === "object" && !Array.isArray(row.prices) ? row.prices as JsonRow : {};
}

function accessoryCategoryError(group: JsonRow | undefined, row: JsonRow, columnId: string) {
  const categories = group?.price_categories;
  if (!Array.isArray(categories) || !categories.some((category) => category?.id === columnId)) {
    return `Current accessory category '${columnId}' was not found.`;
  }
  const unavailable = row.unavailable_price_categories;
  return Array.isArray(unavailable) && unavailable.includes(columnId) ? `Accessory category '${columnId}' is unavailable.` : null;
}

function samePrice(value: unknown, expected: number | null) {
  if (value === null || value === "" || value === undefined) return expected === null;
  return typeof value === "number" && Number.isFinite(value) && value === expected;
}

export function applyManufacturerPricePatches(current: ManufacturerPricingFormState, patches: readonly ManufacturerPriceDifference[]): ManufacturerPricePatchResult {
  const state = structuredClone(current);
  const errors: string[] = [];
  const seen = new Set<string>();
  patches.forEach((patch) => {
    const key = manufacturerPricePatchKey(patch);
    if (seen.has(key)) { errors.push(`Duplicate price patch for ${patch.groupId}/${patch.rowId}/${patch.field}.`); return; }
    seen.add(key);
    if (patch.currencyChanged) { errors.push(`Currency differs for ${patch.groupId}/${patch.rowId}; Prices Only cannot apply it.`); return; }
    const { group, rows } = rowsForGroup(sourceRows(state, patch.pricingType), patch.pricingType, patch.groupId);
    const matches = rows.filter((row) => row.id === patch.rowId);
    if (matches.length !== 1) { errors.push(`Expected one current row for ${patch.groupId}/${patch.rowId}, found ${matches.length}.`); return; }
    const row = matches[0];
    if (!samePrice(priceValue(row, patch), patch.currentValue)) { errors.push(`Current price changed for ${patch.groupId}/${patch.rowId}/${patch.field}; refresh the comparison.`); return; }
    if (patch.columnId) {
      const prices = priceCells(row);
      const error = patch.pricingType === "accessory"
        ? accessoryCategoryError(group, row, patch.columnId)
        : Object.hasOwn(prices, patch.columnId) ? null : `Current price column '${patch.columnId}' was not found for ${patch.groupId}/${patch.rowId}.`;
      if (error) { errors.push(error); return; }
      row.prices = { ...prices, [patch.columnId]: patch.incomingValue };
    } else if (patch.pricingType === "category_matrix" || (patch.pricingType === "modular" && group?.modular_pricing_mode !== "direct")) {
      errors.push(`Price column is missing for ${patch.groupId}/${patch.rowId}.`);
    } else row[patch.field] = patch.incomingValue;
  });
  return errors.length ? { ok: false, errors } : { ok: true, state };
}
