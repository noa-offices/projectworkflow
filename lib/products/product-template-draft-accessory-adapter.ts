import type { ProductTemplateDraft, ProductTemplateDraftMatrixRow, ProductTemplateDraftOptionGroup, ProductTemplateDraftPricedRow } from "./product-template-draft";
import type { AccessoryItemRole, AccessoryModelApplicabilityRule, StructuralSupportCompatibleTarget } from "./accessory-conditional-configuration";
import { baseModelGroupRouteKey } from "./base-model-draft-groups";
import { directMatrixRowPrice, routeDraftPriceMatrices } from "./product-template-draft-pricing-routing";
import { allowUnlistedItems } from "./accessory-conditional-configuration-ui-state";
import { smartReviewMatrixOverrides, smartReviewRuleTarget, smartReviewSelectionContract, type SmartReviewRule, type SmartSetupReviewRoutingPlan } from "./smart-product-review-routing";
import { persistedPriceComponents } from "./price-components";
import type { WidthCheck } from "./cabinet-width-check";

type AccessoryGroup = {
  id: string;
  group_name: string;
  group_is_required: boolean;
  is_active: boolean;
  sort_order: number;
  default_item_ids?: string[];
  price_categories?: Array<{ id: string; label: string }>;
  items: Array<{ id: string; item_name: string; supplier_price_list_code: string; price: number | null; prices?: Record<string, number | null>; currency?: string; dimension?: string; specification: string; is_active: boolean; sort_order: number; role?: "companion" | "structural_support"; compatible_targets?: StructuralSupportCompatibleTarget[] }>;
  conditional_configuration?: { role: "accessory" | "conditional_option" | "companion"; selection: "unrestricted" | "exactly_one" | "at_least_one" | "choose_multiple"; applicability: AccessoryModelApplicabilityRule[] };
  /** Cabinet width check of a top group (lib/products/cabinet-width-check); warning only. */
  width_check?: WidthCheck;
};

export function mapReviewedRule(rule: SmartReviewRule): AccessoryModelApplicabilityRule {
  const target = smartReviewRuleTarget(rule);
  return {
    ...(rule.target && target ? { target } : { base_model_group_id: rule.baseModelGroupId, base_model_row_id: rule.baseModelRowId }),
    required: rule.required,
    visible: rule.visible !== false,
    ...(rule.allowedItemIds ? { allowed_item_ids: rule.allowedItemIds } : {}),
    ...(rule.fixedQuantity !== undefined ? { fixed_quantity: rule.fixedQuantity } : {}),
    ...(rule.scaleWithTargetQuantity === true ? { scale_with_target_quantity: true } : {}),
    ...(rule.suggestedQuantity !== undefined ? { suggested_quantity: rule.suggestedQuantity } : {}),
  };
}

function primaryCode(row: ProductTemplateDraftPricedRow | ProductTemplateDraftMatrixRow, warnings: string[], itemKind: string) {
  const codes = [...row.supplierCodes, ...row.referenceCodes];
  if (codes.length > 1) warnings.push(`${itemKind} '${row.label ?? row.displayName ?? row.id}' contains additional supplier/reference codes; only the primary code was applied.`);
  return codes[0] ?? "";
}

function mapItem(row: ProductTemplateDraftPricedRow | ProductTemplateDraftMatrixRow, price: number | null, index: number, warnings: string[], itemKind: string) {
  const dimension = row.dimensions?.rawText?.trim();
  const optionRole = (row as { role?: AccessoryItemRole }).role;
  const compatibleTargets = (row as { compatibleTargets?: StructuralSupportCompatibleTarget[] }).compatibleTargets;
  return { id: row.id, item_name: row.displayName ?? row.label ?? row.id, supplier_price_list_code: primaryCode(row, warnings, itemKind), price, ...("prices" in row && row.prices ? { prices: row.prices } : {}), ...persistedPriceComponents(row.priceComponents), currency: row.currency ?? undefined, ...(dimension ? { dimension } : {}), specification: row.specification ?? "", ...(optionRole === "companion" || optionRole === "structural_support" ? { role: optionRole } : {}), ...(optionRole === "structural_support" && compatibleTargets?.length ? { compatible_targets: compatibleTargets } : {}), ...(row.importantRequirements?.length ? { importantRequirements: row.importantRequirements } : {}), ...((row as { unavailablePriceCategoryIds?: string[] }).unavailablePriceCategoryIds?.length ? { unavailable_price_categories: (row as { unavailablePriceCategoryIds?: string[] }).unavailablePriceCategoryIds } : {}), is_active: row.isActive !== false, sort_order: index };
}

