import { evaluateAccessoryConfigurationForModel, type AccessoryApplicabilityTarget } from "./accessory-conditional-configuration";
import { accessoryItemPrice, resolveAccessoryCategory } from "./accessory-rule-setup";
import { LEGACY_BASE_MODEL_GROUP_ID } from "./base-model-pricing-groups";
import { baseModelGroupRouteKey } from "./base-model-draft-groups";
import { mapDraftOptionGroupsToAccessories } from "./product-template-draft-accessory-adapter";
import type { ProductTemplateDraft } from "./product-template-draft";
import { draftForSmartSetupReviewApply, type SmartSetupReviewRoutingPlan } from "./smart-product-review-routing";

/**
 * "Try a configuration" for Smart Setup, before anything is saved: pick a model row (and its price column)
 * and see which accessory groups the reviewed rules make required or optional for it, with a total.
 * Rules are evaluated with evaluateAccessoryConfigurationForModel, the same evaluator the quotation builder
 * uses, on the accessory groups Apply would save. Prices come from the draft; nothing is converted.
 */
export type PreviewColumn = { id: string; label: string };
export type PreviewModel = { key: string; label: string; groupName: string; target: AccessoryApplicabilityTarget; columns: PreviewColumn[]; prices: Record<string, number | null>; currency: string | null };
export type PreviewItem = { id: string; label: string; unitPrice: number; currency: string | null; categoryLabel: string | null };
export type PreviewGroup = { groupId: string; groupName: string; required: boolean; fixedQuantity: number | null; exactlyOne: boolean; items: PreviewItem[]; selected: Array<{ item: PreviewItem; quantity: number }> };
export type ConfigurationPreview = {
  model: PreviewModel; column: PreviewColumn | null; modelPrice: number | null;
  required: PreviewGroup[]; optional: PreviewGroup[];
  total: number; currency: string | null; otherCurrencyLines: number; problems: string[];
};

const label = (row: { displayName?: string | null; label?: string | null; id: string }) => row.displayName || row.label || row.id;

/** Rows that can be picked in the preview: Base / Model and Category / Matrix rows, as they are routed now. */
export function smartSetupPreviewModels(draft: ProductTemplateDraft, plan: SmartSetupReviewRoutingPlan): PreviewModel[] {
  const destinationOf = (key: string) => plan.routes.find((route) => route.key === key)?.destination;
  const models: PreviewModel[] = [];
  draft.pricing.priceMatrices.forEach((matrix) => {
    const destination = destinationOf(`matrix:${matrix.id}`);
    if (destination !== "category_matrix" && destination !== "base_model") return;
    const kind = destination === "category_matrix" ? "price_matrix" as const : "base_model" as const;
    matrix.rows.forEach((row) => models.push({ key: `${kind}:${matrix.id}:${row.id}`, label: label(row), groupName: matrix.label ?? matrix.id, target: { kind, group_id: matrix.id, row_id: row.id }, columns: matrix.columns.map((column) => ({ id: column.id, label: column.label ?? column.id })), prices: row.prices, currency: row.currency ?? null }));
  });
  draft.pricing.baseModelRows.forEach((row) => {
    const groupId = row.groupId ?? LEGACY_BASE_MODEL_GROUP_ID;
    if (destinationOf(row.groupId ? baseModelGroupRouteKey(row.groupId) : "base_model:rows") !== "base_model") return;
    models.push({ key: `base_model:${groupId}:${row.id}`, label: label(row), groupName: row.groupLabel ?? "Base / Model", target: { kind: "base_model", group_id: groupId, row_id: row.id }, columns: [], prices: { price: row.price ?? null }, currency: row.currency ?? null });
  });
  return models;
}

