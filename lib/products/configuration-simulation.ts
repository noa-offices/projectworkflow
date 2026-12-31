/**
 * simulate_configuration: runs the Product Library configurator's own logic for one product, without a browser.
 * It picks the rows the person gives, ticks accessory items one by one exactly as the configurator does on a tick
 * (shared tick code, lib/products/accessory-tick), and reads back what the screen would show: visible groups,
 * allowed items, quantities and whether each box can be edited, required items the configurator adds by itself,
 * linked products, validation messages, whether "Add to Local Workspace" is enabled, price lines with supplier
 * codes, and the total. Pure; saves nothing.
 *
 * The selector derivations mirrored here are guarded by configuration-simulation-drift.test.mts.
 */
import { accessoryApplicabilityTargetKey, type AccessoryApplicabilityTarget, type AccessoryGroupEvaluation } from "./accessory-conditional-configuration";
import { evaluateAccessoryRules } from "./accessory-rule-setup";
import { accessoryCheckboxTick, accessoryExactlyOnePick, accessoryExactlyOneQuantityEditable, accessoryQuantityEditable, followLockedQuantities, type AccessoryTick } from "./accessory-tick";
import { groupedStandardCategoryPricingRows } from "./category-pricing-groups";
import { activeAccessoryRows, activeVariantRows, categoryPriceColumns, priceConfiguration, priceModularItems, type CategoryPricingRow, type ConfigurationPriceComponent, type ConfigurationPriceLink, type ConfigurationPriceTemplate, type VariantPricingRow } from "./configuration-price";
import { activeModularGroups, activeWorkstationPricingGroups } from "./configurator-pricing-rows";
import { isDirectModularPricingGroup } from "./modular-pricing";
import { validateModularCompositionGroups } from "./modular-composition";
import { resolveMainAccessoryTargets } from "./main-accessory-targets";
import { mixedProductFamilies } from "./product-family-options";
import type { LinkedParentRow } from "./linked-default-accessories";
import { evaluateWidthChecks, widthCheckWarnings } from "./cabinet-width-check";
import { accessorySuggestedQuantities, nextSuggestedQuantityFills, refreshSuggestedQuantities, type SuggestedQuantityFills } from "./suggested-accessory-quantities";
import { configuratorModes } from "../quotations/configurator-choosers";
import { activeBaseModelPricingGroups, isSystemBaseRow, nativeBaseModelTargets, nativeSystemState, normalizeSystemQuantity, remapBaseModelTargetsToOwnerGroups } from "../quotations/native-system-base";
import { evaluateProductAccessorySelection } from "../quotations/product-accessory-configuration";
import { requiredCompanionItems, withRequiredOverride, type RequiredComponentOverrides } from "../quotations/required-component-overrides";
import { normalizeCurrency } from "../currencies";

export type SimulationTemplate = ConfigurationPriceTemplate & { desking_size_pricing?: unknown };
export type SimulationLink = ConfigurationPriceLink & { is_required?: boolean; allow_multiple?: boolean };
export type SimulationTick = { item_id: string; checked?: boolean; quantity?: number };
export type SimulationLinkedChoice = { link_id: string; qty: number; variant_row_id?: string; category_row_id?: string; price_column?: string; accessory_quantities?: Record<string, number> };
export type SimulationSelection = {
  variant_row_id?: string;
  category_group_id?: string;
  category_row_id?: string;
  price_column?: string;
  workstation_size_id?: string;
  system_row_id?: string;
  system_quantity?: number;
  modular_quantities?: Record<string, number>;
};
export type SimulationInput = {
  template: SimulationTemplate;
  components?: readonly ConfigurationPriceComponent[];
  links?: readonly SimulationLink[];
  linkedTemplates?: ReadonlyMap<string, SimulationTemplate>;
  selection: SimulationSelection;
  ticks?: readonly SimulationTick[];
  linked?: readonly SimulationLinkedChoice[];
};

type Group = ReturnType<typeof activeAccessoryRows>[number];
type Item = Group["items"][number];
type GroupView = { group_id: string; name: string; section: Section; required: boolean; choose: string; fixed_quantity?: number; suggested_quantities?: Record<string, number>; allowed_total: number; allowed: Array<{ id: string; name: string; code: string | null }>; selected: Array<{ id: string; name: string; quantity: number; editable: boolean }>; message?: string };
type Section = "Required Components" | "Conditional Options" | "Optional Items" | "Accessories / Optional Items" | "Structural Support";

const numberValue = (value: unknown, fallback = 0) => { const number = Number(value); return Number.isFinite(number) ? number : fallback; };
const pricingDisplayName = (row?: { display_name?: string; variant_name?: string } | null) => row?.display_name?.trim() || row?.variant_name?.trim() || "";
const round = (value: number) => Math.round(value * 100) / 100;
const MAX_ALLOWED_SHOWN = 30;

