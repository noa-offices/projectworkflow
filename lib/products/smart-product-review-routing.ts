import { accessoryApplicabilityTargetKey, type AccessoryApplicabilityTarget, type AccessoryConfigurationRole, type AccessorySelectionMode } from "./accessory-conditional-configuration";
import { draftModularColumns, draftModularRows, type ProductTemplateDraft } from "./product-template-draft";
import { classifyDraftPriceMatrix } from "./product-template-draft-pricing-routing";
import type { DraftPriceMatrixRoute } from "./product-template-draft-pricing-routing";
import { LEGACY_BASE_MODEL_GROUP_ID } from "./base-model-pricing-groups";
import { baseModelGroupToOptionGroup, optionGroupConversionFingerprint, optionGroupToBaseModelRows, smartRouteConversionCheck, smartRouteConversionDestination } from "./smart-product-route-conversion";
import { baseModelGroupRouteKey, draftBaseModelGroupIds, draftBaseModelGroupLabel, draftBaseModelGroupRows, draftUngroupedBaseModelRows } from "./base-model-draft-groups";

export const SMART_REVIEW_DESTINATIONS = ["base_model", "workstation", "category_matrix", "modular", "accessory", "skip"] as const;
export type SmartReviewDestination = typeof SMART_REVIEW_DESTINATIONS[number];
export type SmartReviewSelection = "optional_multiple" | "optional_exactly_one" | "required_exactly_one" | "required_at_least_one" | "multiple";
export type SmartReviewRule = { baseModelGroupId?: string; baseModelRowId?: string; target?: AccessoryApplicabilityTarget; required: boolean; visible?: boolean; allowedItemIds?: string[]; fixedQuantity?: number; scaleWithTargetQuantity?: boolean; suggestedQuantity?: number };
export type SmartReviewAccessoryConfiguration = { role: AccessoryConfigurationRole; selection: SmartReviewSelection; rules: SmartReviewRule[] };
export type SmartReviewRoute = {
  key: string;
  sourceId: string;
  sourceKind: "matrix" | "option" | "workstation" | "base_model" | "base_model_group" | "modular";
  sourceName: string;
  groupName: string;
  rowCount: number;
  columnCount: number | null;
  recommendedDestination: SmartReviewDestination;
  destination: SmartReviewDestination;
  supportedDestinations: SmartReviewDestination[];
  accessory?: SmartReviewAccessoryConfiguration;
  /** Set when an option group is routed to Base / Model: the reviewed source state. Any later change to the source invalidates the conversion. */
  conversionFingerprint?: string;
};
export type SmartSetupReviewRoutingPlan = { routes: SmartReviewRoute[] };

/** Manual destination change. Offers the one conversion a source shape allows only when its eligibility check passes. */
export function smartRouteWithDestination(draft: ProductTemplateDraft, route: SmartReviewRoute, destination: SmartReviewDestination): SmartReviewRoute {
  const { conversionFingerprint: _previous, ...rest } = route;
  const next: SmartReviewRoute = { ...rest, destination };
  if (route.sourceKind === "option" && destination === "base_model") {
    const group = draft.optionGroups.find((item) => item.id === route.sourceId);
    if (group) next.conversionFingerprint = optionGroupConversionFingerprint(group);
  }
  if (destination === "accessory" && !next.accessory) next.accessory = { role: "accessory", selection: route.sourceKind === "base_model_group" ? "optional_exactly_one" : "optional_multiple", rules: [] };
  return next;
}

/** Outer review section for a group card: the user-selected destination wins over the original source classification. Skipped routes stay where their source put them. */
export function smartReviewCardPlacement(sourceKind: "base_model_group" | "option", destination: SmartReviewDestination | undefined): "system" | "accessories" {
  if (sourceKind === "base_model_group") return destination === "accessory" ? "accessories" : "system";
  return destination === "base_model" ? "system" : "accessories";
}

