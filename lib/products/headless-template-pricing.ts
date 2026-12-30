import type { ProductTemplateDraft } from "./product-template-draft";
import type { SmartSetupReviewRoutingPlan } from "./smart-product-review-routing";
import { draftForSmartSetupReviewApply, smartReviewMatrixOverrides } from "./smart-product-review-routing";
import { mapSmartDraftForApplyChecked } from "./smart-setup-apply-preview";
import { smartSetupSectionActions, type SmartSetupApplySection } from "./smart-setup-section-apply";
import { mapDraftWorkstationPricing } from "./product-template-draft-workstation-adapter";
import { mapDraftBaseModelPricing } from "./product-template-draft-base-model-adapter";
import { mapDraftPriceMatricesToCategoryGroups } from "./product-template-draft-category-adapter";
import { mapDraftModularPricing } from "./product-template-draft-modular-adapter";
import { mapDraftOptionGroupsToAccessories } from "./product-template-draft-accessory-adapter";
import type { SmartAppliedPricingSubgroups } from "./smart-product-row-images";
import { baseModelPricingGroups, flattenBaseModelPricingRows, LEGACY_BASE_MODEL_GROUP_ID, serializeBaseModelPricingGroups, type BaseModelPricingGroup } from "./base-model-pricing-groups";
import { replaceWholeTemplateBaseModelPricing } from "./base-model-pricing-ui-state";
import { flattenWorkstationPricingRows, LEGACY_WORKSTATION_GROUP_ID, serializeWorkstationPricingGroups, workstationPricingGroups, type WorkstationPricingGroup } from "./workstation-pricing-groups";
import { replaceWholeTemplateWorkstationRows } from "./workstation-pricing-ui-state";
import { countStandardCategoryPricingRows, groupedStandardCategoryPricingRows } from "./category-pricing-groups";
import { MODULAR_GROUP_PRICING_TYPE, MODULAR_ITEM_PRICING_TYPE, isDirectModularPricingGroup, modularItemPricingRows, modularPricingDefaultsFromRows } from "./modular-pricing";
import { pricingColumns } from "./pricing-category-columns";
import { parseAccessoryConfigurationGroups, serializeAccessoryConfigurationGroups, type AccessoryConfigurationGroup } from "./accessory-conditional-configuration";
import {
  categoryPricingRowWithColumns,
  modularPriceCategories,
  normalizeAccessoryGroup,
  normalizeAccessoryGroups,
  normalizeCategory,
  normalizeCategoryGroup,
  normalizeDirectModularRow,
  normalizeModularGroups,
  normalizeVariant,
  type AccessoryPricingRow,
  type CategoryPricingRow,
  type VariantPricingRow,
} from "./pricing-editor-normalize";
import { normalizedRow, type DeskingSizePricingRow } from "./workstation-editor-normalize";
import { productTemplateFormSmartWorkspace } from "./product-template-form-smart-workspace";
import { parseWorkstationPricingJson } from "./workstation-pricing-parser";
import { parseBaseModelPricingJson } from "./base-model-pricing-parser";
import { categoryPricingValue } from "./category-pricing-value";
import { parseAccessoryPricingJson } from "./accessory-pricing-parser";
import { assertProductPricingCurrencies } from "./pricing-write-version";

/**
 * The Product Template form's pricing save, without a browser. Smart Setup Apply / Save Changes hands its
 * mapped sections to the five pricing editors (components/products/variant-pricing-tables.tsx and
 * desking-size-pricing-table.tsx); each editor starts from the saved JSON, takes the replacement, and writes
 * its hidden form field; the server action parses those fields. This file runs the same steps with the
 * same helpers, so the connector saves exactly what Save in the app would save.
 */

export type SavedTemplatePricingColumns = {
  desking_size_pricing: unknown;
  variant_pricing: unknown;
  category_pricing: unknown;
  accessory_pricing: unknown;
};

export type PricingEditorState = {
  workstation: WorkstationPricingGroup<DeskingSizePricingRow>[] | null;
  baseModel: BaseModelPricingGroup<VariantPricingRow>[] | null;
  category: CategoryPricingRow[] | null;
  modular: { groups: CategoryPricingRow[]; priceCategories: string[]; defaultSpecification: string; defaultDimension: string } | null;
  accessory: AccessoryPricingRow[] | null;
};