/** The rows and modes the configurator derives from the chosen rows (selector: the derivations before the accessory rules). */
function deriveSelection(template: SimulationTemplate, selection: SimulationSelection) {
  const notes: string[] = [];
  const activeWorkstationGroups = activeWorkstationPricingGroups(template.desking_size_pricing);
  const sizePricingRows = activeWorkstationGroups.flatMap((group) => group.items).sort((left, right) => numberValue(left.sort_order) - numberValue(right.sort_order));
  const variantRows = activeVariantRows(template.variant_pricing);
  const variantGroups = activeBaseModelPricingGroups<VariantPricingRow>(template.variant_pricing);
  const categoryGroups = groupedStandardCategoryPricingRows(template.category_pricing as CategoryPricingRow[]);
  const wantedCategoryGroupId = selection.category_group_id ?? categoryGroups.find((group) => group.items.some((row) => row.id === selection.category_row_id))?.id;
  const selectedCategoryGroup = categoryGroups.find((group) => group.id === wantedCategoryGroupId) ?? categoryGroups[0] ?? null;
  const categoryRows = (selectedCategoryGroup?.items ?? []).filter((row) => row.is_active !== false);
  const modularGroups = activeModularGroups(template.category_pricing as CategoryPricingRow[]);
  const modularRows = modularGroups.flatMap((group) => group.items);
  const allAccessoryGroups = variantGroups.some((group) => group.items.some(isSystemBaseRow)) ? remapBaseModelTargetsToOwnerGroups(activeAccessoryRows(template.accessory_pricing), variantGroups) : activeAccessoryRows(template.accessory_pricing);
  const usesWorkstationFlow = sizePricingRows.length > 0;
  const usesVariantPricing = !usesWorkstationFlow && variantRows.length > 0;
  const usesModularPricing = modularRows.length > 0;
  const usesDirectModularPricing = usesModularPricing && modularGroups.some((group) => isDirectModularPricingGroup(group));
  const mixedFamilies = usesVariantPricing && !nativeSystemState(variantGroups).active && mixedProductFamilies(variantGroups, categoryGroups);
  const usesCategoryPricing = (!usesVariantPricing || mixedFamilies) && categoryRows.length > 0;
  const templateModularQuantities = Object.fromEntries(Object.entries(selection.modular_quantities ?? {}).filter(([, qty]) => qty > 0));
  const nativeSystem = nativeSystemState(variantGroups, selection.system_row_id);
  const rawSelectedVariantRow = usesVariantPricing
    ? variantRows.find((row) => row.id === selection.variant_row_id && !isSystemBaseRow(row) && (!nativeSystem.active || nativeSystem.eligibleGroups.some((group) => group.items.some((item) => item.id === row.id)))) ?? null
    : null;
  if (selection.variant_row_id && !usesWorkstationFlow && !rawSelectedVariantRow) notes.push(`Base / Model row ${selection.variant_row_id} is not offered on screen.`);
  const modularQuantitySelected = usesModularPricing && modularGroups.some((group) => group.items.some((row) => Math.max(0, Math.trunc(numberValue(templateModularQuantities[row.id ?? row.variant_name ?? row.display_name ?? ""]))) > 0));
  for (const id of Object.keys(templateModularQuantities)) if (!modularRows.some((row) => (row.id ?? row.variant_name ?? row.display_name) === id)) notes.push(`Modular row ${id} is not offered on screen.`);
  const pricingModes = configuratorModes({
    hasModularRows: usesModularPricing, hasWorkstationRows: false, hasBaseModelRows: usesVariantPricing, hasPriceMatrixRows: usesCategoryPricing,
    modularSelected: modularQuantitySelected, workstationSelected: false, baseModelSelected: Boolean(rawSelectedVariantRow),
    priceMatrixSelected: usesCategoryPricing && categoryRows.some((row) => Boolean(row.id) && row.id === selection.category_row_id),
  });
  if (pricingModes.exclusive && pricingModes.mode === "modular" && (rawSelectedVariantRow || selection.category_row_id)) notes.push("Modular rows and a model or matrix row were both given; the screen keeps the modular rows and ignores the model.");
  const modularModeActive = pricingModes.exclusive && pricingModes.mode === "modular";
  const selectedVariantRow = modularModeActive ? null : rawSelectedVariantRow;
  const selectedWorkstationVariantRow = usesWorkstationFlow ? variantRows.find((row) => row.id === selection.variant_row_id) ?? null : null;
  const selectedVariantGroup = selectedVariantRow ? variantGroups.find((group) => group.items.some((row) => row.id === selectedVariantRow.id)) ?? null : null;
  const selectedCategoryRow = usesCategoryPricing && !modularModeActive
    ? categoryRows.find((row) => row.id === selection.category_row_id) ?? (usesModularPricing || mixedFamilies ? null : categoryRows[0] ?? null)
    : null;
  if (selection.category_row_id && !selectedCategoryRow) notes.push(`Price matrix row ${selection.category_row_id} is not offered on screen.`);
  const availableCategoryColumns = usesModularPricing && !pricingModes.usePriceMatrix
    ? categoryPriceColumns(modularRows)
    : (selectedCategoryGroup?.price_categories ?? categoryPriceColumns(template.category_pricing as CategoryPricingRow[]));
  const wantedColumn = selection.price_column?.trim();
  const columnById = wantedColumn ? (selectedCategoryGroup?.price_columns ?? []).find((column) => column.id === wantedColumn || column.label?.trim().toLowerCase() === wantedColumn.toLowerCase())?.id ?? wantedColumn : undefined;
  const selectedFabricCategory = columnById && availableCategoryColumns.includes(columnById) ? columnById : availableCategoryColumns[0] ?? "";
  if (wantedColumn && selectedFabricCategory !== columnById) notes.push(`Price column ${wantedColumn} is not offered; the screen uses ${selectedFabricCategory || "none"}.`);
  const selectedMatrixColumn = selectedCategoryGroup?.price_columns.find((column) => column.id === selectedFabricCategory);
  const selectedModularItems = priceModularItems(modularGroups, templateModularQuantities, selectedFabricCategory);
  const modularInUse = usesModularPricing && selectedModularItems.length > 0;
  const modularCompositionIssue = validateModularCompositionGroups(
    modularGroups,
    (groupId, rowId) => numberValue(templateModularQuantities[rowId] ?? 0) * (modularGroups.some((group) => group.id === groupId && group.items.some((row) => (row.id ?? "") === rowId)) ? 1 : 0),
  );
  const hasUnavailableSelectedPrice = (usesModularPricing && !usesDirectModularPricing && selectedModularItems.some((line) => line.row.unavailable_categories?.includes(selectedFabricCategory))) || Boolean(usesCategoryPricing && selectedCategoryRow?.unavailable_categories?.includes(selectedFabricCategory));
  const selectedSizeRow = sizePricingRows.find((row) => row.id === selection.workstation_size_id) ?? sizePricingRows[0] ?? null;
  if (selection.workstation_size_id && selectedSizeRow?.id !== selection.workstation_size_id) notes.push(`Workstation size ${selection.workstation_size_id} is not offered; the screen starts on ${selectedSizeRow?.label ?? "none"}.`);
  const selectedWorkstationGroup = selectedSizeRow ? activeWorkstationGroups.find((group) => group.items.some((row) => row.id === selectedSizeRow.id)) ?? null : null;
  const missingRequiredWorkstationSelection = usesWorkstationFlow && !selectedSizeRow;
  const baseModeChosen = Boolean(selectedVariantRow) || pricingModes.usePriceMatrix;
  const missingRequiredModularSelection = usesModularPricing && (selectedModularItems.length > 0 ? Boolean(modularCompositionIssue) : !baseModeChosen);
  const variantModelTargets = nativeBaseModelTargets({ mainGroupId: selectedVariantGroup?.id, mainRowId: selectedVariantRow?.id, systemGroupId: nativeSystem.selected?.group.id, systemRowId: nativeSystem.selected?.row.id });
  const missingRequiredSystemSelection = usesVariantPricing && nativeSystem.requiresSystem && (!nativeSystem.selected || !selectedVariantRow);
  const selectedMainAccessoryTargets = resolveMainAccessoryTargets({
    workstation: usesWorkstationFlow && selectedWorkstationGroup?.id && selectedSizeRow?.id ? [{ kind: "workstation" as const, group_id: selectedWorkstationGroup.id, row_id: selectedSizeRow.id }] : [],
    usesModularPricing: modularInUse,
    modular: selectedModularItems.map((item) => ({ kind: "modular" as const, group_id: item.groupId, row_id: item.id })),
    baseModel: usesVariantPricing ? variantModelTargets : [],
    priceMatrix: usesCategoryPricing && selectedCategoryGroup?.id && selectedCategoryRow?.id ? [{ kind: "price_matrix" as const, group_id: selectedCategoryGroup.id, row_id: selectedCategoryRow.id }] : [],
  });
  const linkedParentRow: LinkedParentRow = selectedVariantRow
    ? { groupId: selectedVariantGroup?.id ?? null, rowId: selectedVariantRow.id ?? null, name: pricingDisplayName(selectedVariantRow) || selectedVariantRow.variant_name || null }
    : selectedCategoryRow
      ? { groupId: selectedCategoryGroup?.id ?? null, rowId: selectedCategoryRow.id ?? null, name: pricingDisplayName(selectedCategoryRow) || selectedCategoryRow.variant_name || null }
      : usesWorkstationFlow && selectedSizeRow ? { groupId: selectedWorkstationGroup?.id ?? null, rowId: selectedSizeRow.id ?? null, name: selectedSizeRow.label ?? null } : null;
  return {
    notes, allAccessoryGroups, usesWorkstationFlow, usesVariantPricing, usesModularPricing, usesCategoryPricing, nativeSystem,
    selectedVariantRow, selectedVariantGroup, selectedWorkstationVariantRow, selectedCategoryRow, selectedFabricCategory, selectedMatrixColumn,
    selectedModularItems, modularInUse, modularCompositionIssue, hasUnavailableSelectedPrice, selectedSizeRow, missingRequiredWorkstationSelection,
    missingRequiredModularSelection, missingRequiredSystemSelection, selectedMainAccessoryTargets, linkedParentRow,
  };
}

