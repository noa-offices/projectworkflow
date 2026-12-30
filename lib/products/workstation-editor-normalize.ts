import { defaultCurrency, normalizeCurrency } from "../currencies";
import { parseNullablePricingNumber } from "./nullable-pricing";
import { reviewImportantRequirements } from "./smart-product-review";
import { persistedPriceComponents } from "./price-components";

/** Workstation (desking size) row shape and the normalizer the Workstation editor uses before writing its hidden form field. Moved unchanged from components/products/desking-size-pricing-table.tsx so the connector's headless save matches the editor. */
export type DeskingSizePricingRow = {
  id?: string;
  label?: string;
  supplier_price_list_code?: string;
  base_supplier_price_list_code?: string;
  length?: number;
  depth?: number;
  height?: number;
  dimension_unit?: string;
  layout_type?: string;
  default_price?: number | null;
  additional_price?: number | null;
  additional_supplier_price_list_code?: string;
  currency?: string;
  specification?: string;
  importantRequirements?: string[];
  price_components?: unknown;
  default_dimension?: string;
  sort_order?: number;
  is_active?: boolean;
};

export function numericValue(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

export function parseDimensionLabel(label?: string) {
  const parts = (label ?? "")
    .trim()
    .split(/\s*x\s*/i)
    .map((part) => Number(part.trim()))
    .filter((value) => Number.isFinite(value));

  if (parts.length !== 3) {
    return null;
  }

  return {
    length: parts[0],
    depth: parts[1],
    height: parts[2],
  };
}

export function normalizedLayoutType(value: unknown) {
  return value === "Linear" || value === "Cluster" || value === "Both" ? value : "Linear";
}

export function normalizedRow(row: DeskingSizePricingRow, index: number): DeskingSizePricingRow {
  const parsed = parseDimensionLabel(
    typeof row.default_dimension === "string" && row.default_dimension.trim()
      ? row.default_dimension
      : row.label,
  );
  const length = parsed?.length ?? numericValue(row.length);
  const depth = parsed?.depth ?? numericValue(row.depth);
  const height = parsed?.height ?? numericValue(row.height);
  const fallbackDimension = length && depth && height ? `${length} x ${depth} x ${height}` : "";
  const baseSupplierPriceListCode = row.base_supplier_price_list_code?.trim() || row.supplier_price_list_code?.trim() || "";

  return {
    id: row.id || `size-${index}`,
    label: row.label?.trim() || fallbackDimension,
    supplier_price_list_code: baseSupplierPriceListCode,
    base_supplier_price_list_code: baseSupplierPriceListCode,
    length,
    depth,
    height,
    dimension_unit: row.dimension_unit?.trim() || "cm",
    layout_type: normalizedLayoutType(row.layout_type),
    default_price: parseNullablePricingNumber(row.default_price),
    additional_price: parseNullablePricingNumber(row.additional_price),
    additional_supplier_price_list_code: row.additional_supplier_price_list_code?.trim() || "",
    currency: normalizeCurrency(row.currency ?? defaultCurrency),
    specification: row.specification?.trim() || "",
    importantRequirements: reviewImportantRequirements(Array.isArray(row.importantRequirements) ? row.importantRequirements.join("\n") : ""),
    ...persistedPriceComponents(row.price_components),
    default_dimension: row.default_dimension?.trim() || fallbackDimension,
    sort_order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : index,
    is_active: row.is_active !== false,
  };
}
