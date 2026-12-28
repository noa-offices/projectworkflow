// Pure helpers for "image per sub category" of a product template.
// A template can choose which of its own reference images (the 20 slots) is shown when one of ITS
// sub categories is filtered. No choice = the default image. Display only: quotations, snapshots,
// totals, reports, Gallery and NOA never read this.

import { PROPOSED_IMAGE_SLOTS, heroSlotValue, type HeroTemplate } from "./category-hero";
import { templateHasSub, type TemplateSubFields } from "./template-sub-categories";

export type CategoryImageRow = { product_template_id: string; sub_category_id: string; image_slot: string };
export type CategoryImageSlots = Record<string, string>;
export type CategoryImageItem = { sub_category_id: string; image_slot: string };

type TemplateWithSubs = { id: string } & TemplateSubFields;

/**
 * Group rows per template into { subId: slot }. A row is ignored when the sub is not on the
 * template now (primary or extra) or the slot name is not one of the 20 slots.
 */
export function groupCategoryImageSlots(
  rows: readonly CategoryImageRow[] | null | undefined,
  templates: readonly TemplateWithSubs[],
): Map<string, CategoryImageSlots> {
  const result = new Map<string, CategoryImageSlots>();
  if (!rows?.length) return result;
  const templateById = new Map(templates.map((template) => [template.id, template]));
  for (const row of rows) {
    const template = templateById.get(row.product_template_id);
    if (!template || !PROPOSED_IMAGE_SLOTS.includes(row.image_slot)) continue;
    if (!templateHasSub(template, row.sub_category_id)) continue;
    const slots = result.get(template.id) ?? {};
    slots[row.sub_category_id] = row.image_slot;
    result.set(template.id, slots);
  }
  return result;
}

/** Adds category_image_slots to templates that have choices; others are returned as the same object. A failed read changes nothing. */
export function attachCategoryImageSlots<T extends TemplateWithSubs>(
  templates: readonly T[],
  rows: readonly CategoryImageRow[] | null | undefined,
): Array<T & { category_image_slots?: CategoryImageSlots }> {
  if (!rows?.length) return [...templates];
  const grouped = groupCategoryImageSlots(rows, templates);
  return templates.map((template) =>
    grouped.has(template.id) ? { ...template, category_image_slots: grouped.get(template.id) } : template,
  );
}

/**
 * The image chosen for the selected sub category, or null (= use the default image). Only when a sub
 * filter is selected, the template is in that sub, and the chosen slot still has an image.
 */
export function chosenCategoryImage(
  template: (TemplateSubFields & { category_image_slots?: CategoryImageSlots }) & HeroTemplate,
  subFilterId: string | null | undefined,
): { slot: string; path: string } | null {
  if (!subFilterId || !templateHasSub(template, subFilterId)) return null;
  const slot = template.category_image_slots?.[subFilterId];
  if (!slot) return null;
  const path = heroSlotValue(template, slot);
  return path ? { slot, path } : null;
}

/** Image slots of a template that have an image: the options of the "Image for this category" selector. */
export function templateImageOptions(template: HeroTemplate | null | undefined): Array<{ slot: string; label: string; path: string }> {
  if (!template) return [];
  const options: Array<{ slot: string; label: string; path: string }> = [];
  for (const [index, slot] of PROPOSED_IMAGE_SLOTS.entries()) {
    const path = heroSlotValue(template, slot);
    if (path) options.push({ slot, label: `IMAGE ${index + 1}`, path });
  }
  return options;
}

/** Form value "subId|slot" -> item (null when malformed). */
export function parseCategoryImageValue(value: string): CategoryImageItem | null {
  const [sub, slot, ...rest] = value.split("|");
  if (rest.length || !sub || !slot || !PROPOSED_IMAGE_SLOTS.includes(slot)) return null;
  return { sub_category_id: sub.trim(), image_slot: slot };
}

/**
 * Items to save: only choices for subs that are selected on the template now, one per sub, valid
 * slots only. Removing a sub from the template drops its choice.
 */
