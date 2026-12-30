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
export function accessoryLockedQuantity(evaluation: TickEvaluation, isRequired: boolean, ordinaryOptionGroupIds?: ReadonlySet<string>): number | null {
  if (isRequired) return null;
  return ordinaryOptionGroupIds?.has(evaluation.groupId) && evaluation.fixedQuantity !== null ? evaluation.fixedQuantity : null;
}

/** The quantity box of a ticked checkbox row is locked when the group has a fixed quantity. */
export function accessoryQuantityEditable(evaluation: TickEvaluation, isRequired: boolean, quantity: number): boolean {
  return quantity > 0 && (isRequired || evaluation.fixedQuantity === null);
}

/** A checkbox row ticked or unticked. `currentQuantity` is the item's quantity before the change. */
export function accessoryCheckboxTick(evaluation: TickEvaluation, input: { itemId: string; checked: boolean; isRequired: boolean; currentQuantity: number; ordinaryOptionGroupIds?: ReadonlySet<string> }): AccessoryTick {
  if (!input.checked) return { quantity: 0, fromSuggestion: false, replaceGroup: false };
  if (input.isRequired) return { quantity: evaluation.requiredQuantity ?? 1, fromSuggestion: false, replaceGroup: false };
  const locked = accessoryLockedQuantity(evaluation, false, input.ordinaryOptionGroupIds);
  const suggested = locked === null ? evaluation.suggestedQuantities?.[input.itemId] : undefined;
  return { quantity: locked ?? suggested ?? Math.max(1, input.currentQuantity || 1), fromSuggestion: suggested !== undefined, replaceGroup: false };
}

/** An Exactly One list: picking an item replaces the group's selection. */
export function accessoryExactlyOnePick(evaluation: TickEvaluation, itemId: string): AccessoryTick {
  if (!itemId) return { quantity: 0, fromSuggestion: false, replaceGroup: true };
  const suggested = evaluation.fixedQuantity === null ? evaluation.suggestedQuantities?.[itemId] : undefined;
  return { quantity: suggested ?? 1, fromSuggestion: suggested !== undefined, replaceGroup: true };
}

/** The Exactly One list shows its own quantity box only for a suggested (editable) quantity. */
export function accessoryExactlyOneQuantityEditable(evaluation: TickEvaluation, itemId: string): boolean {
  return Boolean(itemId) && evaluation.fixedQuantity === null && evaluation.suggestedQuantities?.[itemId] !== undefined;
}
