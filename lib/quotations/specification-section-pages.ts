import { documentVisibilityFieldMarker } from "./document-visibility-form";

type DividerSection = { section_title: string | null; sort_order: number };
const fieldPrefix = "spec_section_page:";

export function visibleSummaryFields(fields: readonly (readonly [string, string | null | undefined])[]) {
  return fields.flatMap(([label, value]) => {
    const text = value?.trim();
    return text && text !== "-" ? [[label, text] as const] : [];
  });
}

export function specificationSectionPageKey(section: DividerSection) {
  return JSON.stringify([section.sort_order, section.section_title?.trim() ?? ""]);
}

export function specificationSectionPageField(key: string) {
  return fieldPrefix + key;
}

export function readHiddenSpecificationSectionPages(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((key): key is string => typeof key === "string") : [];
}

export function mergeHiddenSpecificationSectionPages(formData: FormData, saved: unknown) {
  const hidden = new Set(readHiddenSpecificationSectionPages(saved));
  for (const field of formData.getAll(documentVisibilityFieldMarker)) {
    if (typeof field !== "string" || !field.startsWith(fieldPrefix)) continue;
    const key = field.slice(fieldPrefix.length);
    if (formData.get(field) === "on") hidden.delete(key);
    else hidden.add(key);
  }
  return [...hidden];
}

export function specificationSectionPageKeyCounts(sections: readonly DividerSection[]) {
  const counts = new Map<string, number>();
  for (const section of sections) {
    const key = specificationSectionPageKey(section);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export function applySpecificationSectionPages<Page extends { type: string; section?: DividerSection; pageNumber: number }>(
  pages: readonly Page[],
  hidden: readonly string[],
  showFrontPage: boolean,
) {
  const counts = specificationSectionPageKeyCounts(pages.flatMap((page) =>
    page.type === "divider" && page.section ? [page.section] : []));
  const hiddenKeys = new Set(hidden);
  const visible = pages.filter((page) => {
    if (page.type !== "divider" || !page.section) return true;
    const key = specificationSectionPageKey(page.section);
    return counts.get(key) !== 1 || !hiddenKeys.has(key);
  });
  const front = Number(showFrontPage);
  return {
    pages: visible.map((page, index) => ({ ...page, pageNumber: index + 1 + front })),
    totalPages: visible.length + front,
  };
}