export function categoryImageItemsToSave(values: readonly string[], selectedSubIds: readonly string[]): CategoryImageItem[] {
  const selected = new Set(selectedSubIds.filter(Boolean));
  const bySub = new Map<string, CategoryImageItem>();
  for (const value of values) {
    const item = parseCategoryImageValue(value);
    if (item && selected.has(item.sub_category_id)) bySub.set(item.sub_category_id, item);
  }
  return [...bySub.values()];
}

/** Hidden-input values for the form from saved choices. */
export function categoryImageFormValues(choices: Record<string, string | null | undefined>): string[] {
  return Object.entries(choices)
    .filter(([sub, slot]) => sub && slot && PROPOSED_IMAGE_SLOTS.includes(slot))
    .map(([sub, slot]) => `${sub}|${slot}`);
}

export type LiveImageSlot = { field: string; value: string | null };
export type ImageChoiceOption = { slot: string; label: string; path: string; isNew: boolean };

/**
 * Options of the "Image for this category" selector from the form's LIVE image slots, so slots added
 * in the current editing session (not saved yet) are offered too and marked "(new)". The label uses
 * the same number the Reference Images section shows (position among the filled slots); the stored
 * slot name never changes on save.
 */
export function liveImageOptions(
  liveSlots: readonly LiveImageSlot[],
  savedTemplate: HeroTemplate | null | undefined,
): ImageChoiceOption[] {
  const options: ImageChoiceOption[] = [];
  const byField = new Map(liveSlots.map((slot) => [slot.field, slot.value]));
  for (const slot of PROPOSED_IMAGE_SLOTS) {
    const value = byField.get(slot);
    if (!value) continue;
    const isNew = heroSlotValue(savedTemplate, slot) !== value;
    const number = options.length + 1;
    options.push({ slot, label: isNew ? `IMAGE ${number} (new)` : `IMAGE ${number}`, path: value, isNew });
  }
  return options;
}

/** Live slots of a saved template (the starting point before the form reports its own state). */
export function savedLiveSlots(template: HeroTemplate | null | undefined): LiveImageSlot[] {
  return PROPOSED_IMAGE_SLOTS.map((field) => ({ field, value: heroSlotValue(template, field) }));
}

/** Drop choices that point to a slot with no image (for example a pending image that was removed). */
export function pruneImageChoices(
  choices: Record<string, string>,
  options: ReadonlyArray<{ slot: string }>,
): Record<string, string> {
  const available = new Set(options.map((option) => option.slot));
  const pruned = Object.fromEntries(Object.entries(choices).filter(([, slot]) => available.has(slot)));
  return Object.keys(pruned).length === Object.keys(choices).length ? choices : pruned;
}

/** Server side, after the template is saved: keep only choices whose slot really holds an image. */
export function splitItemsByImage(
  items: readonly CategoryImageItem[],
  savedTemplate: HeroTemplate | null | undefined,
): { valid: CategoryImageItem[]; skipped: CategoryImageItem[] } {
  const valid: CategoryImageItem[] = [];
  const skipped: CategoryImageItem[] = [];
  for (const item of items) (heroSlotValue(savedTemplate, item.image_slot) ? valid : skipped).push(item);
  return { valid, skipped };
}

/**
 * A Claude draft's subCategoryImages ({ sub name: "@product-N" }) as image choices per sub category id.
 * Claude's product images fill the gallery slots in order, so "@product-N" is the slot of its position
 * among the uploaded ones (productImageRows, in gallery order). Names that don't resolve are skipped.
 */
export function draftSubCategoryImageChoices(
  images: Record<string, string> | undefined,
  productImageRows: readonly string[] | undefined,
  subIdForName: (name: string) => string | undefined,
): CategoryImageSlots {
  const choices: CategoryImageSlots = {};
  for (const [name, image] of Object.entries(images ?? {})) {
    const position = productImageRows?.indexOf(image) ?? -1;
    const subId = subIdForName(name);
    if (position < 0 || position >= PROPOSED_IMAGE_SLOTS.length || !subId) continue;
    choices[subId] = PROPOSED_IMAGE_SLOTS[position];
  }
  return choices;
}
