// The configurator's active workstation sizes and modular groups, moved unchanged from product-library-selector.tsx
// so the connector's simulate_configuration reads the product exactly like the configurator does.
import { normalizeCurrency } from "@/lib/currencies";
import { modularItemPricingGroups } from "@/lib/products/modular-pricing";
import { workstationPricingGroups } from "@/lib/products/workstation-pricing-groups";
import type { CategoryPricingRow, DeskingSizePricingRow } from "@/lib/products/configuration-price";

function numberValue(value: unknown, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function parseSizeLabel(label?: string | null) {
  const normalized = (label ?? "")
    .replace(/[A-Za-z]+$/g, "")
    .trim();
  const parts = normalized
    .split(/\s*x\s*/i)
    .map((part) => Number(part.trim()))
    .filter((value) => Number.isFinite(value));

  if (parts.length !== 3) {
    return null;
  }

  return {
    depth: parts[1],
    height: parts[2],
    length: parts[0],
  };
}

function normalizedWorkstationLayoutType(value: unknown) {
  return value === "Linear" || value === "Cluster" || value === "Both" ? value : "Linear";
}

export function normalizedSizePricingRow(row: DeskingSizePricingRow, index: number): DeskingSizePricingRow {
  const parsedLabel = parseSizeLabel(
    typeof row.default_dimension === "string" && row.default_dimension.trim()
      ? row.default_dimension
      : row.label,
  );
  const length = parsedLabel?.length ?? numberValue(row.length);
  const depth = parsedLabel?.depth ?? numberValue(row.depth);
  const height = parsedLabel?.height ?? numberValue(row.height);
  const baseSupplierPriceListCode = row.base_supplier_price_list_code?.trim() || row.supplier_price_list_code?.trim() || "";

  return {
    ...row,
    additional_supplier_price_list_code: row.additional_supplier_price_list_code?.trim() || "",
    base_supplier_price_list_code: baseSupplierPriceListCode,
    currency: normalizeCurrency(row.currency ?? "AED"),
    default_dimension: row.default_dimension?.trim() || (length && depth && height ? `${length}x${depth}x${height}` : ""),
    depth,
    height,
    id: row.id ?? `size-${index}`,
    is_active: row.is_active !== false,
    label: row.label?.trim() || `${length}x${depth}x${height}`,
    length,
    layout_type: normalizedWorkstationLayoutType(row.layout_type),
    specification: row.specification?.trim() || "",
    supplier_price_list_code: baseSupplierPriceListCode,
    sort_order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : index,
  };
}

export function activeWorkstationPricingGroups(rows: unknown) {
  return workstationPricingGroups<DeskingSizePricingRow>(Array.isArray(rows) ? rows : [])
    .filter((group) => group.is_active)
    .map((group) => ({
      ...group,
      items: group.items
        .map((row, index) => normalizedSizePricingRow({ ...row, id: row.id || `${group.id}-size-${index}` }, index))
        .filter((row) => row.is_active !== false)
        .filter((row) => Boolean(row.label?.trim() || row.default_dimension?.trim() || numberValue(row.default_price) > 0 || numberValue(row.additional_price) > 0))
        .sort((left, right) => numberValue(left.sort_order) - numberValue(right.sort_order)),
    }));
}

export function activeModularGroups(rows?: CategoryPricingRow[] | null) {
  return modularItemPricingGroups(rows)
    .map((group, groupIndex) => {
      const sourceGroup = group as CategoryPricingRow;

      return {
      id: sourceGroup.id ?? `modular-group-${groupIndex}`,
      group_name: sourceGroup.group_name?.trim() || "Modular Items",
      is_active: sourceGroup.is_active !== false,
      sort_order: numberValue(sourceGroup.sort_order, groupIndex),
      // Preserve the Phase 2 direct-pricing mode and composition contract.
      modular_pricing_mode: sourceGroup.modular_pricing_mode ?? null,
      modular_composition: sourceGroup.modular_composition ?? null,
      modular_excludes_base_models: sourceGroup.modular_excludes_base_models === true,
      items: (sourceGroup.items ?? [])
        .filter((row) => row.is_active !== false)
        .filter((row) => row.variant_name || row.display_name || row.dimension || numberValue(row.price) > 0 || Object.values(row.prices ?? {}).some((price) => numberValue(price) > 0))
        .sort((left, right) => numberValue(left.sort_order) - numberValue(right.sort_order)),
    };
  })
    .filter((group) => group.is_active !== false)
    .filter((group) => group.items.length > 0)
    .sort((left, right) => left.sort_order - right.sort_order);
}
