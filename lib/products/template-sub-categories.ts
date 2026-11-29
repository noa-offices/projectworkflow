// Pure helpers for a template's multiple sub categories.
// The PRIMARY sub (first selected) lives in product_templates.sub_category_id and is the
// only one used by quotations, snapshots, totals, reports, sorting, Gallery and NOA.
// Extra subs live in product_template_sub_categories and are used for filters/search only.

export type SubCategoryLite = { id: string; brand_id: string; parent_id: string | null; name: string };
export type TemplateSubFields = { sub_category_id: string | null; extra_sub_category_ids?: string[] };
export type ExtraSubRow = { product_template_id: string; sub_category_id: string; sort_order?: number | null };

/** Ordered selection: primary first, then extras; blanks and repeats removed. */
export function orderedSubSelection(primaryId: string | null | undefined, extraIds: readonly string[] = []): string[] {
  return [...new Set([primaryId ?? "", ...extraIds].filter(Boolean))];
}

export function splitSubSelection(selected: readonly string[]): { primary: string | null; extras: string[] } {
  const unique = [...new Set(selected.filter(Boolean))];
  return { primary: unique[0] ?? null, extras: unique.slice(1) };
}

/** Tick or untick a sub. A newly ticked sub goes last, so the first selected sub stays primary. */
export function toggleSubSelection(selected: readonly string[], id: string): string[] {
  return selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id];
}

/** Move a selected sub to the front so it becomes the primary sub. */
export function makePrimarySub(selected: readonly string[], id: string): string[] {
  return selected.includes(id) ? [id, ...selected.filter((value) => value !== id)] : [...selected];
}

/** Add imported subs after the current selection (the first selected sub, if any, stays primary). */
export function appendSubSelection(selected: readonly string[], ids: readonly string[]): string[] {
  return [...new Set([...selected, ...ids])];
}

export type SubSelectionResult = { ok: true; primary: string | null; extras: string[] } | { ok: false; message: string };

/** Save-action rules with clear messages. The database trigger repeats them as a safety net. */
export function validateSubSelection(input: {
  brandId: string;
  mainId: string | null;
  primaryId: string | null;
  extraIds: readonly string[];
  categories: readonly SubCategoryLite[];
}): SubSelectionResult {
  const { brandId, mainId, primaryId, extraIds, categories } = input;
  const extras = extraIds.filter(Boolean);
  if (!extras.length) return { ok: true, primary: primaryId, extras: [] };
  if (!mainId) return { ok: false, message: "Choose a main category before choosing extra sub categories." };
  if (!primaryId) return { ok: false, message: "Choose the primary sub category first." };
  if (new Set(extras).size !== extras.length) return { ok: false, message: "A sub category was selected twice." };
  if (extras.includes(primaryId)) return { ok: false, message: "The primary sub category cannot also be an extra sub category." };
  const byId = new Map(categories.map((category) => [category.id, category]));
  for (const id of extras) {
    const sub = byId.get(id);
    if (!sub || sub.parent_id === null || sub.parent_id !== mainId || sub.brand_id !== brandId) {
      return { ok: false, message: "Every sub category must belong to the chosen main category and brand." };
    }
  }
  return { ok: true, primary: primaryId, extras };
}

/**
 * Group extra rows per template. Rows whose sub is not under the template's CURRENT main, or
 * that repeat the primary sub, are ignored so stale rows never show anywhere.
 */
export function groupExtraSubIds(
  rows: readonly ExtraSubRow[],
  templates: ReadonlyArray<{ id: string; main_category_id: string | null; sub_category_id: string | null }>,
  parentById: ReadonlyMap<string, string | null>,
): Map<string, string[]> {
  const templateById = new Map(templates.map((template) => [template.id, template]));
  const sorted = [...rows].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  const result = new Map<string, string[]>();
  for (const row of sorted) {
    const template = templateById.get(row.product_template_id);
    if (!template?.main_category_id) continue;
    if (parentById.get(row.sub_category_id) !== template.main_category_id) continue;
    if (row.sub_category_id === template.sub_category_id) continue;
    const list = result.get(template.id) ?? [];
    if (!list.includes(row.sub_category_id)) list.push(row.sub_category_id);
    result.set(template.id, list);
  }
  return result;
}

/** Every sub the template is listed under: primary first, then extras, once each. */
export function templateSubIds(template: TemplateSubFields): string[] {
  return orderedSubSelection(template.sub_category_id, template.extra_sub_category_ids ?? []);
}

/** Filter match: primary sub = X OR an extra sub = X. */
export function templateHasSub(template: TemplateSubFields, subId: string): boolean {
  return template.sub_category_id === subId || (template.extra_sub_category_ids ?? []).includes(subId);
}

/** Count templates per sub category: one count per category per template, never twice. */
export function countTemplatesBySub(templates: readonly TemplateSubFields[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const template of templates) {
    for (const id of templateSubIds(template)) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

export type SubCategoryImportContext = {
  /** Main category currently selected in the template form ("" when none). */
  mainId: string;
  brandId: string;
  categories: readonly SubCategoryLite[];
};

/** Match imported sub names (case-insensitive) to subs under the selected main and brand. Never throws. */
export function resolveImportedSubCategories(
  names: readonly string[] | undefined,
  context: SubCategoryImportContext,
): { ids: string[]; warnings: string[] } {
  const list = (names ?? []).map((name) => name.trim()).filter(Boolean);
  if (!list.length) return { ids: [], warnings: [] };
  if (!context.mainId) {
    return { ids: [], warnings: ["Sub categories were found in the file, but no main category is selected. Choose a main category first. The sub categories were skipped."] };
  }
  const options = context.categories.filter((category) => category.parent_id === context.mainId && category.brand_id === context.brandId);
  const ids: string[] = [];
  const warnings: string[] = [];
  for (const name of list) {
    const match = options.find((category) => category.name.trim().toLowerCase() === name.toLowerCase());
    if (!match) warnings.push(`Sub category "${name}" was not found under the selected main category. It was skipped.`);
    else if (!ids.includes(match.id)) ids.push(match.id);
  }
  return { ids, warnings };
}

/**
 * Add extra_sub_category_ids to templates (only those that have extras; others are returned as the
 * same object). Stale rows are ignored. A null/failed extras read changes nothing.
 */
export function attachExtraSubCategories<T extends { id: string; main_category_id: string | null; sub_category_id: string | null }>(
  templates: readonly T[],
  rows: readonly ExtraSubRow[] | null | undefined,
  categories: ReadonlyArray<{ id: string; parent_id: string | null }>,
): Array<T & { extra_sub_category_ids?: string[] }> {
  if (!rows?.length) return [...templates];
  const grouped = groupExtraSubIds(rows, templates, new Map(categories.map((category) => [category.id, category.parent_id])));
  return templates.map((template) => (grouped.has(template.id) ? { ...template, extra_sub_category_ids: grouped.get(template.id) } : template));
}
