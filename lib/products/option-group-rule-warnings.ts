type Rule = { target?: { kind?: string; group_id?: string; row_id?: string } | null; required?: boolean };
type Group = { id: string; label?: string | null; conditionalConfiguration?: { applicability?: readonly Rule[] | null } | null };

/**
 * Rule shapes the configurator does not handle (it fails quietly, no message on screen): warn on save, never block.
 * 1. One group with both item targets (option_item) and model targets: on a model match a ticked item stays at quantity 0.
 * 2. A group shown by an item of a group that is itself shown by an item (bar > lamp > support): its required items are never added.
 */
export function optionGroupRuleWarnings(groups: readonly Group[]): Array<{ groupId: string; message: string }> {
  const rules = (group: Group) => group.conditionalConfiguration?.applicability ?? [];
  const byItem = (group: Group) => rules(group).filter((rule) => rule.target?.kind === "option_item");
  const name = (group: Group) => `"${group.label ?? group.id}"`;
  const warnings: Array<{ groupId: string; message: string }> = [];
  for (const group of groups) {
    const items = byItem(group), models = rules(group).filter((rule) => rule.target?.kind && rule.target.kind !== "option_item");
    if (items.length && models.length) warnings.push({ groupId: group.id, message: `${name(group)} has rules on accessory items and on models in the same group. The configurator ignores the item rules when a model rule matches (a ticked item stays at quantity 0). Keep only model rules, or put the item rules in a group of their own.` });
    for (const rule of items) {
      const parent = groups.find((other) => other.id === rule.target?.group_id);
      if (parent && parent.id !== group.id && byItem(parent).length && rules(group).some((item) => item.required)) {
        warnings.push({ groupId: group.id, message: `${name(group)} is shown by an item of ${name(parent)}, which is itself shown by an item of another group. Required items two levels down are never added by the configurator. Use model rules instead.` });
        break;
      }
    }
  }
  return warnings;
}