/** Why a route cannot currently use `destination`, or null when it can (natively supported or an eligible conversion). */
export function smartRouteDestinationBlockReason(draft: ProductTemplateDraft, route: SmartReviewRoute, destination: SmartReviewDestination): string | null {
  if (route.supportedDestinations.includes(destination)) return null;
  const check = smartRouteConversionCheck(draft, route, destination);
  return check.ok ? null : check.reason;
}

export function reorderSmartSetupReviewRoutes(plan: SmartSetupReviewRoutingPlan, key: string, direction: "up" | "down") {
  const index = plan.routes.findIndex((route) => route.key === key);
  const target = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || target < 0 || target >= plan.routes.length) return plan;
  const routes = [...plan.routes]; [routes[index], routes[target]] = [routes[target], routes[index]];
  return { ...plan, routes };
}

/**
 * Ordering among top-level review groups of the same kind (native System groups, Category/Matrix, Modular, Accessory ...).
 * Only the review/apply order changes: route identity, group ids, row ids, subgroup ids, pricing and images are untouched.
 */
export function smartRouteMoveState(plan: SmartSetupReviewRoutingPlan, key: string) {
  const route = plan.routes.find((item) => item.key === key);
  const peers = route ? plan.routes.filter((item) => item.sourceKind === route.sourceKind) : [];
  const index = peers.findIndex((item) => item.key === key);
  return { canMoveUp: index > 0, canMoveDown: index >= 0 && index < peers.length - 1 };
}

export function reorderSmartSetupReviewRoutesWithinKind(plan: SmartSetupReviewRoutingPlan, key: string, direction: "up" | "down") {
  const route = plan.routes.find((item) => item.key === key);
  if (!route) return plan;
  const peers = plan.routes.filter((item) => item.sourceKind === route.sourceKind);
  const peerIndex = peers.findIndex((item) => item.key === key);
  const other = peers[direction === "up" ? peerIndex - 1 : peerIndex + 1];
  if (!other) return plan;
  const routes = [...plan.routes];
  const from = routes.findIndex((item) => item.key === key); const to = routes.findIndex((item) => item.key === other.key);
  [routes[from], routes[to]] = [routes[to], routes[from]];
  return { ...plan, routes };
}

/** Items in reviewed route order (stable for items without a route); each entry keeps its original index for edits. */
export function orderItemsByRoute<T>(items: readonly T[], keyOf: (item: T) => string, plan?: SmartSetupReviewRoutingPlan | null): Array<{ item: T; index: number }> {
  const entries = items.map((item, index) => ({ item, index }));
  if (!plan) return entries;
  const position = (entry: { item: T }) => { const at = plan.routes.findIndex((route) => route.key === keyOf(entry.item)); return at < 0 ? Number.MAX_SAFE_INTEGER : at; };
  return [...entries].sort((left, right) => position(left) - position(right) || left.index - right.index);
}

function explicitRequirement(specification: string | null, kind: "top" | "service") {
  if (!specification || !/\balways complete with\b/i.test(specification)) return false;
  return kind === "top" ? /\b1\s+top[- ]?access\b/i.test(specification) : /\b1\s+(?:support\s+)?service unit\b/i.test(specification);
}

function sourceSelectionDefaults(selection?: ProductTemplateDraft["optionGroups"][number]["selection"]): SmartReviewAccessoryConfiguration | null {
  if (!selection) return null;
  const exactlyOne = selection.maxSelections === 1;
  if (selection.minSelections === 0) {
    return {
      role: "accessory",
      selection: exactlyOne ? "optional_exactly_one" : selection.mode === "choose_multiple" ? "multiple" : "optional_multiple",
      rules: [],
    };
  }
  return {
    role: "companion",
    selection: exactlyOne ? "required_exactly_one" : "required_at_least_one",
    rules: [],
  };
}

function accessoryDefaults(name: string, selection?: ProductTemplateDraft["optionGroups"][number]["selection"]): SmartReviewAccessoryConfiguration {
  const sourceDefaults = sourceSelectionDefaults(selection);
  if (sourceDefaults) return sourceDefaults;
  const top = /\btop[- ]?access\b/i.test(name);
  const service = /\b(?:service|support)\s+units?\b/i.test(name);
  return { role: service ? "companion" : top ? "conditional_option" : "accessory", selection: service || top ? "required_exactly_one" : "optional_multiple", rules: [] };
}

