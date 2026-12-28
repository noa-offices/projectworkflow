// Pure helpers for a template's multiple sub categories.
// The PRIMARY pair (main + sub under that main) lives in product_templates and is the only one
// used by quotations, snapshots, totals, reports, sorting, Gallery and NOA.
// Extra subs live in product_template_sub_categories and may be under ANY main category of the
// same brand. They are used for filters, counts and search only.

export type SubCategoryLite = { id: string; brand_id: string; parent_id: string | null; name: string };
export type TemplateSubFields = {
  sub_category_id: string | null;
  extra_sub_category_ids?: string[];
  main_category_id?: string | null;
  /** Parent mains of the extra subs (primary main excluded). */
  extra_main_category_ids?: string[];
};
export type ExtraSubRow = { product_template_id: string; sub_category_id: string; sort_order?: number | null };

/** Ordered selection: primary first, then extras; blanks and repeats removed. */
export function orderedSubSelection(primaryId: string | null | undefined, extraIds: readonly string[] = []): string[] {
  return [...new Set([primaryId ?? "", ...extraIds].filter(Boolean))];
}

export function splitSubSelection(selected: readonly string[]): { primary: string | null; extras: string[] } {
  const unique = [...new Set(selected.filter(Boolean))];
  return { primary: unique[0] ?? null, extras: unique.slice(1) };
}

/**
 * Main-aware split: the primary is the first selected sub that belongs to the template's main.
 * Every other selected sub (including subs of other mains) is an extra, in selection order.
 */
export function splitSubSelectionForMain(
  selected: readonly string[],
  mainId: string | null | undefined,
  parentById: ReadonlyMap<string, string | null>,
): { primary: string | null; extras: string[] } {
  const unique = [...new Set(selected.filter(Boolean))];
  const primary = mainId ? unique.find((id) => parentById.get(id) === mainId) ?? null : null;
  return { primary, extras: unique.filter((id) => id !== primary) };
}

/** Changing the main clears only the old primary sub; extras are kept. */
export function selectionAfterMainChange(
  selected: readonly string[],
  oldMainId: string | null | undefined,
  newMainId: string | null | undefined,
  parentById: ReadonlyMap<string, string | null>,
): string[] {
  if ((oldMainId ?? "") === (newMainId ?? "")) return [...selected];
  const { primary } = splitSubSelectionForMain(selected, oldMainId, parentById);
  return selected.filter((id) => id !== primary);
}

/** Tick or untick a sub. A newly ticked sub goes last. */
export function toggleSubSelection(selected: readonly string[], id: string): string[] {
  return selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id];
}

/** Move a selected sub to the front so it becomes the primary sub. */
export function makePrimarySub(selected: readonly string[], id: string): string[] {
  return selected.includes(id) ? [id, ...selected.filter((value) => value !== id)] : [...selected];
}

/** Add imported subs after the current selection. */
export function appendSubSelection(selected: readonly string[], ids: readonly string[]): string[] {
  return [...new Set([...selected, ...ids])];
}

export type SubSelectionResult = { ok: true; primary: string | null; extras: string[] } | { ok: false; message: string };

/**
 * Save-action rules with clear messages. The database trigger repeats them as a safety net.
 * Extras may be under any main of the same brand; each must be a real sub, not repeated and not
 * the primary sub. (The primary sub must belong to the main: checked by the save action.)
 */
export function validateSubSelection(input: {
  brandId: string;
  mainId: string | null;
  primaryId: string | null;
  extraIds: readonly string[];
  categories: readonly SubCategoryLite[];
}): SubSelectionResult {
  const { brandId, primaryId, extraIds, categories } = input;
  const extras = extraIds.filter(Boolean);
  if (!extras.length) return { ok: true, primary: primaryId, extras: [] };
  if (new Set(extras).size !== extras.length) return { ok: false, message: "A sub category was selected twice." };
  if (primaryId && extras.includes(primaryId)) return { ok: false, message: "The primary sub category cannot also be an extra sub category." };
  const byId = new Map(categories.map((category) => [category.id, category]));
  for (const id of extras) {
    const sub = byId.get(id);
    if (!sub || sub.parent_id === null || sub.brand_id !== brandId) {
      return { ok: false, message: "Every extra sub category must be a sub category of the same brand." };
    }
  }
  return { ok: true, primary: primaryId, extras };
}

/**
 * Group extra rows per template. Rows whose category is missing, inactive (not in parentById) or
 * not a sub, or that repeat the primary sub, are ignored. Any main of the brand is fine.
 */
export function groupExtraSubIds(
  rows: readonly ExtraSubRow[],
  templates: ReadonlyArray<{ id: string; sub_category_id: string | null }>,
  parentById: ReadonlyMap<string, string | null>,
): Map<string, string[]> {
  const templateById = new Map(templates.map((template) => [template.id, template]));
  const sorted = [...rows].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  const result = new Map<string, string[]>();
  for (const row of sorted) {
    const template = templateById.get(row.product_template_id);
    if (!template) continue;
    if (!parentById.get(row.sub_category_id)) continue;
    if (row.sub_category_id === template.sub_category_id) continue;
    const list = result.get(template.id) ?? [];
    if (!list.includes(row.sub_category_id)) list.push(row.sub_category_id);
    result.set(template.id, list);
  }
  return result;
}

