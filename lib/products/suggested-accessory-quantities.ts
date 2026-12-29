import type { AccessoryGroupEvaluation } from "./accessory-conditional-configuration";

/**
 * Suggested quantities (an optional rule's suggested_quantity) only fill a quantity when the user
 * ticks an item. The quantity stays the user's: any value is valid. A quantity that was filled from
 * a suggestion and not changed since ("untouched") follows the suggestion when the model changes.
 */

/** Item id -> quantity filled from a suggestion and not changed by the user since. */
export type SuggestedQuantityFills = Record<string, number>;

/** Suggested quantity per item for the visible groups (largest wins when two groups name one item). */
export function accessorySuggestedQuantities(groups: ReadonlyArray<Pick<AccessoryGroupEvaluation, "visible" | "suggestedQuantities">>): Record<string, number> {
  const suggestions: Record<string, number> = {};
  groups.forEach((group) => {
    if (!group.visible) return;
    Object.entries(group.suggestedQuantities ?? {}).forEach(([itemId, quantity]) => {
      suggestions[itemId] = Math.max(suggestions[itemId] ?? 0, quantity);
    });
  });
  return suggestions;
}

/** The fills after one quantity change: a pick from a suggestion is recorded, any other change ends it. */
export function nextSuggestedQuantityFills(fills: SuggestedQuantityFills, groupItemIds: readonly string[], itemId: string, quantity: number, replaceGroup: boolean, fromSuggestion: boolean): SuggestedQuantityFills {
  const next = { ...fills };
  if (replaceGroup) groupItemIds.forEach((id) => { delete next[id]; });
  if (itemId) {
    if (fromSuggestion && quantity > 0) next[itemId] = quantity;
    else delete next[itemId];
  }
  return next;
}

/**
 * Brings untouched suggested quantities in line with the current suggestions (after a model change).
 * A fill whose item was removed or changed by the user is dropped. A ticked item with no suggestion
 * for the current model keeps its quantity.
 */
export function refreshSuggestedQuantities(quantities: Readonly<Record<string, number>>, fills: Readonly<SuggestedQuantityFills>, suggestions: Readonly<Record<string, number>>) {
  const nextQuantities = { ...quantities };
  const nextFills: SuggestedQuantityFills = {};
  let changed = false;
  Object.entries(fills).forEach(([itemId, filled]) => {
    const current = Number(quantities[itemId] ?? 0);
    if (!(current > 0) || current !== filled) { changed = true; return; }
    const suggested = suggestions[itemId];
    if (suggested !== undefined && suggested > 0 && suggested !== filled) {
      nextQuantities[itemId] = suggested;
      nextFills[itemId] = suggested;
      changed = true;
      return;
    }
    nextFills[itemId] = filled;
  });
  return { quantities: nextQuantities, fills: nextFills, changed };
}