function reviewedAccessoryConfiguration(group: ProductTemplateDraft["optionGroups"][number]): SmartReviewAccessoryConfiguration | null {
  const configuration = group.conditionalConfiguration;
  if (!configuration) return null;
  const required = configuration.applicability.some((rule) => rule.required);
  const selection = configuration.selection === "exactly_one" ? (required ? "required_exactly_one" : "optional_exactly_one")
    : configuration.selection === "at_least_one" ? "required_at_least_one"
      : configuration.selection === "choose_multiple" ? "multiple" : "optional_multiple";
  return { role: configuration.role, selection, rules: configuration.applicability.map((rule) => ({
    ...(rule.target ? { target: rule.target } : { baseModelGroupId: rule.base_model_group_id, baseModelRowId: rule.base_model_row_id }),
    required: rule.required,
    visible: rule.visible,
    ...(rule.allowed_item_ids ? { allowedItemIds: rule.allowed_item_ids } : {}),
    ...(rule.fixed_quantity !== undefined ? { fixedQuantity: rule.fixed_quantity } : {}),
    ...(rule.scale_with_target_quantity === true ? { scaleWithTargetQuantity: true } : {}),
    ...(rule.suggested_quantity !== undefined ? { suggestedQuantity: rule.suggested_quantity } : {}),
  })) };
}

/** Kinds of target ("price_matrix" / "base_model") that other groups' rules point at inside each price matrix. */
function matrixTargetKinds(draft: ProductTemplateDraft) {
  const kinds = new Map<string, Set<string>>();
  const add = (target: { kind?: string; group_id?: string } | null | undefined) => {
    if (!target?.group_id || (target.kind !== "price_matrix" && target.kind !== "base_model")) return;
    const set = kinds.get(target.group_id) ?? new Set<string>(); set.add(target.kind); kinds.set(target.group_id, set);
  };
  draft.optionGroups.forEach((group) => {
    (group.conditionalConfiguration?.applicability ?? []).forEach((rule) => add(rule.target ? rule.target as { kind?: string; group_id?: string } : { kind: "base_model", group_id: rule.base_model_group_id }));
    group.items.forEach((item) => (item.compatibleTargets ?? []).forEach((target) => add(target as { kind?: string; group_id?: string })));
  });
  return kinds;
}

/**
 * Default destination of a price matrix, from its data shape only:
 *   - rows that other groups' rules point at as Category / Matrix (or Base / Model) rows keep that destination;
 *   - otherwise the classifier's recommendation, but only when the matrix supports it (several columns = Category / Matrix).
 * Never depends on the extraction focus.
 */
function defaultMatrixDestination(matrix: ProductTemplateDraft["pricing"]["priceMatrices"][number], supported: SmartReviewDestination[], targetKinds: Set<string> | undefined): SmartReviewDestination {
  if (targetKinds?.has("price_matrix")) return "category_matrix";
  if (targetKinds?.has("base_model") && supported.includes("base_model")) return "base_model";
  const recommendation = classifyDraftPriceMatrix(matrix);
  const recommended: SmartReviewDestination = recommendation.kind === "base_model" ? "base_model" : recommendation.kind === "companion" ? "accessory" : "category_matrix";
  return supported.includes(recommended) ? recommended : "category_matrix";
}