/** The hidden pricing fields the form submits. A section the form does not show is absent (""), as in the browser. */
export type PricingFormFields = {
  desking_size_pricing: string;
  variant_pricing: string;
  category_pricing: string;
  modular_item_pricing: string;
  modular_item_pricing_defaults: string;
  accessory_pricing: string;
};

const asArray = (value: unknown) => (Array.isArray(value) ? value : []);

function workstationEditorGroups(rows: unknown) {
  return workstationPricingGroups<DeskingSizePricingRow>(asArray(rows)).map((group) => ({
    id: group.id,
    pricing_type: group.pricing_type,
    group_name: group.group_name,
    is_active: group.is_active,
    sort_order: group.sort_order,
    items: group.items.map((row, index) => normalizedRow({ ...row, id: row.id || `${group.id}-size-${index}` }, index)),
    ...(group.subgroups ? { subgroups: group.subgroups.map((subgroup) => ({ ...subgroup, row_ids: [...subgroup.row_ids] })) } : {}),
  })) as WorkstationPricingGroup<DeskingSizePricingRow>[];
}

/** What each editor holds right after the form opens a saved template (or a new one: all empty). */
export function initialPricingEditorState(saved: SavedTemplatePricingColumns | null): PricingEditorState {
  const category = asArray(saved?.category_pricing) as CategoryPricingRow[];
  const modularGroups = normalizeModularGroups(category, false);
  const defaults = modularPricingDefaultsFromRows(category);
  return {
    workstation: workstationEditorGroups(saved?.desking_size_pricing),
    baseModel: baseModelPricingGroups<VariantPricingRow>(asArray(saved?.variant_pricing)).map((group) => ({
      id: group.id,
      pricing_type: group.pricing_type,
      group_name: group.group_name,
      is_active: group.is_active,
      sort_order: group.sort_order,
      items: group.items.map(normalizeVariant),
      ...(group.subgroups?.length ? { subgroups: group.subgroups } : {}),
    })) as BaseModelPricingGroup<VariantPricingRow>[],
    category: groupedStandardCategoryPricingRows(category).map((group, index) => normalizeCategoryGroup(group as CategoryPricingRow, index, false)),
    modular: { groups: modularGroups, priceCategories: modularPriceCategories(modularGroups, false), defaultSpecification: defaults.defaultSpecification ?? "", defaultDimension: defaults.defaultDimension ?? "" },
    accessory: normalizeAccessoryGroups(asArray(saved?.accessory_pricing) as AccessoryPricingRow[]),
  };
}

/** Which editors the form renders (TemplatePricingSections): a hidden one submits no field. */
export type PricingSectionsShown = Record<SmartSetupApplySection, boolean>;

export function sectionsShownForSaved(saved: SavedTemplatePricingColumns | null, replaced: Partial<Record<SmartSetupApplySection, boolean>>): PricingSectionsShown {
  return {
    workstation: flattenWorkstationPricingRows(saved?.desking_size_pricing ?? []).length > 0 || Boolean(replaced.workstation),
    baseModel: flattenBaseModelPricingRows(saved?.variant_pricing ?? []).length > 0 || Boolean(replaced.baseModel),
    accessory: asArray(saved?.accessory_pricing).length > 0 || Boolean(replaced.accessory),
    category: countStandardCategoryPricingRows(asArray(saved?.category_pricing) as CategoryPricingRow[]) > 0 || Boolean(replaced.category),
    modular: modularItemPricingRows(asArray(saved?.category_pricing) as CategoryPricingRow[]).length > 0 || Boolean(replaced.modular),
  };
}