function topAccessContext(value: string) {
  return /\btop[- ]?access\b/i.test(value);
}

function explicitRequirement(specification: string | null, kind: "top" | "service") {
  if (!specification) return false;
  if (!/\balways complete with\b/i.test(specification)) return false;
  return kind === "top"
    ? /\b1\s+top[- ]?access\b/i.test(specification)
    : /\b1\s+(?:support\s+)?service unit\b/i.test(specification);
}

function selectionConfiguration(group: ProductTemplateDraftOptionGroup) {
  const optionalExactlyOne = group.selection.mode === "optional" && group.selection.minSelections === 0 && group.selection.maxSelections === 1;
  if (!optionalExactlyOne) return undefined;
  return { role: topAccessContext(group.label ?? "") ? "conditional_option" as const : "accessory" as const, selection: "exactly_one" as const, applicability: [] };
}

function selectionIsSafe(group: ProductTemplateDraftOptionGroup) {
  const { defaultItemIds, maxSelections, minSelections, mode } = group.selection;
  if (defaultItemIds.length) return false;
  if (mode === "optional" && minSelections === 0 && (maxSelections === null || maxSelections === 1)) return true;
  return (mode === "choose_multiple" && minSelections === 0 && maxSelections === null) ||
    (mode === "required_choose_at_least_one" && minSelections === 1 && maxSelections === null);
}

export function reviewedConfiguration(route: SmartSetupReviewRoutingPlan["routes"][number] | undefined) {
  const accessory = route?.accessory;
  if (!accessory) return undefined;
  // A plain group (role accessory, no rules) needs no conditional configuration; "required_at_least_one" only carries group_is_required.
  if (accessory.role === "accessory" && (accessory.selection === "optional_multiple" || accessory.selection === "required_at_least_one") && !accessory.rules.length) {
    return undefined;
  }
  const reviewedContract = smartReviewSelectionContract(accessory.selection);
  return {
    role: accessory.role,
    selection: reviewedContract.selection,
    applicability: accessory.rules.map(mapReviewedRule),
  };
}

