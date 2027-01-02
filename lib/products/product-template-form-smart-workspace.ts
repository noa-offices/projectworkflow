import { readWidthCheck } from "./cabinet-width-check";
import { baseModelPricingGroups, type BaseModelPricingSubgroup } from "./base-model-pricing-groups";
import { baseModelGroupRouteKey } from "./base-model-draft-groups";
import type { ProductTemplateDraft, ProductTemplateDraftBaseModelRow, ProductTemplateDraftCurrency, ProductTemplateDraftDimension, ProductTemplateDraftPricedRow } from "./product-template-draft";
import { createSmartSetupReviewRouting, type SmartReviewAccessoryConfiguration, type SmartSetupReviewRoutingPlan } from "./smart-product-review-routing";
import { ACCESSORY_APPLICABILITY_TARGET_KINDS, STRUCTURAL_SUPPORT_COMPATIBLE_TARGET_KINDS, type AccessoryApplicabilityTarget, type AccessoryItemRole, type StructuralSupportCompatibleTarget, type StructuralSupportCompatibleTargetKind } from "./accessory-conditional-configuration";
import type { SmartReviewedPricingSubgroups } from "./smart-product-row-images";
import { normalizeWorkstationPricing } from "./workstation-pricing-groups";
import { reviewImportantRequirements } from "./smart-product-review";
import { parseSupportedCurrency } from "../currencies";
import { pricingColumns } from "./pricing-category-columns";
import { readPriceComponents } from "./price-components";

type FormSnapshot = Record<string, string>;
type JsonRow = Record<string, unknown>;
const pricingFields = ["variant_pricing", "desking_size_pricing", "category_pricing", "modular_item_pricing", "accessory_pricing"] as const;
type SavedPricing = Partial<Record<typeof pricingFields[number], unknown>>;
export type ProductTemplatePricingIdGaps = { rows: number; groups: number; derivedModularMatrices: number };
const text = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : null;
const currency = (value: unknown): ProductTemplateDraftCurrency | null => parseSupportedCurrency(value);
const price = (value: unknown) => value === null || value === "" || value === undefined ? null : Number.isFinite(Number(value)) ? Number(value) : null;
const modularRole = (value: unknown): "starter" | "intermediate" | "terminal" | undefined => {
  const role = text(value);
  return role === "starter" || role === "intermediate" || role === "terminal" ? role : undefined;
};
const dimension = (value: unknown): ProductTemplateDraftDimension | null => text(value) ? { width: null, depth: null, height: null, diameter: null, unit: null, rawText: text(value) } : null;
const code = (value: unknown) => text(value) ? [text(value)!] : [];
const pricingRecords = (value: unknown): JsonRow[] => Array.isArray(value)
  ? value.filter((item): item is JsonRow => Boolean(item) && typeof item === "object" && !Array.isArray(item))
  : [];
const parse = (value: string) => { try { return pricingRecords(JSON.parse(value || "[]")); } catch { return []; } };
const readPricing = (value: unknown) => typeof value === "string" ? parse(value) : pricingRecords(value);

