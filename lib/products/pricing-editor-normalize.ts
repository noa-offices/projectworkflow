import { defaultCurrency, normalizeCurrency } from "../currencies";
import { normalizeBaseModelEditorRow } from "./base-model-editor-row";
import { normalizeCategoryPriceLabel } from "./category-pricing-groups";
import { explicitCategoryPriceValue, explicitPricingCategoryLabels, manualDefaultPriceCategories, pricingColumns, type PricingColumn } from "./pricing-category-columns";
import { MODULAR_GROUP_PRICING_TYPE, MODULAR_ITEM_PRICING_TYPE, isDirectModularPricingGroup, modularItemPricingGroups } from "./modular-pricing";
import { hasExplicitPricingNumber, parseNullablePricingNumber } from "./nullable-pricing";
import type { BaseModelPricingSubgroup } from "./base-model-pricing-groups";
import { parseAccessoryConfigurationGroups, type AccessoryConditionalConfiguration } from "./accessory-conditional-configuration";
import { reviewImportantRequirements } from "./smart-product-review";
import { persistedPriceComponents } from "./price-components";
import { readWidthCheck } from "./cabinet-width-check";

/**
 * Row and group shapes of the Product Template pricing editors, and the pure normalizers they use
 * before writing their hidden form fields. Moved out of components/products/variant-pricing-tables.tsx
 * unchanged, so the editors and the connector's headless save (lib/products/headless-template-pricing.ts)
 * produce the same saved JSON.
 */
export type VariantPricingRow = {
  /** Primary priced System / Base row; omitted for ordinary Main Product rows. */
  role?: "system_base";
  id?: string;
  variant_name?: string;
  display_name?: string;
  supplier_price_list_code?: string;
  dimension?: string;
  price?: number | null;
  currency?: string;
  specification?: string;
  importantRequirements?: string[];
  price_components?: unknown;
  is_active?: boolean;
  sort_order?: number;
};

export type CategoryPricingRow = {
  category_label?: string;
  price_columns?: PricingColumn[];
  id?: string;
  group_id?: string;
  group_name?: string;
  items?: CategoryPricingRow[];
  price_categories?: string[];
  pricing_type?: string | null;
  pricing_category_id?: string | null;
  pricing_category_name?: string | null;
  variant_name?: string;
  display_name?: string;
  supplier_price_list_code?: string;
  dimension?: string;
  currency?: string;
  prices?: Record<string, number | null>;
  /** Direct-priced modular rows carry one scalar price instead of category cells. */
  price?: number | null;
  unavailable_categories?: string[];
  specification?: string;
  importantRequirements?: string[];
  price_components?: unknown;
  modular_default_dimension?: string | null;
  modular_default_specification?: string | null;
  modular_pricing_mode?: string | null;
  modular_composition?: { min_starters?: number | null; max_starters?: number | null } | null;
  modular_role?: string | null;
  /** Optional cross-group exclusivity marker: only one Direct Modular group sharing this value may hold a selection. */
  modular_selection_family?: string | null;
  /** Optional opt-in one-way-only marker: the modular way and the Base / Model way cannot be selected together. */
  modular_excludes_base_models?: boolean | null;
  is_active?: boolean;
  sort_order?: number;
  subgroups?: BaseModelPricingSubgroup[];
};

export type AccessoryPricingRow = {
  id?: string;
  group_name?: string;
  group_is_required?: boolean;
  default_item_ids?: string[];
  price_categories?: Array<{ id: string; label: string }>;
  items?: AccessoryPricingItem[];
  item_name?: string;
  supplier_price_list_code?: string;
  price?: number | null;
  currency?: string;
  dimension?: string;
  specification?: string;
  importantRequirements?: string[];
  price_components?: unknown;
  is_active?: boolean;
  sort_order?: number;
  conditional_configuration?: AccessoryConditionalConfiguration;
  /** Top group only: cabinet width check (lib/products/cabinet-width-check). Warns, never blocks. */
  width_check?: unknown;
  subgroups?: BaseModelPricingSubgroup[];
};

export type AccessoryPricingItem = {
  id?: string;
  item_name?: string;
  supplier_price_list_code?: string;
  price?: number | null;
  prices?: Record<string, number | null>;
  unavailable_price_categories?: string[];
  currency?: string;
  dimension?: string;
  specification?: string;
  importantRequirements?: string[];
  price_components?: unknown;
  is_active?: boolean;
  sort_order?: number;
};

export const defaultPriceCategories = manualDefaultPriceCategories;

