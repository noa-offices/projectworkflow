import type { AccessoryGroupEvaluation } from "./accessory-conditional-configuration";

/**
 * What the Product Library configurator does when an accessory item is ticked (or picked in an Exactly One list):
 * the quantity it fills in and whether the quantity box can be edited. Shared by the configurator
 * (AccessoryConfigurationFields) and the connector's simulate_configuration, so both behave the same.
 * Pure.
 */
type TickEvaluation = Pick<AccessoryGroupEvaluation, "groupId" | "fixedQuantity" | "suggestedQuantities" | "requiredQuantity" | "maxSelections" | "selectedItemIds">;

export type AccessoryTick = {
  /** Quantity the tick fills in (0 = untick). */
  quantity: number;
  /** The quantity came from the rule's suggested quantity (it then follows a model change while untouched). */
  fromSuggestion: boolean;
  /** Other items of the group are cleared first. */
  replaceGroup: boolean;
};

/** The group's locked quantity for an item ticked by the user (not the auto-selected required companion). */
export function accessoryLockedQuantity(evaluation: TickEvaluation, isRequired: boolean): number | null {
  if (isRequired) return null;
  // A fixed quantity (scaled per selected row or not) is the only valid quantity and its box is locked, so the
  // tick fills it in for every group. Before, only groups that follow an option item got it; the others got 1.
  return evaluation.fixedQuantity;
}

/** The quantity box of a ticked checkbox row is locked when the group has a fixed quantity. */
export function accessoryQuantityEditable(evaluation: TickEvaluation, isRequired: boolean, quantity: number): boolean {
  return quantity > 0 && (isRequired || evaluation.fixedQuantity === null);
}

/** A checkbox row ticked or unticked. `currentQuantity` is the item's quantity before the change. */
export function accessoryCheckboxTick(evaluation: TickEvaluation, input: { itemId: string; checked: boolean; isRequired: boolean; currentQuantity: number; ordinaryOptionGroupIds?: ReadonlySet<string> }): AccessoryTick {
  if (!input.checked) return { quantity: 0, fromSuggestion: false, replaceGroup: false };
  if (input.isRequired) return { quantity: evaluation.requiredQuantity ?? 1, fromSuggestion: false, replaceGroup: false };
  const locked = accessoryLockedQuantity(evaluation, false);
  const suggested = locked === null ? evaluation.suggestedQuantities?.[input.itemId] : undefined;
  // With a locked total only one item of the group can carry it, so a second ticked item takes the place of the first.
  const replaceGroup = locked !== null && evaluation.selectedItemIds.some((id) => id !== input.itemId);
  return { quantity: locked ?? suggested ?? Math.max(1, input.currentQuantity || 1), fromSuggestion: suggested !== undefined, replaceGroup };
}

/** An Exactly One list: picking an item replaces the group's selection. */
export function accessoryExactlyOnePick(evaluation: TickEvaluation, itemId: string): AccessoryTick {
  if (!itemId) return { quantity: 0, fromSuggestion: false, replaceGroup: true };
  const suggested = evaluation.fixedQuantity === null ? evaluation.suggestedQuantities?.[itemId] : undefined;
  return { quantity: evaluation.fixedQuantity ?? suggested ?? 1, fromSuggestion: suggested !== undefined, replaceGroup: true };
}

/** The Exactly One list shows its own quantity box only for a suggested (editable) quantity. */
export function accessoryExactlyOneQuantityEditable(evaluation: TickEvaluation, itemId: string): boolean {
  return Boolean(itemId) && evaluation.fixedQuantity === null && evaluation.suggestedQuantities?.[itemId] !== undefined;
}

type FollowEvaluation = Pick<AccessoryGroupEvaluation, "visible" | "role" | "required" | "fixedQuantity" | "selectedItemIds">;

/**
 * Keeps a locked quantity on its calculated number: when the selected rows change (for example a third locker),
 * the one ticked item of a group with a fixed quantity takes the new fixed quantity. Required companions are left
 * out (they follow their own required quantity and overrides). Returns null when nothing changes.
 */
export function followLockedQuantities(evaluations: readonly FollowEvaluation[], quantities: Readonly<Record<string, number>>): Record<string, number> | null {
  let next: Record<string, number> | null = null;
  for (const evaluation of evaluations) {
    if (!evaluation.visible || evaluation.fixedQuantity === null || (evaluation.role === "companion" && evaluation.required)) continue;
    if (evaluation.selectedItemIds.length !== 1) continue;
    const itemId = evaluation.selectedItemIds[0];
    if (Number(quantities[itemId] ?? 0) > 0 && quantities[itemId] !== evaluation.fixedQuantity) {
      next ??= { ...quantities };
      next[itemId] = evaluation.fixedQuantity;
    }
  }
  return next;
}
