// "Show only for these variants" on a product's linked material group (product_template_material_groups.visible_for_targets).
// Pure helpers, shared by Product Setup, the quotation builder, the add-to-quotation server action and the Claude connector.
// An empty list means the group shows for every variant, so links saved before this setting behave exactly as before.

// "accessory" = an accessory group of the product (row = one accessory item): the link shows once one of those accessories is picked.
export const MATERIAL_GROUP_VISIBILITY_TARGET_KINDS = ["base_model", "price_matrix", "modular", "workstation", "accessory"] as const;
export type MaterialGroupVisibilityTargetKind = typeof MATERIAL_GROUP_VISIBILITY_TARGET_KINDS[number];

/** A pricing group (whole group when row_id is absent) or one row of it. */
export type MaterialGroupVisibilityTarget = { kind: MaterialGroupVisibilityTargetKind; group_id: string; row_id?: string };

/** What the person has chosen on the line: a pricing group, with its row once a row is picked. */
export type MaterialGroupVisibilitySelection = { kind: MaterialGroupVisibilityTargetKind; group_id: string; row_id?: string | null };

const isKind = (value: unknown): value is MaterialGroupVisibilityTargetKind =>
  typeof value === "string" && (MATERIAL_GROUP_VISIBILITY_TARGET_KINDS as readonly string[]).includes(value);

export function materialGroupVisibilityTargetKey(target: MaterialGroupVisibilityTarget) {
  return `${target.kind} ${target.group_id} ${target.row_id ?? "*"}`;
}

/** Cleans a stored or submitted value: drops anything malformed and duplicates. Never throws. */
export function normalizeMaterialGroupVisibilityTargets(value: unknown): MaterialGroupVisibilityTarget[] {
  let raw = value;
  if (typeof raw === "string") {
    try { raw = JSON.parse(raw); } catch { return []; }
  }
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const targets: MaterialGroupVisibilityTarget[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const { kind, group_id: groupId, row_id: rowId } = entry as Record<string, unknown>;
    if (!isKind(kind) || typeof groupId !== "string" || !groupId.trim()) continue;
    const target: MaterialGroupVisibilityTarget = typeof rowId === "string" && rowId.trim()
      ? { kind, group_id: groupId.trim(), row_id: rowId.trim() }
      : { kind, group_id: groupId.trim() };
    const key = materialGroupVisibilityTargetKey(target);
    if (seen.has(key)) continue;
    seen.add(key);
    targets.push(target);
  }
  // A whole-group target already covers its rows.
  const wholeGroups = new Set(targets.filter((target) => !target.row_id).map((target) => `${target.kind} ${target.group_id}`));
  return targets.filter((target) => !target.row_id || !wholeGroups.has(`${target.kind} ${target.group_id}`));
}

function targetMatches(target: MaterialGroupVisibilityTarget, selection: MaterialGroupVisibilitySelection) {
  if (target.kind !== selection.kind || target.group_id !== selection.group_id) return false;
  // A row target matches its row; while no row is picked yet in that group, it still shows.
  return !target.row_id || !selection.row_id || target.row_id === selection.row_id;
}

/**
 * Whether a linked material group shows for the current choice. Empty targets: always. Nothing chosen yet: shows (the server
 * checks again when the line is saved). Otherwise it shows when any chosen group or row is one of its targets.
 */
export function isMaterialGroupVisibleFor(targetsValue: unknown, selections: readonly MaterialGroupVisibilitySelection[]): boolean {
  const targets = normalizeMaterialGroupVisibilityTargets(targetsValue);
  if (!targets.length) return true;
  const chosen = selections.filter((selection) => selection.group_id);
  if (!chosen.length) return true;
  return targets.some((target) => chosen.some((selection) => targetMatches(target, selection)));
}

/**
 * Whether two "show only for" lists can show at the same time: an empty list (every variant) overlaps everything; otherwise they share a
 * group, and either one has the whole group or both have the same row. Two links of one material group with the same label may not overlap.
 */
export function materialGroupTargetsOverlap(left: unknown, right: unknown): boolean {
  const a = normalizeMaterialGroupVisibilityTargets(left);
  const b = normalizeMaterialGroupVisibilityTargets(right);
  if (!a.length || !b.length) return true;
  return a.some((x) => b.some((y) => x.kind === y.kind && x.group_id === y.group_id && (!x.row_id || !y.row_id || x.row_id === y.row_id)));
}

type SameGroupLink = { id: string; material_group_id: string; label_override: string | null; visible_for_targets?: unknown; is_active?: boolean };

/**
 * One material group may be linked to a product more than once (Structure, Fronts, Top), each link with its own label. Returns why a new or
 * changed link clashes with the product's other active links of the same group, or null. Same rule as the database's mcp_material_link_clash.
 */