export function createSmartSetupReviewRouting(draft: ProductTemplateDraft): SmartSetupReviewRoutingPlan {
  const targetKinds = matrixTargetKinds(draft);
  const matrixRoutes: SmartReviewRoute[] = draft.pricing.priceMatrices.map((matrix) => {
    const oneColumn = matrix.columns.length === 1;
    const supportedDestinations: SmartReviewDestination[] = [...(oneColumn ? ["base_model", "category_matrix", "accessory"] as SmartReviewDestination[] : ["category_matrix"] as SmartReviewDestination[]), "skip"];
    const recommendedDestination = defaultMatrixDestination(matrix, supportedDestinations, targetKinds.get(matrix.id));
    return { key: `matrix:${matrix.id}`, sourceId: matrix.id, sourceKind: "matrix", sourceName: matrix.label ?? matrix.id, groupName: matrix.label ?? matrix.id, rowCount: matrix.rows.length, columnCount: matrix.columns.length, recommendedDestination, destination: recommendedDestination, supportedDestinations, ...(recommendedDestination === "accessory" ? { accessory: accessoryDefaults(matrix.label ?? matrix.id) } : {}) };
  });
  const optionRoutes: SmartReviewRoute[] = draft.optionGroups.map((group) => ({ key: `option:${group.id}`, sourceId: group.id, sourceKind: "option", sourceName: group.label ?? group.id, groupName: group.label ?? group.id, rowCount: group.items.length, columnCount: null, recommendedDestination: "accessory", destination: "accessory", supportedDestinations: ["accessory", "skip"], accessory: reviewedAccessoryConfiguration(group) ?? accessoryDefaults(group.label ?? group.id, group.selection) }));
  const ungroupedBaseModelRows = draftUngroupedBaseModelRows(draft.pricing);
  const routes: SmartReviewRoute[] = [
    ...(draft.pricing.workstationRows.length ? [{ key: "workstation:rows", sourceId: "workstationRows", sourceKind: "workstation" as const, sourceName: "Workstation Pricing", groupName: "Workstation Pricing", rowCount: draft.pricing.workstationRows.length, columnCount: null, recommendedDestination: "workstation" as const, destination: "workstation" as const, supportedDestinations: ["workstation", "skip"] as SmartReviewDestination[] }] : []),
    ...(ungroupedBaseModelRows.length ? [{ key: "base_model:rows", sourceId: "baseModelRows", sourceKind: "base_model" as const, sourceName: "Base / Model Pricing", groupName: "Base / Model Pricing", rowCount: ungroupedBaseModelRows.length, columnCount: null, recommendedDestination: "base_model" as const, destination: "base_model" as const, supportedDestinations: ["base_model", "skip"] as SmartReviewDestination[] }] : []),
    ...draftBaseModelGroupIds(draft.pricing).map((groupId) => { const label = draftBaseModelGroupLabel(draft.pricing, groupId); return { key: baseModelGroupRouteKey(groupId), sourceId: groupId, sourceKind: "base_model_group" as const, sourceName: label, groupName: label, rowCount: draftBaseModelGroupRows(draft.pricing, groupId).length, columnCount: null, recommendedDestination: "base_model" as const, destination: "base_model" as const, supportedDestinations: ["base_model", "skip"] as SmartReviewDestination[] }; }),
    ...matrixRoutes,
    ...draft.pricing.modularGroups.map((group) => ({ key: `modular:${group.id}`, sourceId: group.id, sourceKind: "modular" as const, sourceName: group.label ?? group.id, groupName: group.label ?? group.id, rowCount: draftModularRows(group).length, columnCount: draftModularColumns(group).length, recommendedDestination: "modular" as const, destination: "modular" as const, supportedDestinations: ["modular", "skip"] as SmartReviewDestination[] })),
    ...optionRoutes,
  ];
  const baseModels = [
    ...ungroupedBaseModelRows.map((row) => ({ groupId: LEGACY_BASE_MODEL_GROUP_ID, rowId: row.id, specification: row.specification })),
    ...draft.pricing.baseModelRows.flatMap((row) => row.groupId ? [{ groupId: row.groupId, rowId: row.id, specification: row.specification }] : []),
    ...draft.pricing.priceMatrices.flatMap((matrix) => matrixRoutes.find((route) => route.sourceId === matrix.id)?.destination === "base_model" ? matrix.rows.map((row) => ({ groupId: matrix.id, rowId: row.id, specification: row.specification })) : []),
  ];
  routes.forEach((route) => {
    if (!route.accessory || !["conditional_option", "companion"].includes(route.accessory.role)) return;
    // Draft-supplied applicability wins: this legacy specification heuristic exists only to
    // invent rules for groups that arrived without any, and must never overwrite an extracted
    // conditionalConfiguration (targets, allowed_item_ids, fixed_quantity, quantity scaling).
    if (route.accessory.rules.length) return;
    const kind = route.accessory.role === "companion" ? "service" : "top";
    route.accessory.rules = baseModels.filter((model) => explicitRequirement(model.specification, kind)).map((model) => ({ baseModelGroupId: model.groupId, baseModelRowId: model.rowId, required: true, fixedQuantity: 1 }));
  });
  return { routes };
}