/** The editors' hidden fields, serialized exactly as each editor does. */
export function serializePricingEditorState(state: PricingEditorState, shown: PricingSectionsShown): PricingFormFields {
  const workstation = (state.workstation ?? []).map((group) => ({ ...group, items: group.items.map((row, index) => normalizedRow(row, index)) }));
  const baseModel = serializeBaseModelPricingGroups((state.baseModel ?? []).map((group) => ({ ...group, items: group.items.map(normalizeVariant) })));
  const category = (state.category ?? []).map((group, groupIndex) => {
    const normalizedGroup = normalizeCategoryGroup(group, groupIndex, false);
    return {
      ...normalizedGroup,
      items: (normalizedGroup.items ?? []).map((item, itemIndex) => normalizeCategory(categoryPricingRowWithColumns(item, normalizedGroup.price_categories ?? []), itemIndex, normalizedGroup.price_categories ?? [])),
    };
  });
  const modularState = state.modular ?? { groups: [], priceCategories: [], defaultSpecification: "", defaultDimension: "" };
  const priceCategories = modularState.priceCategories;
  const modular = modularState.groups.map((group, groupIndex) => ({
    id: group.id || `modular-group-${groupIndex}`,
    group_name: group.group_name?.trim() || "Modular Items",
    is_active: group.is_active !== false,
    pricing_type: MODULAR_GROUP_PRICING_TYPE,
    ...(isDirectModularPricingGroup(group) ? { modular_pricing_mode: "direct", price_categories: [] } : { price_categories: priceCategories, price_columns: pricingColumns({ ...group, price_categories: priceCategories }) }),
    ...(group.modular_composition ? { modular_composition: group.modular_composition } : {}),
    ...(group.modular_selection_family?.trim() ? { modular_selection_family: group.modular_selection_family.trim() } : {}),
    ...(group.modular_excludes_base_models === true ? { modular_excludes_base_models: true } : {}),
    sort_order: Number.isFinite(Number(group.sort_order)) ? Number(group.sort_order) : groupIndex,
    ...(group.subgroups ? { subgroups: group.subgroups.map((subgroup) => ({ ...subgroup, row_ids: [...subgroup.row_ids] })) } : {}),
    items: (group.items ?? []).map((row, index) => isDirectModularPricingGroup(group) ? normalizeDirectModularRow(row, index) : normalizeCategory({ ...categoryPricingRowWithColumns(row, priceCategories), pricing_type: MODULAR_ITEM_PRICING_TYPE }, index, priceCategories)),
  }));
  const normalizedAccessories = (state.accessory ?? []).map(normalizeAccessoryGroup);
  const parsedAccessories = parseAccessoryConfigurationGroups(normalizedAccessories);
  const accessory = parsedAccessories.valid ? serializeAccessoryConfigurationGroups(parsedAccessories.groups) : normalizedAccessories;
  return {
    desking_size_pricing: shown.workstation ? JSON.stringify(serializeWorkstationPricingGroups(workstation)) : "",
    variant_pricing: shown.baseModel ? JSON.stringify(baseModel) : "",
    category_pricing: shown.category ? JSON.stringify(category) : "",
    modular_item_pricing: shown.modular ? JSON.stringify(modular) : "",
    modular_item_pricing_defaults: shown.modular ? JSON.stringify({ modular_default_dimension: modularState.defaultDimension.trim() || null, modular_default_specification: modularState.defaultSpecification.trim() || null }) : "",
    accessory_pricing: shown.accessory ? JSON.stringify(accessory as AccessoryConfigurationGroup[]) : "",
  };
}

/** The server action's parsing of those fields (templatePayload): the JSON columns that are saved. May throw like the action. */
export function pricingColumnsFromFormFields(fields: PricingFormFields): SavedTemplatePricingColumns {
  for (const raw of [fields.variant_pricing, fields.category_pricing, fields.modular_item_pricing, fields.desking_size_pricing, fields.accessory_pricing]) {
    if (!raw) continue;
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { continue; }
    assertProductPricingCurrencies(parsed);
  }
  const variant = parseBaseModelPricingJson(fields.variant_pricing);
  const category = categoryPricingValue(fields.category_pricing, fields.modular_item_pricing, fields.modular_item_pricing_defaults);
  const workstation = parseWorkstationPricingJson(fields.desking_size_pricing);
  return {
    desking_size_pricing: workstation,
    variant_pricing: variant,
    category_pricing: category,
    accessory_pricing: parseAccessoryPricingJson(fields.accessory_pricing, variant, category, workstation),
  };
}

export type HeadlessApplyInput = {
  /** The reviewed draft as Smart Setup hands it over (reviewedProductTemplateDraftForApply). */
  draft: ProductTemplateDraft;
  plan: SmartSetupReviewRoutingPlan;
  subgroupAssignments: SmartAppliedPricingSubgroups[];
};