type Derived = ReturnType<typeof deriveSelection>;

/** The accessory rules as the selector evaluates them for the current quantities (structural supports add targets). */
function evaluateRules(derived: Derived, quantities: Record<string, number>, overrides: RequiredComponentOverrides, systemQuantity: number) {
  const groups = derived.allAccessoryGroups;
  const selectedStructuralSupportTargets = groups.flatMap((group) => group.items
    .filter((item) => item.role === "structural_support" && Number(quantities[item.id ?? ""]) > 0)
    .flatMap((item) => item.id ? [{ kind: "option_item" as const, group_id: group.id, row_id: item.id }] : []));
  const targets: AccessoryApplicabilityTarget[] = [...derived.selectedMainAccessoryTargets, ...selectedStructuralSupportTargets];
  const targetQuantities: Record<string, number> = Object.fromEntries([
    ...derived.selectedModularItems.map((item) => [accessoryApplicabilityTargetKey({ kind: "modular" as const, group_id: item.groupId, row_id: item.id }), item.qty]),
    ...selectedStructuralSupportTargets.map((target) => [accessoryApplicabilityTargetKey(target), quantities[target.row_id] ?? 1]),
    ...(derived.nativeSystem.selected ? [[accessoryApplicabilityTargetKey({ kind: "base_model" as const, group_id: derived.nativeSystem.selected.group.id, row_id: String(derived.nativeSystem.selected.row.id) }), systemQuantity]] : []),
  ]);
  const result = evaluateAccessoryRules({
    groups,
    baseModelGroupId: derived.usesVariantPricing ? derived.selectedVariantGroup?.id : null,
    baseModelRowId: derived.usesVariantPricing ? derived.selectedVariantRow?.id : null,
    targets,
    targetQuantities,
    quantities,
    overrides,
  });
  // Groups shown by the accessory fields (AccessoryConfigurationFields); other conditional groups only follow structural supports.
  const fieldGroupIds = new Set(result.configuration.groups.filter((evaluation) => groups.some((group) => group.id === evaluation.groupId && Boolean(group.conditional_configuration)
    && (result.ordinaryOptionGroupIds.has(group.id) || !group.conditional_configuration?.applicability.some((rule) => rule.target?.kind === "option_item")))).map((evaluation) => evaluation.groupId));
  return { ...result, targets, fieldGroupIds, structuralTargets: selectedStructuralSupportTargets };
}