export function smartReviewSelectionContract(selection: SmartReviewSelection): { selection: AccessorySelectionMode; required: boolean } {
  if (selection === "optional_exactly_one") return { selection: "exactly_one", required: false };
  if (selection === "required_exactly_one") return { selection: "exactly_one", required: true };
  if (selection === "required_at_least_one") return { selection: "at_least_one", required: true };
  if (selection === "multiple") return { selection: "choose_multiple", required: false };
  return { selection: "unrestricted", required: false };
}

export function smartReviewRuleTarget(rule: SmartReviewRule): AccessoryApplicabilityTarget | null {
  if (rule.target) return rule.target;
  return rule.baseModelGroupId && rule.baseModelRowId
    ? { kind: "base_model", group_id: rule.baseModelGroupId, row_id: rule.baseModelRowId }
    : null;
}

export function validateSmartSetupReviewRouting(draft: ProductTemplateDraft, plan: SmartSetupReviewRoutingPlan) {
  const errors: string[] = [];
  const routeKeys = new Set(plan.routes.map((route) => route.key));
  if (routeKeys.size !== plan.routes.length) errors.push("Duplicate reviewed routing groups were found.");
  const nativeGroupIds = new Set(draftBaseModelGroupIds(draft.pricing));
  draft.pricing.priceMatrices.forEach((matrix) => {
    if (nativeGroupIds.has(matrix.id) && plan.routes.find((route) => route.key === `matrix:${matrix.id}`)?.destination === "base_model") errors.push(`${matrix.label ?? matrix.id} uses the same group id as a native Base / Model group.`);
  });
  const modelTargets = new Set([
    ...(plan.routes.find((route) => route.key === "base_model:rows")?.destination === "base_model" ? draftUngroupedBaseModelRows(draft.pricing).map((row) => accessoryApplicabilityTargetKey({ kind: "base_model", group_id: LEGACY_BASE_MODEL_GROUP_ID, row_id: row.id })) : []),
    ...draft.pricing.baseModelRows.flatMap((row) => row.groupId && plan.routes.find((route) => route.key === baseModelGroupRouteKey(row.groupId!))?.destination === "base_model" ? [accessoryApplicabilityTargetKey({ kind: "base_model", group_id: row.groupId, row_id: row.id })] : []),
    ...draft.pricing.priceMatrices.flatMap((matrix) => {
      const destination = plan.routes.find((route) => route.key === `matrix:${matrix.id}`)?.destination;
      const kind = destination === "base_model" ? "base_model" : destination === "category_matrix" ? "price_matrix" : null;
      return kind ? matrix.rows.map((row) => accessoryApplicabilityTargetKey({ kind, group_id: matrix.id, row_id: row.id })) : [];
    }),
    ...draft.optionGroups.flatMap((group) => plan.routes.find((route) => route.key === `option:${group.id}`)?.destination === "base_model"
      ? group.items.map((item) => accessoryApplicabilityTargetKey({ kind: "base_model", group_id: group.id, row_id: item.id }))
      : []),
    ...draft.pricing.modularGroups.flatMap((group) => plan.routes.find((route) => route.key === `modular:${group.id}`)?.destination === "modular"
      ? draftModularRows(group).map((row) => accessoryApplicabilityTargetKey({ kind: "modular", group_id: group.id, row_id: row.id }))
      : []),
  ]);
  plan.routes.forEach((route) => {
    if (!route.supportedDestinations.includes(route.destination)) {
      const check = smartRouteConversionCheck(draft, route, route.destination, route.sourceKind === "option" ? route.conversionFingerprint ?? null : undefined);
      if (!check.ok) errors.push(`${route.sourceName} cannot be applied to the selected destination: ${check.reason}`);
    }
    if (route.destination !== "skip" && !route.groupName.trim()) errors.push(`${route.sourceName} requires a destination group name.`);
    if (route.destination !== "accessory") return;
    if (!route.accessory) errors.push(`${route.sourceName} requires Accessory / Configuration settings.`);
    const itemIds = new Set(route.sourceKind === "option"
      ? draft.optionGroups.find((group) => group.id === route.sourceId)?.items.map((item) => item.id) ?? []
      : route.sourceKind === "base_model_group" ? draftBaseModelGroupRows(draft.pricing, route.sourceId).map((row) => row.id)
      : draft.pricing.priceMatrices.find((matrix) => matrix.id === route.sourceId)?.rows.map((row) => row.id) ?? []);
    const ruleKeys = new Set<string>();
    route.accessory?.rules.forEach((rule) => {
      const target = smartReviewRuleTarget(rule);
      const key = target ? accessoryApplicabilityTargetKey(target) : "";
      if (!target) errors.push(`${route.sourceName} has an incomplete applicable model target.`);
      if (ruleKeys.has(key)) errors.push(`${route.sourceName} has a duplicate applicable model rule.`);
      if (key) ruleKeys.add(key);
      if (target?.kind === "option_item") {
        const optionRoute = plan.routes.find((item) => item.sourceKind === "option" && item.sourceId === target.group_id);
        const optionGroup = draft.optionGroups.find((group) => group.id === target.group_id);
        if (!optionRoute || optionRoute.destination !== "accessory" || !optionGroup?.items.some((item) => item.id === target.row_id)) errors.push(`${route.sourceName} references an option item that does not exist in its Accessory / Configuration group.`);
      } else if (target && !modelTargets.has(key)) errors.push(`${route.sourceName} references a row not routed to Base / Model, Category / Matrix, or Modular Pricing.`);
      if (rule.fixedQuantity !== undefined && (!Number.isInteger(rule.fixedQuantity) || rule.fixedQuantity <= 0)) errors.push(`${route.sourceName} has an invalid fixed quantity.`);
      if (rule.suggestedQuantity !== undefined && (!Number.isInteger(rule.suggestedQuantity) || rule.suggestedQuantity <= 0)) errors.push(`${route.sourceName} has an invalid suggested quantity.`);
      if (rule.suggestedQuantity !== undefined && rule.fixedQuantity !== undefined) errors.push(`${route.sourceName} uses both a fixed and a suggested quantity on one rule.`);
      if (rule.scaleWithTargetQuantity === true && rule.fixedQuantity === undefined) errors.push(`${route.sourceName} quantity scaling requires a fixed quantity.`);
      if (rule.scaleWithTargetQuantity === true && target?.kind !== "modular" && target?.kind !== "option_item" && target?.kind !== "base_model") errors.push(`${route.sourceName} quantity scaling is only supported for Modular, option item or Base/Model targets.`);
      // A main product row may need N units of the one chosen item (2 top access per table); a connected option item stays at 1.
      if (target?.kind === "option_item" && route.accessory?.selection === "required_exactly_one" && rule.scaleWithTargetQuantity !== true && rule.fixedQuantity !== undefined && rule.fixedQuantity !== 1) errors.push(`${route.sourceName} must use fixed quantity 1 for Required / Exactly One.`);
      if (route.accessory?.selection === "required_exactly_one" && rule.scaleWithTargetQuantity === true) errors.push(`${route.sourceName} quantity scaling cannot use Required / Exactly One.`);
      if (target?.kind === "option_item" && route.accessory?.selection === "optional_exactly_one") {
        if (rule.scaleWithTargetQuantity === true) errors.push(`${route.sourceName} quantity scaling cannot use Exactly One.`);
        else if (rule.fixedQuantity !== undefined && rule.fixedQuantity !== 1) errors.push(`${route.sourceName} must use total quantity 1 for Exactly One.`);
      }
      if (rule.allowedItemIds?.length === 0) errors.push(`${route.sourceName} requires at least one allowed item when Specific Items is selected.`);
      if (rule.allowedItemIds?.some((id) => !itemIds.has(id))) errors.push(`${route.sourceName} has an allowed item that is not part of the reviewed group.`);
    });
    errors.push(...fixedQuantityCombinationErrors(route.sourceName, route.accessory?.rules ?? []));
  });
  // Cross-option-group option_item dependency: an active (destination "accessory") option group whose own
  // conditionalConfiguration targets another option group via target.kind "option_item" requires that
  // referenced group to also remain routed to Accessory / Configuration; otherwise Apply would submit this
  // group while omitting the referenced one, leaving a dangling reference the server-side accessory pricing
  // validator rejects. Only outgoing dependencies from groups still being submitted are checked; a group
  // that does not exist at all is left to the existing applicable-model validation above.
  draft.optionGroups.forEach((group) => {
    const dependentRoute = plan.routes.find((item) => item.sourceKind === "option" && item.sourceId === group.id);
    if (dependentRoute?.destination !== "accessory") return;
    (dependentRoute.accessory?.rules ?? group.conditionalConfiguration?.applicability ?? []).forEach((rule) => {
      if (rule.target?.kind !== "option_item") return;
      const referencedGroupId = rule.target.group_id;
      const referencedGroup = draft.optionGroups.find((item) => item.id === referencedGroupId);
      if (!referencedGroup) return;
      const referencedRoute = plan.routes.find((item) => item.sourceKind === "option" && item.sourceId === referencedGroupId);
      if (referencedRoute?.destination === "accessory") return;
      const dependentLabel = group.label ?? group.id;
      const referencedLabel = referencedGroup.label ?? referencedGroupId;
      errors.push(`Required option dependency "${referencedLabel}" is skipped or not routed to Accessories, but "${dependentLabel}" still depends on it. Restore the referenced option group or skip the dependent group before applying.`);
    });
  });
  return { errors, valid: errors.length === 0 };
}