function countMissingPricingIds(pricing: SavedPricing) {
  let rows = 0;
  let groups = 0;
  for (const field of pricingFields) {
    for (const entry of readPricing(pricing[field])) {
      if (Array.isArray(entry.items)) {
        if (!text(entry.id)) groups++;
        rows += pricingRecords(entry.items).filter((item) => !text(item.id)).length;
      } else if (!text(entry.id)) rows++;
    }
  }
  return { rows, groups };
}
const row = (item: JsonRow, id: string): ProductTemplateDraftPricedRow => ({ id, label: text(item.variant_name ?? item.label ?? item.item_name), displayName: text(item.display_name ?? item.item_name), dimensions: dimension(item.dimension ?? item.default_dimension), currency: currency(item.currency), price: price(item.price ?? item.default_price), specification: text(item.specification), ...(Array.isArray(item.importantRequirements) ? { importantRequirements: reviewImportantRequirements(item.importantRequirements.filter((value): value is string => typeof value === "string").join("\n")) } : {}), ...(item.is_active === false ? { isActive: false } : {}), ...savedPriceComponents(item.price_components), supplierCodes: code(item.supplier_price_list_code ?? item.base_supplier_price_list_code), referenceCodes: [] });
// Saved parts come back exactly as saved, so open -> Save keeps them. Invalid saved parts are kept as written (never dropped): the
// draft check then reports them instead of the row silently losing them.
function savedPriceComponents(value: unknown): { priceComponents?: Array<{ code: string; quantity: number }> } {
  const parts = readPriceComponents(value);
  if (parts.kind === "parts") return { priceComponents: parts.parts };
  return parts.kind === "invalid" && Array.isArray(value) ? { priceComponents: value as Array<{ code: string; quantity: number }> } : {};
}
const matrixRow = (item: JsonRow, columns: string[], id: string) => { const base = row(item, id); const prices = (item.prices && typeof item.prices === "object" ? item.prices : {}) as Record<string, unknown>; return { id: base.id, label: base.label, displayName: base.displayName, dimensions: base.dimensions, currency: base.currency, specification: base.specification, supplierCodes: base.supplierCodes, referenceCodes: base.referenceCodes, ...(base.importantRequirements ? { importantRequirements: base.importantRequirements } : {}), ...(base.priceComponents ? { priceComponents: base.priceComponents } : {}), ...(base.isActive === false ? { isActive: false } : {}), prices: Object.fromEntries(columns.map((column) => [column, price(prices[column] ?? (column === "price" ? base.price : null))])), unavailableCategoryIds: Array.isArray(item.unavailable_categories) ? item.unavailable_categories.filter((category): category is string => typeof category === "string" && columns.includes(category)) : [] }; };
// Saved order is authoritative: sort_order (when present) decides the order, so open -> Apply -> save never reorders saved data.
const ordered = <T extends { sort_order?: unknown }>(items: T[]): T[] => items.map((item, index) => ({ item, index, key: typeof item.sort_order === "number" && Number.isFinite(item.sort_order) ? item.sort_order : index })).sort((left, right) => left.key - right.key || left.index - right.index).map((entry) => entry.item);
const subgroups = (value: unknown) => Array.isArray(value) ? value as BaseModelPricingSubgroup[] : [];
const savedOptionSelection = (group: JsonRow) => {
  const defaultItemIds = Array.isArray(group.default_item_ids) ? group.default_item_ids.filter((id): id is string => typeof id === "string") : [];
  const configuration = group.conditional_configuration && typeof group.conditional_configuration === "object" ? group.conditional_configuration as JsonRow : null;
  const exactlyOne = configuration?.selection === "exactly_one" && defaultItemIds.length > 0;
  return { mode: exactlyOne ? "choose_one" as const : "optional" as const, minSelections: 0, maxSelections: exactlyOne ? 1 : null, defaultItemIds };
};
const optionItemRole = (value: unknown): AccessoryItemRole | undefined => { const role = text(value); return role === "companion" || role === "structural_support" ? role : undefined; };
const optionItemCompatibleTargets = (value: unknown): StructuralSupportCompatibleTarget[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const targets = value.flatMap((raw): StructuralSupportCompatibleTarget[] => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
    const item = raw as JsonRow;
    const kind = text(item.kind);
    const groupId = text(item.group_id);
    const rowId = text(item.row_id);
    return kind && STRUCTURAL_SUPPORT_COMPATIBLE_TARGET_KINDS.includes(kind as StructuralSupportCompatibleTargetKind) && groupId && rowId
      ? [{ kind: kind as StructuralSupportCompatibleTargetKind, group_id: groupId, row_id: rowId }]
      : [];
  });
  return targets.length ? targets : undefined;
};
const applicabilityTarget = (value: unknown): AccessoryApplicabilityTarget | undefined => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as JsonRow;
  const kind = text(raw.kind);
  const groupId = text(raw.group_id);
  const rowId = text(raw.row_id);
  return kind && ACCESSORY_APPLICABILITY_TARGET_KINDS.includes(kind as AccessoryApplicabilityTarget["kind"]) && groupId && rowId
    ? { kind: kind as AccessoryApplicabilityTarget["kind"], group_id: groupId, row_id: rowId }
    : undefined;
};