type Rules = ReturnType<typeof evaluateRules>;

function sectionOf(group: Group, evaluation: AccessoryGroupEvaluation | undefined, rules: Rules): Section | null {
  if (!group.conditional_configuration) return "Accessories / Optional Items";
  if (!evaluation || !rules.fieldGroupIds.has(group.id)) return null;
  const role = rules.ordinaryOptionGroupIds.has(group.id) && evaluation.role === "companion" && !evaluation.required ? "accessory" : evaluation.role;
  return role === "companion" ? "Required Components" : role === "conditional_option" ? "Conditional Options" : "Optional Items";
}

/** The one required companion of a group that the screen shows checked by itself (AccessoryConfigurationFields' requiredItemId). */
function requiredItemIdOf(evaluation: AccessoryGroupEvaluation, group: Group) {
  const items = group.items.filter((item) => evaluation.allowedItemIds.includes(item.id ?? ""));
  return evaluation.role === "companion" && evaluation.required && items.length === 1 && evaluation.requiredQuantity !== null ? items[0]?.id ?? "" : "";
}

export function simulateConfiguration(input: SimulationInput) {
  const { template } = input;
  const derived = deriveSelection(template, input.selection);
  const groups = derived.allAccessoryGroups;
  const systemQuantity = normalizeSystemQuantity(input.selection.system_quantity);
  let quantities: Record<string, number> = {};
  let fills: SuggestedQuantityFills = {};
  let overrides: RequiredComponentOverrides = {};
  let rules = evaluateRules(derived, quantities, overrides, systemQuantity);
  // What the screen does after each render: untouched suggested quantities follow the model...
  const settle = () => {
    for (let pass = 0; pass < 3; pass += 1) {
      rules = evaluateRules(derived, quantities, overrides, systemQuantity);
      const refreshed = refreshSuggestedQuantities(quantities, fills, accessorySuggestedQuantities(rules.configuration.groups));
      // ...and a locked quantity stays on its calculated number (LockedQuantityRefresh).
      const locked = followLockedQuantities(rules.configuration.groups, refreshed.quantities);
      if (!refreshed.changed && !locked) return;
      quantities = locked ?? refreshed.quantities;
      fills = refreshed.fills;
    }
  };
  // The selector's onQuantityChange for the accessory fields.
  const change = (groupItemIds: string[], itemId: string, quantity: number, replaceGroup: boolean, fromSuggestion: boolean) => {
    fills = nextSuggestedQuantityFills(fills, groupItemIds, itemId, quantity, replaceGroup, fromSuggestion);
    if (!replaceGroup && requiredCompanionItems(rules.configuration.groups).some((entry) => entry.itemId === itemId)) {
      overrides = withRequiredOverride(overrides, itemId, quantity, rules.ordinaryOptionDependentItemIds.has(itemId) ? rules.optionItemRequiredTrigger : rules.requiredComponentTrigger);
      return;
    }
    const next = { ...quantities };
    if (replaceGroup) groupItemIds.forEach((id) => { delete next[id]; });
    if (itemId) { if (quantity > 0) next[itemId] = quantity; else delete next[itemId]; }
    quantities = next;
  };
  // The selector's updateStructuralSupportQuantity (variant compatibility clearing is not simulated).
  const changeStructural = (itemId: string, quantity: number) => {
    const next = { ...quantities };
    if (quantity > 0) next[itemId] = quantity; else delete next[itemId];
    const targets = groups.flatMap((group) => group.items.filter((item) => item.role === "structural_support" && Number(next[item.id ?? ""]) > 0).flatMap((item) => item.id ? [{ kind: "option_item" as const, group_id: group.id, row_id: item.id }] : []));
    const companionGroupIds = new Set(groups.filter((group) => group.conditional_configuration?.applicability.some((rule) => rule.target?.kind === "option_item")).map((group) => group.id));
    groups.filter((group) => companionGroupIds.has(group.id)).flatMap((group) => group.items).forEach((item) => { if (item.id) delete next[item.id]; });
    const evaluation = evaluateProductAccessorySelection({ accessoryGroups: groups, selectedModelTargets: [...derived.selectedMainAccessoryTargets, ...targets], selectedQuantities: next });
    evaluation.groups.filter((group) => companionGroupIds.has(group.groupId) && group.visible && group.required && group.fixedQuantity !== null).forEach((group) => {
      const requiredId = group.allowedItemIds.length === 1 ? group.allowedItemIds[0] : null;
      if (requiredId) next[requiredId] = group.fixedQuantity!;
    });
    quantities = next;
  };

  settle();
  const tickResults = (input.ticks ?? []).map((tick, index) => {
    const checked = tick.checked !== false;
    const group = groups.find((candidate) => candidate.items.some((item) => item.id === tick.item_id));
    const item = group?.items.find((candidate) => candidate.id === tick.item_id);
    const base = { step: index + 1, item_id: tick.item_id, item: item?.item_name ?? null, group: group?.group_name ?? null };
    if (!group || !item) return { ...base, result: "not_found" as const, note: "No active accessory item with this id." };
    const groupItemIds = group.items.map((entry) => entry.id ?? "").filter(Boolean);
    let note: string | null = null;
    let tickInfo: AccessoryTick | null = null;
    if (item.role === "structural_support") {
      changeStructural(tick.item_id, checked ? Math.max(1, quantities[tick.item_id] || 1) : 0);
      settle();
      if (checked && tick.quantity !== undefined) { changeStructural(tick.item_id, Math.max(1, Math.trunc(tick.quantity))); settle(); }
    } else if (!group.conditional_configuration) {
      const current = quantities[tick.item_id] ?? 0;
      quantities = { ...quantities, [tick.item_id]: checked ? Math.max(1, current || 1) : 0 };
      settle();
      if (checked && tick.quantity !== undefined) { quantities = { ...quantities, [tick.item_id]: Math.max(1, Math.trunc(tick.quantity) || 1) }; settle(); }
    } else {
      const evaluation = rules.configuration.groups.find((entry) => entry.groupId === group.id);
      if (!evaluation || !rules.fieldGroupIds.has(group.id) || !evaluation.visible || !evaluation.allowedItemIds.includes(tick.item_id)) {
        return { ...base, result: "not_shown" as const, note: evaluation?.visible ? "This item is not offered for the selected rows." : "This group is not shown for the selected rows." };
      }
      if (evaluation.maxSelections === 1) {
        tickInfo = accessoryExactlyOnePick(evaluation, checked ? tick.item_id : "");
        change(groupItemIds, checked ? tick.item_id : "", tickInfo.quantity, tickInfo.replaceGroup, tickInfo.fromSuggestion);
        settle();
        if (checked && tick.quantity !== undefined) {
          const after = rules.configuration.groups.find((entry) => entry.groupId === group.id)!;
          if (accessoryExactlyOneQuantityEditable(after, tick.item_id)) { change(groupItemIds, tick.item_id, Math.max(1, Math.trunc(tick.quantity) || 1), false, false); settle(); }
          else note = "This Exactly One list has no quantity box for this item; the typed quantity was not used.";
        }
      } else {
        const isRequired = tick.item_id === requiredItemIdOf(evaluation, group);
        const current = isRequired ? evaluation.selectedQuantity : quantities[tick.item_id] ?? 0;
        tickInfo = accessoryCheckboxTick(evaluation, { itemId: tick.item_id, checked, isRequired, currentQuantity: current, ordinaryOptionGroupIds: rules.ordinaryOptionGroupIds });
        change(groupItemIds, tick.item_id, tickInfo.quantity, tickInfo.replaceGroup, tickInfo.fromSuggestion);
        settle();
        if (checked && tick.quantity !== undefined) {
          const after = rules.configuration.groups.find((entry) => entry.groupId === group.id)!;
          const shown = isRequired ? after.selectedQuantity : quantities[tick.item_id] ?? 0;
          if (accessoryQuantityEditable(after, isRequired, shown)) { change(groupItemIds, tick.item_id, Math.max(1, Math.trunc(tick.quantity) || 1), false, false); settle(); }
          else note = "The quantity box is locked; the typed quantity was not used.";
        }
      }
    }
    const view = itemView(group, item, rules, quantities);
    return { ...base, result: checked ? "ticked" as const : "unticked" as const, ...(tickInfo ? { filled_quantity: tickInfo.quantity } : {}), quantity: view.quantity, editable: view.editable, ...(note ? { note } : {}) };
  });

  const evaluation = rules.configuration;
  const groupViews = groups.flatMap((group): GroupView[] => {
    const groupEvaluation = evaluation.groups.find((entry) => entry.groupId === group.id);
    if (group.items.every((item) => item.role === "structural_support")) {
      return [{ group_id: group.id, name: group.group_name, section: "Structural Support" as Section, required: false, choose: "any", allowed_total: group.items.length, allowed: group.items.slice(0, MAX_ALLOWED_SHOWN).map((item) => ({ id: item.id ?? "", name: item.item_name ?? "", code: item.supplier_price_list_code ?? null })), selected: selectedOf(group, rules, quantities) } as GroupView];
    }
    const section = sectionOf(group, groupEvaluation, rules);
    if (!section) return [];
    if (groupEvaluation && !groupEvaluation.visible) return [];
    const plainItems = group.conditional_configuration ? group.items.filter((item) => groupEvaluation?.allowedItemIds.includes(item.id ?? "")) : group.items.filter((item) => item.role !== "structural_support" && item.role !== "companion");
    if (!plainItems.length) return [];
    return [{
      group_id: group.id,
      name: group.group_name,
      section,
      required: groupEvaluation?.required ?? group.group_is_required,
      choose: groupEvaluation?.maxSelections === 1 ? "exactly one" : "any",
      ...(groupEvaluation?.fixedQuantity !== null && groupEvaluation?.fixedQuantity !== undefined ? { fixed_quantity: groupEvaluation.fixedQuantity } : {}),
      ...(groupEvaluation && Object.keys(groupEvaluation.suggestedQuantities ?? {}).length ? { suggested_quantities: groupEvaluation.suggestedQuantities } : {}),
      allowed_total: plainItems.length,
      allowed: plainItems.slice(0, MAX_ALLOWED_SHOWN).map((item) => ({ id: item.id ?? "", name: item.item_name ?? "", code: item.supplier_price_list_code ?? null })),
      selected: selectedOf(group, rules, quantities),
      ...(groupEvaluation?.validationMessage ? { message: groupEvaluation.validationCode && groupEvaluation.maxSelections === 1 && groupEvaluation.required ? `Select one ${group.group_name}.` : groupEvaluation.validationMessage } : {}),
    }];
  });
  const tickedIds = new Set((input.ticks ?? []).filter((tick) => tick.checked !== false).map((tick) => tick.item_id));
  const autoAdded = groups.flatMap((group) => group.items.flatMap((item) => {
    const qty = evaluation.activeQuantities[item.id ?? ""] ?? 0;
    return qty > 0 && !tickedIds.has(item.id ?? "") ? [{ item_id: item.id, item: item.item_name, code: item.supplier_price_list_code ?? null, group: group.group_name, quantity: qty }] : [];
  }));

  // Linked products, exactly as the selector feeds them to the price core (no stored quantity = the link's default qty).
  const linkedChoices = new Map((input.linked ?? []).map((choice) => [choice.link_id, choice]));
  const unknownLinks = [...linkedChoices.keys()].filter((id) => !(input.links ?? []).some((link) => link.id === id));
  const price = priceConfiguration({
    template,
    configuration: {
      selectedVariantRow: derived.selectedVariantRow, selectedCategoryRow: derived.selectedCategoryRow, selectedFabricCategory: derived.selectedFabricCategory,
      selectedWorkstationVariantRow: derived.selectedWorkstationVariantRow, selectedFabricCategoryLabel: derived.selectedMatrixColumn?.label,
      modularInUse: derived.modularInUse, modularItems: derived.selectedModularItems, accessoryConfiguration: evaluation, selectedAccessoryCategories: {},
      usesWorkstationFlow: derived.usesWorkstationFlow, system: { row: derived.nativeSystem.selected?.row, quantity: systemQuantity },
      workstation: derived.usesWorkstationFlow && derived.selectedSizeRow ? {
        accessoryQuantities: {}, additionalClusterQty: 0, configuredDimension: derived.selectedSizeRow.default_dimension ?? derived.selectedSizeRow.label ?? "",
        selectedLayoutType: derived.selectedSizeRow.layout_type === "Both" ? "Linear" : derived.selectedSizeRow.layout_type ?? "Linear", selectedSize: derived.selectedSizeRow,
      } : undefined,
      needs: {
        missingRequiredWorkstationSelection: derived.missingRequiredWorkstationSelection, missingRequiredSystemSelection: derived.missingRequiredSystemSelection,
        missingRequiredModularSelection: derived.missingRequiredModularSelection,
        missingRequiredAccessorySelection: !evaluation.valid || (evaluation.hasConditionalConfiguration && rules.targets.length === 0),
        hasUnavailableSelectedPrice: derived.hasUnavailableSelectedPrice,
      },
    },
    context: {
      accessoryGroups: groups, components: input.components ?? [], linkedMode: "legacy",
      linked: (input.links ?? []).map((link) => {
        const choice = linkedChoices.get(link.id);
        return {
          link, childTemplate: input.linkedTemplates?.get(link.linked_template_id), parentRow: derived.linkedParentRow,
          instances: [{
            instance: { id: `${link.id}-default`, label: "" },
            quantity: choice?.qty,
            accessoryQuantities: choice?.accessory_quantities,
            selection: { variantRowId: choice?.variant_row_id, categoryId: choice?.category_row_id, fabricCategory: choice?.price_column },
          }],
        };
      }),
    },
  });
  const linkedMissing = price.linked.flatMap((line) => line.qty > 0 ? line.missingRequiredAccessories.map((missing) => `${line.instance.label.trim() || line.link.label?.trim() || line.childTemplate.template_name}: ${missing.message}`) : []);
  const missingConditionalModelSelection = evaluation.hasConditionalConfiguration && rules.targets.length === 0;
  const blockedBy = [
    ...(derived.missingRequiredWorkstationSelection ? ["Select a workstation configuration."] : []),
    ...(derived.missingRequiredSystemSelection ? ["Select a System / Base and a model."] : []),
    ...(derived.missingRequiredModularSelection ? [derived.modularCompositionIssue ? `Modular rows: ${derived.modularCompositionIssue.message ?? "the combination is not valid."}` : "Select a modular item or a model."] : []),
    ...evaluation.blockingRequirements.map((issue) => `${groups.find((group) => group.id === issue.groupId)?.group_name ?? issue.groupId}: ${issue.message}`),
    ...(missingConditionalModelSelection ? ["Select a model or modular item to configure required components and options."] : []),
    ...linkedMissing,
    ...(derived.hasUnavailableSelectedPrice ? ["The selected category is unavailable for one or more selected rows."] : []),
  ];
  // The top's cabinet width check: a warning for NOA users only, never in blocked_by (Add stays enabled).
  const widthChecks = evaluateWidthChecks({
    groups: groups.filter((group) => evaluation.groups.some((entry) => entry.groupId === group.id && entry.visible) || !group.conditional_configuration),
    targets: rules.targets,
    targetQuantities: Object.fromEntries(derived.selectedModularItems.map((item) => [accessoryApplicabilityTargetKey({ kind: "modular" as const, group_id: item.groupId, row_id: item.id }), item.qty])),
    activeQuantities: evaluation.activeQuantities,
    rowName: (rowId) => rowId === derived.selectedVariantRow?.id ? pricingDisplayName(derived.selectedVariantRow) || undefined : undefined,
  });
  const rowCurrency = normalizeCurrency(price.buckets.rowCurrency);
  const lines = [
    ...(price.lines.modularSummary.length ? price.lines.modularSummary.map((line) => ({ kind: "module", label: line.label, code: line.supplierCode, qty: line.qty, unit_price: line.unitPrice, total: line.total, currency: line.currency }))
      : [{ kind: "main", label: price.lines.mainItemLabel, code: derived.selectedVariantRow?.supplier_price_list_code ?? derived.selectedCategoryRow?.supplier_price_list_code ?? derived.selectedSizeRow?.supplier_price_list_code ?? null, qty: 1, unit_price: price.lines.mainItemUnitPrice, total: price.lines.mainItemUnitPrice, currency: price.lines.mainItemCurrency }]),
    ...(price.lines.additionalClusterLine ? [{ kind: "additional", label: price.lines.additionalClusterLine.label, code: null, qty: price.lines.additionalClusterLine.qty, unit_price: price.lines.additionalClusterLine.unitPrice, total: price.lines.additionalClusterLine.total, currency: price.lines.additionalClusterLine.currency }] : []),
    ...(price.lines.workstationOptionalLine ? [{ kind: "option", label: price.lines.workstationOptionalLine.label, code: price.lines.workstationOptionalLine.supplierCode, qty: 1, unit_price: price.lines.workstationOptionalLine.unitPrice, total: price.lines.workstationOptionalLine.total, currency: price.lines.workstationOptionalLine.currency }] : []),
    ...(derived.nativeSystem.selected ? [{ kind: "system", label: pricingDisplayName(derived.nativeSystem.selected.row) || "System / Base", code: derived.nativeSystem.selected.row.supplier_price_list_code ?? null, qty: price.systemQuantity, unit_price: round(numberValue(derived.nativeSystem.selected.row.price)), total: round(price.lines.systemContribution.amount), currency: normalizeCurrency(derived.nativeSystem.selected.row.currency ?? rowCurrency) }] : []),
    ...price.lines.pricingAccessorySummary.map((line) => ({ kind: line.required ? "required" : "accessory", label: line.label, code: line.supplierCode, qty: line.qty, unit_price: line.unitPrice, total: line.total, currency: line.currency })),
    ...price.lines.linkedProductSummary.map((line) => ({ kind: "linked", label: line.label, code: line.supplierCode, qty: line.qty, unit_price: line.unitPrice, total: line.total, currency: line.currency })),
    ...price.lines.linkedAccessorySummary.map((line) => ({ kind: "linked accessory", label: line.label, code: line.supplierCode, qty: line.qty, unit_price: line.unitPrice, total: line.total, currency: line.currency })),
  ];
  return {
    selection: {
      mode: derived.modularInUse ? "modular" : derived.usesWorkstationFlow ? "workstation" : derived.selectedVariantRow ? "base_model" : derived.selectedCategoryRow ? "price_matrix" : "none",
      price_column: derived.selectedFabricCategory || null,
      ...(derived.notes.length ? { notes: derived.notes } : {}),
    },
    ticks: tickResults,
    groups: groupViews,
    added_by_the_configurator: autoAdded,
    linked: price.linked.map((line) => ({
      link_id: line.link.id, label: line.link.label?.trim() || line.childTemplate.template_name, qty: line.qty,
      row: pricingDisplayName(line.childVariantRow) || (line.childCategoryRow ? `${pricingDisplayName(line.childCategoryRow)} / ${line.childCategory}` : null),
      ...(Object.keys(line.autoAccessoryQuantities).length ? { auto_accessories: line.autoAccessoryQuantities } : {}),
      ...(line.missingRequiredAccessories.length && line.qty > 0 ? { missing: line.missingRequiredAccessories.map((missing) => missing.message) } : {}),
    })),
    ...(unknownLinks.length ? { unknown_link_ids: unknownLinks } : {}),
    messages: blockedBy,
    ...(widthChecks.length ? { width_check: widthChecks.map((check) => ({ group_id: check.groupId, group: check.groupName, status: check.status, counter: check.counter, ...(check.warning ? { warning: check.warning } : {}) })) } : {}),
    ...(widthCheckWarnings(widthChecks).length ? { warnings: widthCheckWarnings(widthChecks) } : {}),
    add_to_local_workspace: { enabled: blockedBy.length === 0, ...(blockedBy.length ? { blocked_by: blockedBy } : {}) },
    price: {
      status: price.status,
      lines,
      totals: [...price.buckets.originalCurrencyTotals].map(([currency, amount]) => ({ currency, amount: round(amount) })),
    },
    accessory_quantities: evaluation.activeQuantities,
  };
}

