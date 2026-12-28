import type { mapSmartDraftForApply } from "./smart-setup-apply-preview";

type Mapped = ReturnType<typeof mapSmartDraftForApply>;

/** How many main product groups (the things an accessory can be limited to) Apply would create. */
export function smartSetupMainGroupCount(mapped: Mapped): number {
  return mapped.categoryResult.groups.length + mapped.baseModel.groups.length + (mapped.baseModel.rows.length ? 1 : 0)
    + mapped.modularResult.groups.length + (mapped.workstation.rows.length ? 1 : 0);
}

/**
 * Accessory groups with no applicability show on every model. That is right for a one-family
 * product, but with several main groups (desks, cabinets, meeting tables) it is usually a mistake.
 */
export function accessoryGroupsWithoutApplicability(mapped: Mapped): Array<{ groupId: string; groupName: string; message: string }> {
  const mainGroups = smartSetupMainGroupCount(mapped);
  if (mainGroups < 2) return [];
  return mapped.accessoryResult.groups.flatMap((group) => {
    const rules = (group as { conditional_configuration?: { applicability?: unknown[] } }).conditional_configuration?.applicability ?? [];
    if (rules.length) return [];
    return [{ groupId: group.id, groupName: group.group_name, message: `"${group.group_name}" has no applicability, so it shows on every model of all ${mainGroups} main groups. If it only fits some models, add conditionalConfiguration.applicability rules for them.` }];
  });
}