/** Parent mains of the extra subs, once each, without the template's own primary main. */
export function extraMainIdsFor(
  extraSubIds: readonly string[],
  primaryMainId: string | null | undefined,
  parentById: ReadonlyMap<string, string | null>,
): string[] {
  const ids: string[] = [];
  for (const subId of extraSubIds) {
    const parent = parentById.get(subId);
    if (parent && parent !== primaryMainId && !ids.includes(parent)) ids.push(parent);
  }
  return ids;
}

/** Adds extra_sub_category_ids and extra_main_category_ids; a template without extras is returned as is. */
export function withExtraCategories<T extends { main_category_id: string | null }>(
  template: T,
  extraSubIds: readonly string[] | undefined,
  parentById: ReadonlyMap<string, string | null>,
): T & { extra_sub_category_ids?: string[]; extra_main_category_ids?: string[] } {
  if (!extraSubIds?.length) return template;
  return {
    ...template,
    extra_sub_category_ids: [...extraSubIds],
    extra_main_category_ids: extraMainIdsFor(extraSubIds, template.main_category_id, parentById),
  };
}

/** Every sub the template is listed under: primary first, then extras, once each. */
export function templateSubIds(template: TemplateSubFields): string[] {
  return orderedSubSelection(template.sub_category_id, template.extra_sub_category_ids ?? []);
}

/** Every main the template is listed under: primary main first, then the mains of its extra subs, once each. */
export function templateMainIds(template: TemplateSubFields): string[] {
  return [...new Set([template.main_category_id ?? "", ...(template.extra_main_category_ids ?? [])].filter(Boolean))];
}

/** Sub filter match: primary sub = X OR an extra sub = X. */
export function templateHasSub(template: TemplateSubFields, subId: string): boolean {
  return template.sub_category_id === subId || (template.extra_sub_category_ids ?? []).includes(subId);
}

/** Main filter match: primary main OR the parent main of any extra sub. */
export function templateHasMain(template: TemplateSubFields, mainId: string): boolean {
  return template.main_category_id === mainId || (template.extra_main_category_ids ?? []).includes(mainId);
}

/** Count templates per sub category: one count per category per template, never twice. */
export function countTemplatesBySub(templates: readonly TemplateSubFields[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const template of templates) {
    for (const id of templateSubIds(template)) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

/** Count templates per main category: primary main plus extras' mains, once per main per template. */
export function countTemplatesByMain(templates: readonly TemplateSubFields[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const template of templates) {
    for (const id of templateMainIds(template)) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

export type SubCategoryImportContext = {
  /** Main category currently selected in the template form ("" when none). */
  mainId: string;
  brandId: string;
  categories: readonly SubCategoryLite[];
};

/**
 * Match imported sub names (case-insensitive). First under the selected main; otherwise any sub of
 * the same brand. A name that matches several subs, or none, gives a warning and is skipped. Never throws.
 */
export function resolveImportedSubCategories(
  names: readonly string[] | undefined,
  context: SubCategoryImportContext,
): { ids: string[]; warnings: string[] } {
  const list = (names ?? []).map((name) => name.trim()).filter(Boolean);
  if (!list.length) return { ids: [], warnings: [] };
  const brandSubs = context.categories.filter((category) => category.parent_id && category.brand_id === context.brandId);
  const ids: string[] = [];
  const warnings: string[] = [];
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  for (const name of list) {
    const underMain = context.mainId
      ? brandSubs.filter((category) => category.parent_id === context.mainId && same(category.name, name))
      : [];
    const matches = underMain.length ? underMain : brandSubs.filter((category) => same(category.name, name));
    if (!matches.length) warnings.push(`Sub category "${name}" was not found for this brand. It was skipped.`);
    else if (matches.length > 1) warnings.push(`Sub category "${name}" matches more than one sub category. It was skipped. Choose it by hand.`);
    else if (!ids.includes(matches[0].id)) ids.push(matches[0].id);
  }
  return { ids, warnings };
}

/**
 * Add extra_sub_category_ids / extra_main_category_ids to templates (only those that have extras;
 * others are returned as the same object). A null/failed extras read changes nothing.
 */
export function attachExtraSubCategories<T extends { id: string; main_category_id: string | null; sub_category_id: string | null }>(
  templates: readonly T[],
  rows: readonly ExtraSubRow[] | null | undefined,
  categories: ReadonlyArray<{ id: string; parent_id: string | null }>,
): Array<T & { extra_sub_category_ids?: string[]; extra_main_category_ids?: string[] }> {
  if (!rows?.length) return [...templates];
  const parentById = new Map(categories.map((category) => [category.id, category.parent_id]));
  const grouped = groupExtraSubIds(rows, templates, parentById);
  return templates.map((template) => withExtraCategories(template, grouped.get(template.id), parentById));
}

/**
 * Main category a template should carry: the chosen one, otherwise the parent of the first selected
 * sub category that has one (a sub category always sits under one main category). "" when neither exists.
 */
export function mainCategoryForSubs(currentMainId: string | null | undefined, subIds: readonly string[], parentById: ReadonlyMap<string, string | null>): string {
  if (currentMainId) return currentMainId;
  for (const id of subIds) { const parent = parentById.get(id); if (parent) return parent; }
  return "";
}

export const MAIN_CATEGORY_REQUIRED_MESSAGE = "Main Category is required. Pick a Main Category, or pick a sub category and its Main Category fills in.";