export function smartSetupRoutingSummary(plan: SmartSetupReviewRoutingPlan) {
  return SMART_REVIEW_DESTINATIONS.map((destination) => ({ destination, count: plan.routes.filter((route) => route.destination === destination).length }));
}

export function smartReviewMatrixOverrides(plan: SmartSetupReviewRoutingPlan) {
  return Object.fromEntries(plan.routes.filter((route) => route.sourceKind === "matrix").map((route) => [route.sourceId, route.destination === "base_model" ? "base_model" : route.destination === "category_matrix" ? "category_matrix" : route.destination === "accessory" ? "companion" : "skip"])) as Record<string, DraftPriceMatrixRoute["kind"]>;
}

/** Grouped rows are re-laid out group by group in reviewed route order (row order inside a group unchanged); ungrouped rows keep their positions. */
function orderedNativeGroupRows<T extends { groupId?: string }>(rows: T[], plan: SmartSetupReviewRoutingPlan): T[] {
  const groupOrder = plan.routes.filter((route) => route.sourceKind === "base_model_group").map((route) => route.sourceId);
  const rank = (row: T) => { const at = groupOrder.indexOf(row.groupId ?? ""); return at < 0 ? groupOrder.length : at; };
  const grouped = rows.map((row, index) => ({ row, index })).filter((entry) => entry.row.groupId).sort((left, right) => rank(left.row) - rank(right.row) || left.index - right.index).map((entry) => entry.row);
  let next = 0;
  return rows.map((row) => (row.groupId ? grouped[next++] : row));
}

