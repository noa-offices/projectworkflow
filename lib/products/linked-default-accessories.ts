import { evaluateLinkedAccessories, linkedAccessoryPopupBlockReason } from "./linked-accessory-rules";

/**
 * Default accessories of a linked product (for example the stirrup kit of a screen linked to a desk).
 *
 * The child template (a universal Screen) cannot know which kit fits: that depends on the parent desk. So the link
 * (parent template -> child template) carries an ordered list of rules. For each REQUIRED accessory group of the linked
 * product that has no pick yet, the first rule for that group whose parent conditions match and whose item the child's
 * own rules allow is picked. Optional groups are never filled. A pick the user made always wins.
 */
export type LinkedDefaultAccessoryRule = {
  /** The linked (child) product's accessory group id. */
  group_id: string;
  /** The item picked in that group. */
  item_id: string;
  /** Parent Base/Model or Price Matrix group ids. Empty or missing = any group. */
  parent_group_ids?: string[];
  /** Exact parent rows. Empty or missing = any row. */
  parent_row_ids?: string[];
  /** Text the parent row's name must contain (any case), for example "Bench". Empty or missing = any name. */
  parent_name_contains?: string;
};

/** The main (parent) product's chosen row, as the selector has it. */
export type LinkedParentRow = { groupId?: string | null; rowId?: string | null; name?: string | null } | null;

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const ids = (value: unknown) => Array.isArray(value) ? [...new Set(value.map(text).filter(Boolean))] : [];

/** Reads the stored jsonb leniently: anything that is not a usable rule is dropped. */
export function normalizeLinkedDefaultAccessories(value: unknown): LinkedDefaultAccessoryRule[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw): LinkedDefaultAccessoryRule[] => {
    if (!raw || typeof raw !== "object") return [];
    const record = raw as Record<string, unknown>;
    const group_id = text(record.group_id);
    const item_id = text(record.item_id);
    if (!group_id || !item_id) return [];
    const parent_group_ids = ids(record.parent_group_ids);
    const parent_row_ids = ids(record.parent_row_ids);
    const parent_name_contains = text(record.parent_name_contains);
    return [{
      group_id, item_id,
      ...(parent_group_ids.length ? { parent_group_ids } : {}),
      ...(parent_row_ids.length ? { parent_row_ids } : {}),
      ...(parent_name_contains ? { parent_name_contains } : {}),
    }];
  });
}

export function linkedDefaultRuleMatchesParent(rule: LinkedDefaultAccessoryRule, parent: LinkedParentRow): boolean {
  if (rule.parent_group_ids?.length && !(parent?.groupId && rule.parent_group_ids.includes(parent.groupId))) return false;
  if (rule.parent_row_ids?.length && !(parent?.rowId && rule.parent_row_ids.includes(parent.rowId))) return false;
  if (rule.parent_name_contains && !(parent?.name ?? "").toLowerCase().includes(rule.parent_name_contains.toLowerCase())) return false;
  return true;
}

type Groups = Parameters<typeof evaluateLinkedAccessories>[0]["groups"];

export type LinkedMissingRequiredGroup = { groupId: string; groupName: string; message: string };

/**
 * What the linked product gets without the user opening "Edit accessories", and what still blocks it.
 *  - autoQuantities: PER linked unit (one screen) quantities that are not in the stored picks: required single-item
 *    companions and link defaults. They scale with the linked quantity (3 screens = 3 kits).
 *  - missing: required groups with no pick after the defaults (the line can't be added while any is left).
 * Products whose accessories use the classic list (structural supports, items without id) are left exactly as before.
 */
export function linkedAutoAccessories({ groups, row, storedQuantities, rules, parentRow }: {
  groups: Groups;
  row: Parameters<typeof evaluateLinkedAccessories>[0]["row"];
  storedQuantities: Record<string, number>;
  rules?: readonly LinkedDefaultAccessoryRule[] | null;
  parentRow: LinkedParentRow;
}): { autoQuantities: Record<string, number>; missing: LinkedMissingRequiredGroup[] } {
  if (!groups.length || linkedAccessoryPopupBlockReason(groups)) return { autoQuantities: {}, missing: [] };
  const stored = Object.fromEntries(Object.entries(storedQuantities).filter(([, quantity]) => Number(quantity) > 0));
  const first = evaluateLinkedAccessories({ groups, row, quantities: stored });
  if (first.missingModel) return { autoQuantities: {}, missing: [] };
  const autoQuantities: Record<string, number> = {};
  // Required single-item companions: the rules already add them (the popup shows them locked).
  for (const [id, quantity] of Object.entries(first.savedQuantities)) {
    if (!(id in stored) && Number(quantity) > 0) autoQuantities[id] = Number(quantity);
  }
  for (const evaluation of first.configuration.groups) {
    if (!evaluation.visible || !evaluation.required || evaluation.selectedItemIds.length) continue;
    const rule = (rules ?? []).find((candidate) => candidate.group_id === evaluation.groupId
      && evaluation.allowedItemIds.includes(candidate.item_id)
      && linkedDefaultRuleMatchesParent(candidate, parentRow));
    if (rule) autoQuantities[rule.item_id] = evaluation.fixedQuantity ?? 1;
  }
  const final = evaluateLinkedAccessories({ groups, row, quantities: { ...stored, ...autoQuantities } });
  const missing = final.configuration.groups
    // A required group with nothing picked. (The evaluator lets a required companion be "overridden" to 0; a linked
    // product has no such override, so an empty required group is simply missing.)
    .filter((evaluation) => evaluation.visible && evaluation.required && evaluation.selectedItemIds.length === 0)
    .map((evaluation) => {
      const groupName = groups.find((group) => group.id === evaluation.groupId)?.group_name?.trim() || "a required accessory";
      return { groupId: evaluation.groupId, groupName, message: `Choose ${groupName}` };
    });
  return { autoQuantities, missing };
}

/**
 * What a linked selection keeps (saved setup, reconfigure): the user's picks plus the defaults, in the per-screen format,
 * so a restored line shows the same kits. An older line in the absolute format (no per-screen flag, with picks) keeps its
 * picks as they were; its defaults are worked out again when it is opened.
 */
export function linkedAccessoriesToKeep(stored: Record<string, number> | undefined, perScreenFixedQuantities: true | undefined, autoQuantities: Record<string, number>) {
  const picks = stored ?? {};
  const hasPicks = Object.values(picks).some((quantity) => Number(quantity) > 0);
  if (perScreenFixedQuantities !== true && hasPicks) return { accessoryQuantities: picks, perScreenFixedQuantities };
  if (!Object.keys(autoQuantities).length) return { accessoryQuantities: picks, perScreenFixedQuantities };
  return { accessoryQuantities: { ...picks, ...autoQuantities }, perScreenFixedQuantities: true as const };
}