export function materialGroupLinkClash(
  links: readonly SameGroupLink[],
  candidate: { id?: string | null; material_group_id: string; label: string | null | undefined; visible_for_targets?: unknown },
): string | null {
  const others = links.filter((link) => link.is_active !== false && link.material_group_id === candidate.material_group_id && link.id !== candidate.id);
  if (!others.length) return null;
  const label = (candidate.label ?? "").trim().toLowerCase();
  if (!label) return "This material group is already linked to this product. Give this link its own label, like Structure or Fronts.";
  const same = others.find((link) => (link.label_override ?? "").trim().toLowerCase() === label && materialGroupTargetsOverlap(link.visible_for_targets, candidate.visible_for_targets ?? []));
  return same ? "A link of this group with the same label already shows for these variants. Use another label or other variants." : null;
}

/** The links that show for the current choice. */
export function visibleMaterialGroupLinks<T extends { visible_for_targets?: unknown }>(links: readonly T[], selections: readonly MaterialGroupVisibilitySelection[]): T[] {
  return links.filter((link) => isMaterialGroupVisibleFor(link.visible_for_targets, selections));
}

/**
 * Finish rows without those of hidden links. Rows of other links, library picks and custom finishes stay as they are, so hidden groups
 * never reach the quotation specification.
 */
export function finishRowsForVisibleLinks<R extends { product_template_material_group_id?: string | null }>(
  rows: readonly R[],
  links: ReadonlyArray<{ id: string; visible_for_targets?: unknown }>,
  selections: readonly MaterialGroupVisibilitySelection[],
): R[] {
  const hidden = new Set(links.filter((link) => !isMaterialGroupVisibleFor(link.visible_for_targets, selections)).map((link) => link.id));
  if (!hidden.size) return [...rows];
  return rows.filter((row) => !row.product_template_material_group_id || !hidden.has(row.product_template_material_group_id));
}

type NamedGroup = { id?: string; group_name?: string; is_active?: boolean; items?: Array<{ id?: string; display_name?: string; variant_name?: string; label?: string; default_dimension?: string; dimension?: string; is_active?: boolean }> };

/** Short readable names for the targets, e.g. "DUNE Bench Workstation - 2-Seats" or "DUNE Meeting Table / White Top". */
export function materialGroupVisibilityLabels(targetsValue: unknown, groupsByKind: Partial<Record<MaterialGroupVisibilityTargetKind, readonly NamedGroup[]>>): string[] {
  return normalizeMaterialGroupVisibilityTargets(targetsValue).map((target) => {
    const group = (groupsByKind[target.kind] ?? []).find((entry) => entry.id === target.group_id);
    const groupName = group?.group_name?.trim() || "Unavailable variant group";
    if (!target.row_id) return groupName;
    const row = group?.items?.find((entry) => entry.id === target.row_id);
    const rowName = row?.display_name?.trim() || row?.variant_name?.trim() || row?.label?.trim() || row?.default_dimension?.trim() || row?.dimension?.trim() || "Unavailable row";
    return `${groupName} / ${rowName}`;
  });
}

/** Keeps only the choices that can carry a visibility target (drops option items and blanks). */
export function materialGroupVisibilitySelections(
  choices: ReadonlyArray<{ kind: string; group_id?: string | null; row_id?: string | null }>,
): MaterialGroupVisibilitySelection[] {
  return choices.flatMap((choice) => isKind(choice.kind) && choice.group_id
    ? [{ kind: choice.kind, group_id: choice.group_id, row_id: choice.row_id ?? null }]
    : []);
}

/** The picked accessories (quantity above 0) as accessory selections: group = accessory group, row = accessory item. */
export function accessoryVisibilitySelections(
  accessoryGroups: unknown,
  quantities: Readonly<Record<string, number>> | null | undefined,
): MaterialGroupVisibilitySelection[] {
  if (!quantities || !Array.isArray(accessoryGroups)) return [];
  return (accessoryGroups as Array<{ id?: unknown; items?: unknown }>).flatMap((group) => {
    const groupId = typeof group?.id === "string" ? group.id : "";
    if (!groupId || !Array.isArray(group.items)) return [];
    return (group.items as Array<{ id?: unknown }>).flatMap((item) =>
      typeof item?.id === "string" && Number(quantities[item.id]) > 0 ? [{ kind: "accessory" as const, group_id: groupId, row_id: item.id }] : []);
  });
}

/** The group/row choices kept in a quotation line's configuration recipe (lines added before recipes existed give none). */
export function materialGroupVisibilitySelectionsFromRecipe(
  selections: { variant_group_id?: string; variant_row_id?: string; category_group_id?: string; category_row_id?: string; pricing_accessory_quantities?: Record<string, number> } | null | undefined,
  accessoryGroups?: unknown,
): MaterialGroupVisibilitySelection[] {
  if (!selections) return [];
  return [
    ...(selections.variant_group_id ? [{ kind: "base_model" as const, group_id: selections.variant_group_id, row_id: selections.variant_row_id ?? null }] : []),
    ...(selections.category_group_id ? [{ kind: "price_matrix" as const, group_id: selections.category_group_id, row_id: selections.category_row_id ?? null }] : []),
    ...accessoryVisibilitySelections(accessoryGroups, selections.pricing_accessory_quantities),
  ];
}