/** The form's requestSmartDraftApply, section part: which editors get replaced or cleared, and with what. */
export function applySmartDraftToEditors(state: PricingEditorState, input: HeadlessApplyInput & { incremental: boolean; changedSections?: SmartSetupApplySection[] }) {
  const { draft, plan, subgroupAssignments } = input;
  const { applyDraft, workstation, baseModel, categoryResult, modularResult, accessoryResult } = mapSmartDraftForApplyChecked(draft, plan, subgroupAssignments);
  const subgroupFor = (pricingType: string, groupId: string) => subgroupAssignments.find((entry) => entry.pricingType === pricingType && entry.groupId === groupId)?.subgroups;
  const flatSubgroups = subgroupAssignments.find((entry) => entry.sourceKey === "base_model:rows" && entry.pricingType === "base_model")?.subgroups;
  const baseModelGroups = baseModel.groups.map((group) => ({ ...group, subgroups: subgroupFor("base_model", group.id) }));
  const categoryGroups = categoryResult.groups.map((group) => ({ ...group, subgroups: subgroupFor("finish_category", group.id) }));
  const modularGroups = modularResult.groups.map((group) => ({ ...group, subgroups: subgroupFor("modular", group.id) }));
  const accessoryGroups = accessoryResult.groups.map((group) => ({ ...group, subgroups: subgroupFor("accessory", group.id) }));
  const actions = smartSetupSectionActions({
    incremental: input.incremental,
    changedSections: input.changedSections ?? [],
    hasContent: { workstation: workstation.rows.length > 0, baseModel: baseModel.rows.length > 0 || baseModel.groups.length > 0, category: categoryGroups.length > 0, modular: applyDraft.pricing.modularGroups.length > 0 && modularResult.compatible, accessory: accessoryGroups.length > 0 },
    blocked: { modular: applyDraft.pricing.modularGroups.length > 0 && !modularResult.compatible },
  });
  const next: PricingEditorState = { ...state };
  const replaced: Partial<Record<SmartSetupApplySection, boolean>> = {};

  // DeskingSizePricingTable replacement.
  const workstationReplacement = actions.workstation === "apply"
    ? { rows: workstation.rows as DeskingSizePricingRow[], pricing: workstation.pricing, subgroups: workstation.pricing ? undefined : subgroupAssignments.find((entry) => entry.pricingType === "workstation")?.subgroups }
    : actions.workstation === "clear" ? { rows: [] as DeskingSizePricingRow[], pricing: [] as unknown[], subgroups: undefined } : null;
  if (workstationReplacement) {
    replaced.workstation = true;
    const nextRows = workstationReplacement.rows.map(normalizedRow);
    next.workstation = Array.isArray(workstationReplacement.pricing)
      ? workstationEditorGroups(workstationReplacement.pricing)
      : replaceWholeTemplateWorkstationRows(state.workstation ?? [], nextRows, LEGACY_WORKSTATION_GROUP_ID).map((group) => ({ ...group, ...(workstationReplacement.subgroups ? { subgroups: workstationReplacement.subgroups } : {}) }));
  }

  // VariantPricingTable replacement.
  if (actions.baseModel !== "skip") {
    replaced.baseModel = true;
    const groups = actions.baseModel === "apply" ? baseModelGroups : [];
    const rawRows = actions.baseModel === "apply" ? baseModel.rows : [];
    const groupSubgroups = actions.baseModel === "apply" ? flatSubgroups : undefined;
    const convertedGroups = (groups as BaseModelPricingGroup<VariantPricingRow>[]).map((group) => ({ ...group, items: group.items.map(normalizeVariant) }));
    const rows = (rawRows as VariantPricingRow[]).map(normalizeVariant);
    const merged = replaceWholeTemplateBaseModelPricing(state.baseModel ?? [], rows, convertedGroups, LEGACY_BASE_MODEL_GROUP_ID);
    const flatRowIds = new Set(rows.flatMap((row) => row.id ? [row.id] : []));
    next.baseModel = merged.map((group) => groupSubgroups?.length && group.items.some((row) => row.id && flatRowIds.has(row.id)) ? { ...group, subgroups: groupSubgroups } : group);
  }

  // CategoryPricingTable replacement.
  if (actions.category !== "skip") {
    replaced.category = true;
    next.category = (actions.category === "apply" ? categoryGroups as CategoryPricingRow[] : []).map((group, index) => normalizeCategoryGroup(group, index, false));
  }

  // ModularItemPricingTable replacement (defaults stay as they were).
  if (actions.modular !== "skip") {
    replaced.modular = true;
    const groups = normalizeModularGroups(actions.modular === "apply" ? modularGroups as CategoryPricingRow[] : [], false);
    next.modular = { ...(state.modular ?? { defaultSpecification: "", defaultDimension: "" }), groups, priceCategories: modularPriceCategories(groups, false) };
  }

  // AccessoryPricingTable replacement.
  if (actions.accessory !== "skip") {
    replaced.accessory = true;
    next.accessory = normalizeAccessoryGroups(actions.accessory === "apply" ? accessoryGroups as AccessoryPricingRow[] : []);
  }

  const messages = [
    applyDraft.pricing.modularGroups.length && !modularResult.compatible ? `Modular Pricing was not applied because the detected modular groups use incompatible price-category columns. ${modularResult.errors.join(" ")}` : "",
    ...modularResult.warnings, ...accessoryResult.errors, ...accessoryResult.warnings, ...workstation.warnings, ...baseModel.warnings, ...categoryResult.warnings,
  ].filter(Boolean);
  return { state: next, replaced, actions, applyDraft, messages };
}