function accessoryConfiguration(group: JsonRow): SmartReviewAccessoryConfiguration {
  const raw = group.conditional_configuration as JsonRow | undefined;
  const selection = raw?.selection === "exactly_one" ? (group.group_is_required ? "required_exactly_one" : "optional_exactly_one") : raw?.selection === "at_least_one" ? "required_at_least_one" : raw?.selection === "choose_multiple" ? "multiple" : !raw && group.group_is_required === true ? "required_at_least_one" : "optional_multiple";
  return { role: raw?.role === "conditional_option" || raw?.role === "companion" ? raw.role : "accessory", selection, rules: Array.isArray(raw?.applicability) ? raw.applicability.flatMap((rule) => {
    if (!rule || typeof rule !== "object") return [];
    const item = rule as JsonRow;
    const target = applicabilityTarget(item.target);
    return [{ ...(target ? { target } : { baseModelGroupId: text(item.base_model_group_id) ?? "", baseModelRowId: text(item.base_model_row_id) ?? "" }), required: item.required === true, visible: item.visible !== false, ...(Array.isArray(item.allowed_item_ids) ? { allowedItemIds: item.allowed_item_ids as string[] } : {}), ...(Number.isFinite(Number(item.fixed_quantity)) ? { fixedQuantity: Number(item.fixed_quantity) } : {}), ...(item.scale_with_target_quantity === true ? { scaleWithTargetQuantity: true } : {}), ...(Number.isFinite(Number(item.suggested_quantity)) && item.suggested_quantity !== undefined && item.suggested_quantity !== null ? { suggestedQuantity: Number(item.suggested_quantity) } : {}) }];
  }) : [] };
}