/** picks: chosen item ids per accessory group id (required groups default to their first allowed item). */
export function smartSetupConfigurationPreview(draft: ProductTemplateDraft, plan: SmartSetupReviewRoutingPlan, choice: { modelKey: string; columnId?: string | null; picks?: Record<string, string[]> }): ConfigurationPreview | null {
  const model = smartSetupPreviewModels(draft, plan).find((item) => item.key === choice.modelKey);
  if (!model) return null;
  const column = model.columns.find((item) => item.id === choice.columnId) ?? model.columns[0] ?? null;
  const modelPrice = column ? model.prices[column.id] ?? null : model.prices.price ?? null;
  const problems: string[] = [];
  if (modelPrice === null) problems.push(`${model.label} has no price${column ? ` for ${column.label}` : ""}.`);

  const groups = mapDraftOptionGroupsToAccessories(draftForSmartSetupReviewApply(draft, plan), plan).groups;
  const mainCategory = column ? { id: column.id, label: column.label } : undefined;
  const itemOf = (group: (typeof groups)[number], id: string): PreviewItem | null => {
    const raw = group.items.find((item) => item.id === id);
    if (!raw) return null;
    const categoryId = resolveAccessoryCategory(group, raw, undefined, mainCategory);
    const { selectedCategory, unitPrice } = accessoryItemPrice(group, raw, categoryId);
    return { id, label: raw.item_name ?? id, unitPrice, currency: raw.currency ?? null, categoryLabel: selectedCategory?.label ?? null };
  };

  const first = evaluateAccessoryConfigurationForModel({ accessoryGroups: groups, baseModelGroupId: null, baseModelRowId: null, selectedModelTarget: model.target });
  const quantities: Record<string, Record<string, number>> = {};
  const previewGroups: PreviewGroup[] = [];
  first.groups.forEach((evaluation) => {
    const group = groups.find((item) => item.id === evaluation.groupId);
    if (!group || !evaluation.visible) return;
    const items = evaluation.allowedItemIds.flatMap((id) => { const item = itemOf(group, id); return item ? [item] : []; });
    const exactlyOne = evaluation.maxSelections === 1;
    const picked = (choice.picks?.[group.id] ?? []).filter((id) => evaluation.allowedItemIds.includes(id));
    const chosen = picked.length ? (exactlyOne ? picked.slice(0, 1) : picked) : evaluation.required && items[0] ? [items[0].id] : [];
    // A ticked optional item starts at its suggested quantity, as in the quotation builder.
    const quantityOf = (id: string) => evaluation.fixedQuantity ?? evaluation.suggestedQuantities?.[id] ?? 1;
    quantities[group.id] = Object.fromEntries(chosen.map((id) => [id, quantityOf(id)]));
    previewGroups.push({ groupId: group.id, groupName: group.group_name, required: evaluation.required, fixedQuantity: evaluation.fixedQuantity, exactlyOne, items, selected: chosen.flatMap((id) => { const item = items.find((entry) => entry.id === id); return item ? [{ item, quantity: quantityOf(id) }] : []; }) });
  });
  // Second pass with the selections, for the builder's own messages (missing required choice, fixed quantity ...).
  evaluateAccessoryConfigurationForModel({ accessoryGroups: groups, baseModelGroupId: null, baseModelRowId: null, selectedModelTarget: model.target, selectedQuantitiesByGroupId: quantities })
    .blockingRequirements.forEach((issue) => problems.push(`${groups.find((group) => group.id === issue.groupId)?.group_name ?? issue.groupId}: ${issue.message}`));

  const currency = model.currency;
  let total = modelPrice ?? 0;
  let otherCurrencyLines = 0;
  previewGroups.forEach((group) => group.selected.forEach(({ item, quantity }) => {
    if (currency && item.currency && item.currency !== currency) { otherCurrencyLines += 1; return; }
    total += item.unitPrice * quantity;
  }));
  return { model, column, modelPrice, required: previewGroups.filter((group) => group.required), optional: previewGroups.filter((group) => !group.required), total, currency, otherCurrencyLines, problems };
}