export function draftForSmartSetupReviewApply(draft: ProductTemplateDraft, plan: SmartSetupReviewRoutingPlan): ProductTemplateDraft {
  const route = (key: string) => plan.routes.find((item) => item.key === key);
  // Converted routes are revalidated here so a direct Apply can never bypass the review gate or ship a lossy shape.
  const converted = plan.routes.filter((item) => item.destination !== "skip" && !item.supportedDestinations.includes(item.destination) && item.destination === smartRouteConversionDestination(item));
  converted.forEach((item) => {
    const check = smartRouteConversionCheck(draft, item, item.destination, item.sourceKind === "option" ? item.conversionFingerprint ?? null : undefined);
    if (!check.ok) throw new Error(`${item.sourceName} cannot be applied to the selected destination: ${check.reason}`);
  });
  const convertedRows = converted.flatMap((item) => item.sourceKind === "option" ? optionGroupToBaseModelRows(draft.optionGroups.find((group) => group.id === item.sourceId)!, item.groupName.trim() || item.sourceName) : []);
  const convertedGroups = converted.flatMap((item) => item.sourceKind === "base_model_group" ? [baseModelGroupToOptionGroup(draft, item.sourceId, item.groupName.trim() || item.sourceName)] : []);
  const ordered = <T extends { id: string }>(items: T[], sourceKind: SmartReviewRoute["sourceKind"]) => plan.routes.filter((item) => item.sourceKind === sourceKind).flatMap((item) => items.find((entry) => entry.id === item.sourceId) ?? []);
  return {
    ...draft,
    pricing: {
      ...draft.pricing,
      workstationRows: route("workstation:rows")?.destination === "workstation" ? draft.pricing.workstationRows : [],
      baseModelRows: orderedNativeGroupRows(draft.pricing.baseModelRows.flatMap((row) => {
        if (!row.groupId) return route("base_model:rows")?.destination === "base_model" ? [row] : [];
        const groupRoute = route(baseModelGroupRouteKey(row.groupId));
        return groupRoute?.destination === "base_model" ? [{ ...row, groupLabel: groupRoute.groupName.trim() || row.groupLabel || row.groupId }] : [];
      }), plan).concat(convertedRows),
      priceMatrices: ordered(draft.pricing.priceMatrices, "matrix").map((matrix) => ({ ...matrix, label: route(`matrix:${matrix.id}`)?.groupName ?? matrix.label })),
      modularGroups: ordered(draft.pricing.modularGroups, "modular").filter((group) => route(`modular:${group.id}`)?.destination === "modular").map((group) => ({ ...group, label: route(`modular:${group.id}`)?.groupName ?? group.label })),
    },
    optionGroups: ordered(draft.optionGroups, "option").filter((group) => route(`option:${group.id}`)?.destination === "accessory").map((group) => ({ ...group, label: route(`option:${group.id}`)?.groupName ?? group.label })).concat(convertedGroups),
  };
}

