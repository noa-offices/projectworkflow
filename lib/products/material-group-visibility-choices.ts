// The variant groups (and rows) a linked material group can be limited to, read from a template's saved pricing.
// Same group/row ids the quotation builder and the add-to-quotation action use, so a saved target always meets the live choice.
import { baseModelPricingGroups } from "./base-model-pricing-groups";
import { groupedStandardCategoryPricingRows } from "./category-pricing-groups";
import { modularItemPricingGroups } from "./modular-pricing";
import { workstationPricingGroups } from "./workstation-pricing-groups";
import type { MaterialGroupVisibilityTargetKind } from "./material-group-visibility";

export type MaterialGroupVisibilityRowChoice = { id: string; name: string };
export type MaterialGroupVisibilityGroupChoice = {
  kind: MaterialGroupVisibilityTargetKind;
  groupId: string;
  groupName: string;
  /** Rows can be picked one by one only where their ids are stable (Base / Model, Price Matrix and accessory items). */
  rows: MaterialGroupVisibilityRowChoice[];
};

type LooseRow = { id?: unknown; display_name?: unknown; variant_name?: unknown; label?: unknown; default_dimension?: unknown; dimension?: unknown; is_active?: unknown };
type LooseGroup = { id?: unknown; group_name?: unknown; is_active?: unknown; items?: unknown };

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
type LooseRowWithItemName = LooseRow & { item_name?: unknown };
const rowName = (row: LooseRowWithItemName) =>
  text(row.variant_name) || text(row.display_name) || text(row.label) || text(row.item_name) || text(row.default_dimension) || text(row.dimension) || "Unnamed row";

function choicesOf(kind: MaterialGroupVisibilityTargetKind, groups: readonly LooseGroup[], withRows: boolean): MaterialGroupVisibilityGroupChoice[] {
  return groups.flatMap((group) => {
    const groupId = text(group.id);
    if (!groupId || group.is_active === false) return [];
    const rows = withRows && Array.isArray(group.items)
      ? (group.items as LooseRow[]).flatMap((row) => (text(row.id) && row.is_active !== false ? [{ id: text(row.id), name: rowName(row) }] : []))
      : [];
    return [{ kind, groupId, groupName: text(group.group_name) || "Unnamed group", rows }];
  });
}

export function materialGroupVisibilityChoices(template: { variant_pricing?: unknown; category_pricing?: unknown; desking_size_pricing?: unknown; accessory_pricing?: unknown }): MaterialGroupVisibilityGroupChoice[] {
  const categoryRows = Array.isArray(template.category_pricing) ? template.category_pricing : [];
  // Accessory groups saved with an id (Doors, Tops...): a link limited to them shows once one of their accessories is picked.
  const accessoryGroups = (Array.isArray(template.accessory_pricing) ? template.accessory_pricing : [])
    .filter((group): group is LooseGroup => Boolean(group) && typeof group === "object" && Array.isArray((group as LooseGroup).items));
  return [
    ...choicesOf("base_model", baseModelPricingGroups(template.variant_pricing ?? []) as unknown as LooseGroup[], true),
    ...choicesOf("price_matrix", groupedStandardCategoryPricingRows(categoryRows as never) as unknown as LooseGroup[], true),
    ...choicesOf("modular", modularItemPricingGroups(categoryRows as never) as unknown as LooseGroup[], false),
    ...choicesOf("workstation", workstationPricingGroups(template.desking_size_pricing ?? []) as unknown as LooseGroup[], false),
    ...choicesOf("accessory", accessoryGroups, true),
  ];
}

/** The same choices, as the label helper reads them. */
export function materialGroupVisibilityGroupsByKind(choices: readonly MaterialGroupVisibilityGroupChoice[]) {
  const byKind: Partial<Record<MaterialGroupVisibilityTargetKind, Array<{ id: string; group_name: string; items: Array<{ id: string; display_name: string }> }>>> = {};
  for (const choice of choices) {
    (byKind[choice.kind] ??= []).push({ id: choice.groupId, group_name: choice.groupName, items: choice.rows.map((row) => ({ id: row.id, display_name: row.name })) });
  }
  return byKind;
}