export function idFor(prefix: string, sortOrder: number) {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${prefix}-${Date.now()}-${sortOrder}`;
}

export function normalizedPriceMap(prices?: Record<string, unknown> | null, includeDefaultPriceCategories = true) {
  const normalized = new Map<string, number | null>();

  if (includeDefaultPriceCategories) {
    defaultPriceCategories.forEach((category) => {
      normalized.set(category, null);
    });
  }

  Object.entries(prices ?? {}).forEach(([key, value]) => {
    const label = normalizeCategoryPriceLabel(key);
    if (!label) {
      return;
    }

    normalized.set(label, parseNullablePricingNumber(value));
  });

  return Object.fromEntries(normalized.entries());
}


export function normalizeVariant(row: VariantPricingRow, index: number): VariantPricingRow {
  return normalizeBaseModelEditorRow(row, index);
}

export function normalizeCategory(row: CategoryPricingRow, index: number, priceCategories?: string[]): CategoryPricingRow {
  // Same Modular role enum as Direct Modular rows; supports Matrix Modular composition
  // (for example a starter Bench row alongside intermediate Bench Extension rows that also
  // carry finish/category-dependent prices). Harmless for ordinary Category/Matrix rows.
  const role = row.modular_role === "starter" || row.modular_role === "intermediate" || row.modular_role === "terminal" ? row.modular_role : undefined;
  return {
    id: row.id || `category-${index}`,
    pricing_type: typeof row.pricing_type === "string" && row.pricing_type.trim()
      ? row.pricing_type.trim()
      : null,
    pricing_category_id:
      typeof row.pricing_category_id === "string" && row.pricing_category_id.trim()
        ? row.pricing_category_id.trim()
        : null,
    pricing_category_name:
      typeof row.pricing_category_name === "string" && row.pricing_category_name.trim()
        ? row.pricing_category_name.trim()
        : null,
    variant_name: row.variant_name?.trim() ?? "",
    display_name: row.display_name?.trim() ?? "",
    supplier_price_list_code: row.supplier_price_list_code?.trim() ?? "",
    dimension: row.dimension?.trim() ?? "",
    currency: normalizeCurrency(row.currency ?? defaultCurrency),
    prices: priceCategories
      ? Object.fromEntries(priceCategories.map((category) => [category, parseNullablePricingNumber(explicitCategoryPriceValue(row.prices, category))]))
      : normalizedPriceMap(row.prices),
    unavailable_categories: Array.from(new Set((row.unavailable_categories ?? []).filter((category) => !priceCategories || priceCategories.includes(category)))),
    specification: row.specification?.trim() ?? "",
    ...(row.importantRequirements?.length ? { importantRequirements: reviewImportantRequirements(row.importantRequirements.join("\n")) } : {}),
    ...persistedPriceComponents(row.price_components),
    modular_default_dimension:
      typeof row.modular_default_dimension === "string" && row.modular_default_dimension.trim()
        ? row.modular_default_dimension.trim()
        : null,
    modular_default_specification:
      typeof row.modular_default_specification === "string" && row.modular_default_specification.trim()
        ? row.modular_default_specification.trim()
        : null,
    ...(role ? { modular_role: role } : {}),
    is_active: row.is_active !== false,
    sort_order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : index,
  };
}

export function normalizeDirectModularRow(row: CategoryPricingRow, index: number): CategoryPricingRow {
  return {
    ...row,
    id: row.id || `modular-${index}`,
    pricing_type: MODULAR_ITEM_PRICING_TYPE,
    variant_name: row.variant_name?.trim() ?? "",
    display_name: row.display_name?.trim() ?? "",
    supplier_price_list_code: row.supplier_price_list_code?.trim() ?? "",
    dimension: row.dimension?.trim() ?? "",
    currency: normalizeCurrency(row.currency ?? defaultCurrency),
    price: parseNullablePricingNumber(row.price),
    modular_role: row.modular_role === "starter" || row.modular_role === "intermediate" || row.modular_role === "terminal" ? row.modular_role : undefined,
    specification: row.specification?.trim() ?? "",
    ...(row.importantRequirements?.length ? { importantRequirements: reviewImportantRequirements(row.importantRequirements.join("\n")) } : {}),
    is_active: row.is_active !== false,
    sort_order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : index,
  };
}

export function normalizeAccessoryItem(row: AccessoryPricingItem, index: number): AccessoryPricingItem {
  return {
    id: row.id || `add-on-${index}`,
    item_name: row.item_name?.trim() ?? "",
    supplier_price_list_code: row.supplier_price_list_code?.trim() ?? "",
    price: parseNullablePricingNumber(row.price),
    ...(row.prices ? { prices: Object.fromEntries(Object.entries(row.prices).map(([key, value]) => [key, parseNullablePricingNumber(value)])) } : {}),
    ...(row.unavailable_price_categories?.length ? { unavailable_price_categories: Array.from(new Set(row.unavailable_price_categories)) } : {}),
    currency: normalizeCurrency(row.currency ?? defaultCurrency),
    dimension: row.dimension?.trim() ?? "",
    specification: row.specification?.trim() ?? "",
    ...(row.importantRequirements?.length ? { importantRequirements: reviewImportantRequirements(row.importantRequirements.join("\n")) } : {}),
    ...persistedPriceComponents(row.price_components),
    is_active: row.is_active !== false,
    sort_order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : index,
  };
}

export function normalizeAccessoryGroup(row: AccessoryPricingRow, index: number): AccessoryPricingRow {
  const flatItem = row.item_name || row.supplier_price_list_code || row.price || row.dimension || row.specification
    ? [normalizeAccessoryItem(row, 0)]
    : [];

  return {
    id: row.id || `add-on-group-${index}`,
    group_name: row.group_name?.trim() || "Accessories",
    group_is_required: row.group_is_required === true,
    ...(row.default_item_ids?.length ? { default_item_ids: row.default_item_ids.filter((id) => (row.items ?? flatItem).some((item) => item.id === id)) } : {}),
    is_active: row.is_active !== false,
    sort_order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : index,
    ...(row.price_categories?.length ? { price_categories: row.price_categories.map((category) => ({ ...category })) } : {}),
    items: (row.items?.length ? row.items : flatItem).map(normalizeAccessoryItem),
    ...(row.conditional_configuration ? { conditional_configuration: row.conditional_configuration } : {}),
    ...(readWidthCheck(row.width_check) ? { width_check: readWidthCheck(row.width_check) } : {}),
    ...(row.subgroups ? { subgroups: row.subgroups.map((subgroup) => ({ ...subgroup, row_ids: [...subgroup.row_ids] })) } : {}),
  };
}

export function normalizeAccessoryGroups(rows?: AccessoryPricingRow[] | null) {
  const sourceRows = parseAccessoryConfigurationGroups(Array.isArray(rows) ? rows : []).groups as AccessoryPricingRow[];
  const groupedRows = sourceRows.filter((row) => row.group_name || row.items);
  const flatRows = sourceRows.filter((row) => !row.group_name && !row.items);
  const normalizedGroups = groupedRows.map(normalizeAccessoryGroup);

  if (flatRows.length) {
    normalizedGroups.push({
      id: "accessories",
      group_name: "Accessories",
      is_active: true,
      sort_order: normalizedGroups.length,
      items: flatRows.map(normalizeAccessoryItem),
    });
  }

  return normalizedGroups.length ? normalizedGroups : [];
}

export function categoryPricingRowWithColumns(
  row: CategoryPricingRow,
  priceCategories: string[],
): CategoryPricingRow {
  return {
    ...row,
    prices: Object.fromEntries(
      priceCategories.map((category) => [category, parseNullablePricingNumber(explicitCategoryPriceValue(row.prices, category))]),
    ),
    unavailable_categories: (row.unavailable_categories ?? []).filter((category) => priceCategories.includes(category)),
  };
}

export function newCategoryPricingRow(
  sortOrder: number,
  priceCategories: string[],
  currency: string,
): CategoryPricingRow {
  return {
    id: idFor("category", sortOrder),
    currency: normalizeCurrency(currency),
    prices: Object.fromEntries(priceCategories.map((category) => [category, null])),
    is_active: true,
    sort_order: sortOrder,
  };
}

export function rowHasMeaningfulValues(row: CategoryPricingRow) {
  if (
    row.variant_name?.trim() ||
    row.display_name?.trim() ||
    row.supplier_price_list_code?.trim() ||
    row.dimension?.trim() ||
    row.dimension?.trim() ||
    row.specification?.trim()
  ) {
    return true;
  }

  return Object.values(row.prices ?? {}).some((value) => hasExplicitPricingNumber(value));
}

export function normalizeCategoryGroup(
  row: CategoryPricingRow,
  index: number,
  includeDefaultPriceCategories = true,
): CategoryPricingRow {
  const explicitCategories = row.price_columns ? pricingColumns(row).map((column) => column.id) : explicitPricingCategoryLabels(row.price_categories);
  const priceCategories = Array.from(new Set([
    ...(explicitCategories.length ? explicitCategories : includeDefaultPriceCategories ? defaultPriceCategories : []),
    ...(explicitCategories.length ? [] : (row.price_categories ?? []).map(normalizeCategoryPriceLabel).filter(Boolean)),
    ...(explicitCategories.length ? [] : (row.items ?? []).flatMap((item) => Object.keys(item.prices ?? {}).map(normalizeCategoryPriceLabel).filter(Boolean))),
  ]));
  const items = Array.isArray(row.items)
    ? row.items.map((item, itemIndex) => normalizeCategory(item, itemIndex, priceCategories))
    : [];

  return {
    id: row.id || `category-group-${index}`,
    group_name: row.group_name?.trim() || "Finish Category Pricing",
    price_categories: priceCategories,
    price_columns: pricingColumns({ ...row, price_categories: priceCategories }),
    ...(row.category_label ? { category_label: row.category_label } : {}),
    is_active: row.is_active !== false,
    sort_order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : index,
    items,
    ...(row.subgroups ? { subgroups: row.subgroups.map((subgroup) => ({ ...subgroup, row_ids: [...subgroup.row_ids] })) } : {}),
  };
}

export function normalizeModularGroups(rows?: CategoryPricingRow[] | null, includeDefaultPriceCategories = true) {
  return modularItemPricingGroups(rows).map((group, groupIndex) => {
    const sourceGroup = group as CategoryPricingRow;
    const direct = isDirectModularPricingGroup(sourceGroup);
    const explicitCategories = sourceGroup.price_columns ? pricingColumns(sourceGroup).map((column) => column.id) : explicitPricingCategoryLabels(sourceGroup.price_categories);
    const priceCategories = Array.from(new Set([
      ...(direct ? [] : explicitCategories.length ? explicitCategories : includeDefaultPriceCategories ? defaultPriceCategories : []),
      ...(explicitCategories.length ? [] : (sourceGroup.price_categories ?? []).map(normalizeCategoryPriceLabel).filter(Boolean)),
      ...(explicitCategories.length ? [] : (sourceGroup.items ?? []).flatMap((item) => Object.keys(item.prices ?? {}).map(normalizeCategoryPriceLabel).filter(Boolean))),
    ]));

    return {
      ...sourceGroup,
      id: sourceGroup.id || `modular-group-${groupIndex}`,
      group_name: sourceGroup.group_name?.trim() || "Modular Items",
      is_active: sourceGroup.is_active !== false,
      pricing_type: MODULAR_GROUP_PRICING_TYPE,
      price_categories: direct ? [] : priceCategories,
      ...(!direct ? { price_columns: pricingColumns({ ...sourceGroup, price_categories: priceCategories }) } : {}),
      ...(direct ? { modular_pricing_mode: "direct" } : {}),
      ...(direct && sourceGroup.modular_composition ? { modular_composition: sourceGroup.modular_composition } : {}),
      ...(sourceGroup.modular_excludes_base_models === true ? { modular_excludes_base_models: true } : {}),
      sort_order: Number.isFinite(Number(sourceGroup.sort_order)) ? Number(sourceGroup.sort_order) : groupIndex,
      items: (sourceGroup.items ?? []).map((item, itemIndex) =>
        direct ? normalizeDirectModularRow(item, itemIndex) : normalizeCategory({
          ...item,
          pricing_type: MODULAR_ITEM_PRICING_TYPE,
        }, itemIndex, priceCategories)),
    };
  });
}

export function modularPriceCategories(groups: CategoryPricingRow[], includeDefaultPriceCategories = true) {
  const matrixGroups = groups.filter((group) => !isDirectModularPricingGroup(group));
  const declared = matrixGroups.flatMap((group) => group.price_columns ? pricingColumns(group).map((column) => column.id) : explicitPricingCategoryLabels(group.price_categories));
  return Array.from(new Set([
    ...(declared.length || !matrixGroups.length ? [] : includeDefaultPriceCategories ? defaultPriceCategories : []),
    ...matrixGroups.flatMap((group) => [
      ...explicitPricingCategoryLabels(group.price_categories),
      ...(explicitPricingCategoryLabels(group.price_categories).length ? [] : (group.price_categories ?? []).map(normalizeCategoryPriceLabel).filter(Boolean)),
      ...(explicitPricingCategoryLabels(group.price_categories).length ? [] : (group.items ?? []).flatMap((row) =>
        Object.keys(row.prices ?? {}).map(normalizeCategoryPriceLabel).filter(Boolean),
      )),
    ]),
  ]));
}

export function accessoryItemHasMeaningfulValues(row: AccessoryPricingItem) {
  return Boolean(
    row.item_name?.trim() ||
    row.supplier_price_list_code?.trim() ||
    row.specification?.trim() ||
    hasExplicitPricingNumber(row.price),
  );
}