/**
 * Rows that can be picked together (modular rows, option items) whose fixed quantities can't be combined into one
 * number: some add up per unit (scale with quantity) and others give one total, or they give different totals.
 * The configurator locks the quantity box at that number, so such rules would leave nothing to add.
 */
export function fixedQuantityCombinationErrors(groupName: string, rules: readonly SmartReviewRule[]): string[] {
  const together = rules.filter((rule) => rule.visible !== false && rule.fixedQuantity !== undefined && (rule.target?.kind === "modular" || rule.target?.kind === "option_item"));
  const scaled = together.filter((rule) => rule.scaleWithTargetQuantity === true);
  const totals = [...new Set(together.filter((rule) => rule.scaleWithTargetQuantity !== true).map((rule) => rule.fixedQuantity))];
  if (scaled.length && totals.length) return [`${groupName}: some rows add their fixed quantity up per unit (scale with quantity) and others give one fixed total. When they are picked together the quantity can't be worked out, so nothing could be added. Make them all scale with quantity, or all one total.`];
  if (totals.length > 1) return [`${groupName}: rows that can be picked together ask for different fixed quantities (${totals.join(", ")}). When they are picked together the quantity can't be worked out, so nothing could be added. Turn on scale with quantity so they add up, or use one quantity.`];
  return [];
}