/** Edit in Smart Setup on a saved template: the workspace the form hands over (from its hidden fields, i.e. the editors' state). */
export function savedTemplateSmartWorkspace(saved: SavedTemplatePricingColumns, snapshotTexts: Record<string, string>) {
  const fields = serializePricingEditorState(initialPricingEditorState(saved), sectionsShownForSaved(saved, {}));
  return productTemplateFormSmartWorkspace({ ...snapshotTexts, ...fields }, saved);
}

/** The form's requestIncrementalSmartDraftApply: the sections an existing-template Save Changes really changed. */
export function changedSmartSetupSections(saved: SavedTemplatePricingColumns, snapshotTexts: Record<string, string>, draft: ProductTemplateDraft, plan: SmartSetupReviewRoutingPlan): SmartSetupApplySection[] {
  const current = savedTemplateSmartWorkspace(saved, snapshotTexts);
  const currentDraft = draftForSmartSetupReviewApply(current.draft, current.plan);
  const nextDraft = draftForSmartSetupReviewApply(draft, plan);
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  return [
    same(mapDraftWorkstationPricing(currentDraft), mapDraftWorkstationPricing(nextDraft)) ? null : "workstation",
    same(mapDraftBaseModelPricing(currentDraft, smartReviewMatrixOverrides(current.plan)), mapDraftBaseModelPricing(nextDraft, smartReviewMatrixOverrides(plan))) ? null : "baseModel",
    same(mapDraftPriceMatricesToCategoryGroups(currentDraft, smartReviewMatrixOverrides(current.plan)), mapDraftPriceMatricesToCategoryGroups(nextDraft, smartReviewMatrixOverrides(plan))) ? null : "category",
    same(mapDraftModularPricing(currentDraft), mapDraftModularPricing(nextDraft)) ? null : "modular",
    same(mapDraftOptionGroupsToAccessories(currentDraft, current.plan), mapDraftOptionGroupsToAccessories(nextDraft, plan)) ? null : "accessory",
  ].filter((section): section is SmartSetupApplySection => section !== null);
}

/** The saved pricing columns after Smart Setup Apply (new template) or Save Changes (saved template), as the app saves them. */
export function headlessSmartSetupSave(saved: SavedTemplatePricingColumns | null, input: HeadlessApplyInput & { snapshotTexts?: Record<string, string> }) {
  const initial = initialPricingEditorState(saved);
  const incremental = Boolean(saved);
  const changedSections = saved ? changedSmartSetupSections(saved, input.snapshotTexts ?? {}, input.draft, input.plan) : [];
  const applied = applySmartDraftToEditors(initial, { ...input, incremental, changedSections });
  const fields = serializePricingEditorState(applied.state, sectionsShownForSaved(saved, applied.replaced));
  return { columns: pricingColumnsFromFormFields(fields), fields, changedSections, replaced: applied.replaced, applyDraft: applied.applyDraft, messages: applied.messages };
}

/** Saving a saved template with nothing changed: what the form writes back (normalization only). */
export function headlessUnchangedSave(saved: SavedTemplatePricingColumns) {
  return pricingColumnsFromFormFields(serializePricingEditorState(initialPricingEditorState(saved), sectionsShownForSaved(saved, {})));
}