export function mapDraftOptionGroupsToAccessories(draft: ProductTemplateDraft, reviewedPlan?: SmartSetupReviewRoutingPlan) {
  const warnings: string[] = [];
  const errors: string[] = [];
  const optionGroups: AccessoryGroup[] = draft.optionGroups.flatMap((group, groupIndex) => {
    // A Base / Model group converted to Accessory by Smart Setup keeps its base_model_group route key.
    const reviewedRoute = reviewedPlan?.routes.find((route) => route.key === `option:${group.id}`) ?? reviewedPlan?.routes.find((route) => route.key === baseModelGroupRouteKey(group.id) && route.destination === "accessory");
    if (reviewedPlan && reviewedRoute?.destination !== "accessory") return [];
    // A group with a reviewed accessory route has already been explicitly confirmed for Accessory
    // Pricing by Smart Setup Review, and the mapped configuration below comes from the reviewed
    // contract (reviewedConfiguration), not from the raw draft selection rule - so selectionIsSafe's
    // narrow raw-selection shape check only guards the unreviewed/raw-import path, never a group the
    // reviewer already routed to "accessory". Never drop a reviewed, actively-routed source group merely
    // because its own role is conditional_option/accessory/companion or another non-companion role.
    if (!reviewedRoute?.accessory && !selectionIsSafe(group)) {
      errors.push(`Option group '${group.label ?? group.id}' was not applied because its selection rule cannot be represented safely by Accessory Pricing.`);
      return [];
    }
    const reviewedContract = reviewedRoute?.accessory ? smartReviewSelectionContract(reviewedRoute.accessory.selection) : null;
    // An explicit reviewed contract is authoritative even when it intentionally emits
    // no conditional configuration (unrestricted accessory availability).
    const configuration = reviewedRoute?.accessory
      ? reviewedConfiguration(reviewedRoute)
      : group.conditionalConfiguration ?? selectionConfiguration(group);
    return [{
      id: group.id,
      group_name: reviewedRoute?.groupName ?? group.label ?? group.id,
      ...(group.priceCategories?.length ? { price_categories: group.priceCategories } : {}),
      group_is_required: reviewedContract?.required ?? group.selection.mode === "required_choose_at_least_one",
      is_active: group.isActive !== false,
      sort_order: groupIndex,
      ...(group.selection.defaultItemIds.length ? { default_item_ids: group.selection.defaultItemIds.filter((id) => group.items.some((item) => item.id === id)) } : {}),
      // Safety net: an item that is in no explicit allowed-item list would be hidden on every model, so it joins every list.
      ...(configuration ? { conditional_configuration: { ...configuration, applicability: allowUnlistedItems(configuration.applicability, group.items.map((item) => item.id)) } } : {}),
      items: group.items.map((item, itemIndex) => mapItem(item, item.price, itemIndex, warnings, "Accessory item")),
      ...(group.widthCheck ? { width_check: structuredClone(group.widthCheck) } : {}),
    }];
  });
  const matrixOverrides = reviewedPlan ? smartReviewMatrixOverrides(reviewedPlan) : {};
  const routing = routeDraftPriceMatrices(draft, matrixOverrides);
  const companionGroups: AccessoryGroup[] = routing.routes.flatMap((route, routeIndex) => {
    if (route.kind !== "companion") return [];
    const reviewedRoute = reviewedPlan?.routes.find((item) => item.key === `matrix:${route.matrix.id}`);
    const column = route.matrix.columns[0];
    if (!column) return [];
    return [{
      id: route.matrix.id,
      group_name: reviewedRoute?.groupName ?? route.matrix.label ?? route.matrix.id,
      group_is_required: reviewedRoute?.accessory ? smartReviewSelectionContract(reviewedRoute.accessory.selection).required : false,
      is_active: route.matrix.isActive !== false,
      sort_order: optionGroups.length + routeIndex,
      conditional_configuration: reviewedRoute?.accessory ? { role: reviewedRoute.accessory.role, selection: smartReviewSelectionContract(reviewedRoute.accessory.selection).selection, applicability: reviewedRoute.accessory.rules.map(mapReviewedRule) } : { role: "companion", selection: "exactly_one", applicability: [] },
      items: route.matrix.rows.map((item, itemIndex) => mapItem(item, directMatrixRowPrice(item, column) ?? null, itemIndex, warnings, "Companion item")),
    }];
  });
  const groups = [...optionGroups, ...companionGroups];
  if (reviewedPlan) return { groups, warnings, errors };
  const topGroup = groups.find((group) => group.conditional_configuration?.role === "conditional_option" && topAccessContext(group.group_name));
  const companionGroup = groups.find((group) => group.conditional_configuration?.role === "companion");
  const requirements = routing.routes.flatMap((route) => route.kind === "base_model" ? route.matrix.rows.map((row) => ({ groupId: route.matrix.id, rowId: row.id, specification: row.specification })) : []);
  const applyRules = (group: AccessoryGroup | undefined, kind: "top" | "service") => {
    if (!group?.conditional_configuration) return;
    const applicability = requirements.filter((item) => explicitRequirement(item.specification, kind)).map((item) => ({ base_model_group_id: item.groupId, base_model_row_id: item.rowId, required: true, visible: true }));
    if (applicability.length) group.conditional_configuration.applicability = applicability;
    else warnings.push(`${group.group_name} was imported without automatic model rules because no explicit matching requirement language was found. Use Conditional Rules to configure it manually.`);
  };
  applyRules(topGroup, "top");
  applyRules(companionGroup, "service");
  return { groups, warnings, errors };
}