export function productTemplateFormSmartWorkspace(snapshot: FormSnapshot, savedPricing?: SavedPricing): {
  draft: ProductTemplateDraft;
  plan: SmartSetupReviewRoutingPlan;
  subgroups: SmartReviewedPricingSubgroups;
  idGaps: ProductTemplatePricingIdGaps;
} {
  const livePricing = Object.fromEntries(pricingFields.map((field) => [field, parse(snapshot[field])]));
  // The editor may already have filled missing IDs in its hidden fields. Check the saved records when available.
  const idGaps = countMissingPricingIds(savedPricing ?? livePricing);
  const usedIds = new Set(Object.values(livePricing).flatMap((records) => records.flatMap((entry) => [
    text(entry.id),
    ...pricingRecords(entry.items).map((item) => text(item.id)),
  ])));
  const idFor = (entry: JsonRow, fallback: string) => {
    const id = text(entry.id);
    if (id) return id;
    let available = fallback;
    for (let suffix = 2; usedIds.has(available); suffix++) available = `${fallback}-${suffix}`;
    usedIds.add(available);
    return available;
  };
  const baseGroups = baseModelPricingGroups<JsonRow>(livePricing.variant_pricing);
  const workstationGroups = normalizeWorkstationPricing<JsonRow>(livePricing.desking_size_pricing).groups;
  const categoryGroups = [...ordered(livePricing.category_pricing), ...ordered(livePricing.modular_item_pricing)];
  const accessoryGroups = ordered(livePricing.accessory_pricing);
  // Legacy flat group reopens as ungrouped rows; every explicit group reopens as native grouped rows
  // (never as a fake one-column matrix) so group id/label/role/subgroups round-trip.
  const baseRows: ProductTemplateDraftBaseModelRow[] = ordered(baseGroups).flatMap((group, groupIndex) => ordered(group.items).map((item, index) => ({
    ...row(item, idFor(item, `base-${groupIndex}-row-${index}`)),
    ...(group.isSyntheticLegacyGroup ? {} : { groupId: group.id, ...(text(group.group_name) ? { groupLabel: text(group.group_name)! } : {}), ...(group.is_active === false ? { groupIsActive: false } : {}) }),
    ...(item.role === "system_base" ? { role: "system_base" as const } : {}),
  })));
  // An empty non-modular copy of a modular group (same id, no rows, left by older saves, e.g. I Meet) is not a price matrix: skip it, or the ids clash.
  const modularIds = new Set(categoryGroups.filter((group) => group.pricing_type === "modular_group").map((group) => String(group.id ?? "")));
  const ghost = (group: JsonRow) => modularIds.has(String(group.id ?? "")) && !(Array.isArray(group.items) && group.items.length);
  const standardCategories = categoryGroups.filter((group) => group.pricing_type !== "modular_group" && !ghost(group)).map((group, index) => {
    const columns = pricingColumns(group);
    const categoryLabel = text(group.category_label);
    const id = idFor(group, `category-${index}`);
    return {
      id,
      ...(group.is_active === false ? { isActive: false } : {}),
      label: text(group.group_name),
      ...(categoryLabel ? { categoryLabel } : {}),
      columns: columns.map((column) => ({ id: column.id, label: column.label, dimensionCode: column.dimension_code })),
      rows: ordered(Array.isArray(group.items) ? group.items as JsonRow[] : []).map((item, rowIndex) => matrixRow(item, columns.map((column) => column.id), idFor(item, `${id}-row-${rowIndex}`))),
    };
  });
  const modularGroups = categoryGroups.filter((group) => group.pricing_type === "modular_group").map((group, index) => {
    const columns = pricingColumns(group);
    const id = idFor(group, `modular-${index}`);
    const base = { id, ...(group.is_active === false ? { isActive: false } : {}), label: text(group.group_name), defaultDimensions: dimension(group.modular_default_dimension), defaultSpecification: text(group.modular_default_specification) };
    if (group.modular_pricing_mode === "direct") {
      const composition = group.modular_composition && typeof group.modular_composition === "object" && !Array.isArray(group.modular_composition) ? group.modular_composition as JsonRow : null;
      return {
        ...base,
        ...(text(group.modular_selection_family) ? { selectionFamily: text(group.modular_selection_family)! } : {}),
        ...(group.modular_excludes_base_models === true ? { excludesBaseModels: true } : {}),
        pricingMode: "direct" as const,
        directRows: ordered(Array.isArray(group.items) ? group.items as JsonRow[] : []).map((item, rowIndex) => ({ ...row(item, idFor(item, `${id}-row-${rowIndex}`)), ...(modularRole(item.modular_role) ? { role: modularRole(item.modular_role) } : {}) })),
        ...(composition ? { composition: { minStarters: price(composition.min_starters) ?? 0, maxStarters: price(composition.max_starters) } } : {}),
      };
    }
    const composition = group.modular_composition && typeof group.modular_composition === "object" && !Array.isArray(group.modular_composition) ? group.modular_composition as JsonRow : null;
    return { ...base, ...(group.modular_excludes_base_models === true ? { excludesBaseModels: true } : {}), matrix: { id: `${id}-matrix`, label: text(group.group_name), columns: columns.map((column) => ({ id: column.id, label: column.label, dimensionCode: column.dimension_code })), rows: ordered(Array.isArray(group.items) ? group.items as JsonRow[] : []).map((item, rowIndex) => ({ ...matrixRow(item, columns.map((column) => column.id), idFor(item, `${id}-row-${rowIndex}`)), ...(modularRole(item.modular_role) ? { role: modularRole(item.modular_role) } : {}) })) }, ...(composition ? { composition: { minStarters: price(composition.min_starters) ?? 0, maxStarters: price(composition.max_starters) } } : {}) };
  });
  const optionGroups = accessoryGroups.map((group, index) => { const id = idFor(group, `accessory-${index}`); const priceCategories = Array.isArray(group.price_categories) ? group.price_categories.flatMap((value) => { const category = value as JsonRow; const id = text(category?.id); const label = text(category?.label); return id && label ? [{ id, label }] : []; }) : []; return { id, ...(group.is_active === false ? { isActive: false } : {}), label: text(group.group_name), selection: savedOptionSelection(group), ...(priceCategories.length ? { priceCategories } : {}), items: ordered(Array.isArray(group.items) ? group.items as JsonRow[] : [group]).map((item, itemIndex) => { const prices = item.prices && typeof item.prices === "object" && !Array.isArray(item.prices) ? item.prices as JsonRow : {}; const itemRole = optionItemRole(item.role); const compatibleTargets = itemRole === "structural_support" ? optionItemCompatibleTargets(item.compatible_targets) : undefined; return { ...row(item, idFor(item, `${id}-item-${itemIndex}`)), ...(priceCategories.length ? { prices: Object.fromEntries(priceCategories.map((category) => [category.id, price(prices[category.id])])) } : {}), ...(itemRole ? { role: itemRole } : {}), ...(Array.isArray(item.unavailable_price_categories) && item.unavailable_price_categories.length ? { unavailablePriceCategoryIds: item.unavailable_price_categories.filter((value): value is string => typeof value === "string") } : {}), ...(compatibleTargets ? { compatibleTargets } : {}) }; }), ...(readWidthCheck(group.width_check) ? { widthCheck: readWidthCheck(group.width_check)! } : {}) }; });
  const draft: ProductTemplateDraft = { version: 1, template: { templateName: text(snapshot.template_name), templateCode: text(snapshot.template_code), itemCode: text(snapshot.item_code), internalSelectionName: text(snapshot.internal_selection_name), description: text(snapshot.description), specification: text(snapshot.default_specification), origin: text(snapshot.origin), supplierName: text(snapshot.supplier_name), dimensions: null, supplierCodes: [], referenceCodes: [] }, defaultCurrency: currency(snapshot.currency), pricing: { workstationRows: ordered(workstationGroups).flatMap((group) => ordered(group.items).map((item, index) => { const layout = text(item.layout_type)?.toLowerCase(); return { ...row(item, idFor(item, `${group.id}-size-${index}`)), ...(group.isSyntheticLegacyGroup ? {} : { groupId: group.id, ...(text(group.group_name) ? { groupLabel: text(group.group_name)! } : {}) }), additionalPrice: price(item.additional_price), layoutType: layout === "linear" || layout === "cluster" || layout === "both" ? layout : null }; })), baseModelRows: baseRows, priceMatrices: standardCategories, modularGroups }, optionGroups, materialSuggestions: [], linkedFamilySuggestions: [], extractionWarnings: [], confidence: null, sources: [] };
  const plan = createSmartSetupReviewRouting(draft);
  const categoryMatrixIds = new Set(standardCategories.map((matrix) => matrix.id));
  plan.routes.forEach((route) => { if (route.sourceKind === "matrix" && categoryMatrixIds.has(route.sourceId)) { route.destination = "category_matrix"; route.recommendedDestination = "category_matrix"; } });
  accessoryGroups.forEach((group, index) => { const route = plan.routes.find((item) => item.key === `option:${optionGroups[index].id}`); if (route) { route.groupName = text(group.group_name) ?? route.groupName; route.accessory = accessoryConfiguration(group); } });
  const reviewed: SmartReviewedPricingSubgroups = {};
  baseGroups.forEach((group) => { if (group.subgroups?.length) reviewed[group.isSyntheticLegacyGroup ? "base_model:rows" : baseModelGroupRouteKey(group.id)] = subgroups(group.subgroups); });
  workstationGroups.forEach((group) => { if (group.subgroups?.length) reviewed["workstation:rows"] = [...(reviewed["workstation:rows"] ?? []), ...subgroups(group.subgroups)]; });
  categoryGroups.forEach((group) => { const key = group.pricing_type === "modular_group" ? `modular:${text(group.id)}` : `matrix:${text(group.id)}`; if (subgroups(group.subgroups).length) reviewed[key] = subgroups(group.subgroups); });
  accessoryGroups.forEach((group, index) => { if (subgroups(group.subgroups).length) reviewed[`option:${optionGroups[index].id}`] = subgroups(group.subgroups); });
  return {
    draft, plan, subgroups: reviewed,
    idGaps: { ...idGaps, derivedModularMatrices: modularGroups.filter((group) => "matrix" in group).length },
  };
}