function selectedOf(group: Group, rules: Rules, quantities: Record<string, number>) {
  return group.items.flatMap((item) => {
    const view = itemView(group, item, rules, quantities);
    return view.quantity > 0 ? [{ id: item.id ?? "", name: item.item_name ?? "", quantity: view.quantity, editable: view.editable }] : [];
  });
}

/** What one row of the screen shows: the quantity in its box and whether the box can be edited. */
function itemView(group: Group, item: Item, rules: Rules, quantities: Record<string, number>) {
  const id = item.id ?? "";
  const evaluation = rules.configuration.groups.find((entry) => entry.groupId === group.id);
  if (!group.conditional_configuration || item.role === "structural_support" || !evaluation) {
    const quantity = rules.configuration.activeQuantities[id] ?? quantities[id] ?? 0;
    return { quantity, editable: quantity > 0 };
  }
  if (evaluation.maxSelections === 1) {
    const quantity = evaluation.selectedItemIds.includes(id) ? quantities[id] ?? rules.configuration.activeQuantities[id] ?? 0 : 0;
    return { quantity, editable: accessoryExactlyOneQuantityEditable(evaluation, evaluation.selectedItemIds.includes(id) ? id : "") };
  }
  const isRequired = id === requiredItemIdOf(evaluation, group);
  const quantity = isRequired ? evaluation.selectedQuantity : evaluation.selectedItemIds.includes(id) ? quantities[id] ?? 0 : 0;
  return { quantity, editable: accessoryQuantityEditable(evaluation, isRequired, quantity) };
}
