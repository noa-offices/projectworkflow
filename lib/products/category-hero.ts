// Pure helpers for a category hero image.
// A category (main or sub) can LINK to one reference image of a product template: template id +
// image slot name. Nothing is copied: the path is read from the template each time, so the hero
// follows the image, and quietly disappears when the template or image is gone.

export const PROPOSED_IMAGE_SLOTS = Array.from({ length: 20 }, (_, index) => `proposed_image_url_${index + 1}`);
/** Same list as the database check constraint. */
export const HERO_IMAGE_SLOTS: readonly string[] = ["default_image_url", "reference_image_url", ...PROPOSED_IMAGE_SLOTS];

export const HERO_UNAVAILABLE_NOTE = "Hero source is not available";

export type HeroLink = { hero_template_id?: string | null; hero_image_slot?: string | null };

export type HeroTemplate = {
  id: string;
  brand_id?: string | null;
  main_category_id?: string | null;
  sub_category_id?: string | null;
  is_active?: boolean | null;
  lifecycle_status?: string | null;
  default_image_url?: string | null;
  reference_image_url?: string | null;
  image_settings?: Record<string, unknown> | null;
  [slot: string]: unknown;
};

/** Only these roles may set or remove a hero image (the database allows more roles to edit categories). */
const HERO_ROLES = new Set(["system_owner", "admin_manager", "procurement_manager"]);
export function canSetCategoryHero(role: string | null | undefined): boolean {
  return Boolean(role && HERO_ROLES.has(role));
}

/** The image value of one slot, with the same rules as the Product Library (slot 1 falls back to the default image). */
export function heroSlotValue(template: HeroTemplate | null | undefined, slot: string): string | null {
  if (!template || !HERO_IMAGE_SLOTS.includes(slot)) return null;
  const direct = template[slot];
  if (typeof direct === "string" && direct.trim()) return direct;
  if (slot === "proposed_image_url_1" && typeof template.default_image_url === "string" && template.default_image_url.trim()) {
    return template.default_image_url;
  }
  const settingsPath = template.image_settings?.[`${slot}_path`];
  return typeof settingsPath === "string" && settingsPath.trim() ? settingsPath : null;
}

/** Archived, discontinued or inactive templates cannot be a hero source. */
export function isHeroTemplateUsable(template: HeroTemplate | null | undefined): boolean {
  if (!template) return false;
  if (template.is_active === false) return false;
  return !template.lifecycle_status || template.lifecycle_status === "active";
}

/** Image path of a category's hero link, or null when there is no link or it is dead. Never throws. */
export function resolveCategoryHeroPath(
  link: HeroLink | null | undefined,
  templateById: ReadonlyMap<string, HeroTemplate>,
): string | null {
  if (!link?.hero_template_id || !link.hero_image_slot) return null;
  const template = templateById.get(link.hero_template_id);
  if (!isHeroTemplateUsable(template)) return null;
  return heroSlotValue(template, link.hero_image_slot);
}

/** The sub category hero if it resolves, else the main category hero, else nothing. */
export function pickCategoryHero(input: {
  subId?: string | null;
  mainId?: string | null;
  heroByCategoryId: ReadonlyMap<string, HeroLink>;
  templateById: ReadonlyMap<string, HeroTemplate>;
}): { categoryId: string; path: string } | null {
  for (const id of [input.subId, input.mainId]) {
    if (!id) continue;
    const path = resolveCategoryHeroPath(input.heroByCategoryId.get(id), input.templateById);
    if (path) return { categoryId: id, path };
  }
  return null;
}

/** Does the template belong to the category: primary or extra sub, or primary/extra main? */
export function templateBelongsToCategory(
  template: { main_category_id?: string | null; sub_category_id?: string | null },
  category: { id: string; parent_id: string | null },
  extraSubs: ReadonlyArray<{ id: string; parent_id: string | null }>,
): boolean {
  if (category.parent_id) {
    return template.sub_category_id === category.id || extraSubs.some((sub) => sub.id === category.id);
  }
  return template.main_category_id === category.id || extraSubs.some((sub) => sub.parent_id === category.id);
}

export type HeroValidation = { ok: true } | { ok: false; message: string };

/** Server-side rules for setting a hero link. */
export function validateHeroSelection(input: {
  role: string | null | undefined;
  category: { id: string; brand_id: string; parent_id: string | null } | null;
  template: HeroTemplate | null;
  slot: string;
  extraSubs: ReadonlyArray<{ id: string; parent_id: string | null }>;
}): HeroValidation {
  const { role, category, template, slot, extraSubs } = input;
  if (!canSetCategoryHero(role)) return { ok: false, message: "You do not have permission to set a category hero image." };
  if (!category) return { ok: false, message: "Category was not found." };
  if (!template || !isHeroTemplateUsable(template)) return { ok: false, message: "Hero source is not available" };
  if (!HERO_IMAGE_SLOTS.includes(slot)) return { ok: false, message: "Choose one of the product reference images." };
  if (template.brand_id && template.brand_id !== category.brand_id) {
    return { ok: false, message: "The product does not belong to this category." };
  }
  if (!templateBelongsToCategory(template, category, extraSubs)) {
    return { ok: false, message: "The product does not belong to this category." };
  }
  if (!heroSlotValue(template, slot)) return { ok: false, message: "That image slot is empty. Choose another image." };
  return { ok: true };
}

/** Reference images of a template that can be picked (the 20 slots), with their paths. */
export function heroCandidates(template: HeroTemplate): Array<{ slot: string; label: string; path: string }> {
  const items: Array<{ slot: string; label: string; path: string }> = [];
  const seen = new Set<string>();
  for (const [index, slot] of PROPOSED_IMAGE_SLOTS.entries()) {
    const path = heroSlotValue(template, slot);
    if (!path || seen.has(path)) continue;
    seen.add(path);
    items.push({ slot, label: `Image ${index + 1}`, path });
  }
  return items;
}

/** Add hero link fields to categories (rows come from a separate, failure-tolerant read). */
export function attachCategoryHeroes<T extends { id: string }>(
  categories: readonly T[],
  rows: ReadonlyArray<{ id: string; hero_template_id: string | null; hero_image_slot: string | null }> | null | undefined,
): Array<T & HeroLink> {
  if (!rows?.length) return [...categories];
  const byId = new Map(rows.map((row) => [row.id, row]));
  return categories.map((category) => {
    const row = byId.get(category.id);
    return row ? { ...category, hero_template_id: row.hero_template_id, hero_image_slot: row.hero_image_slot } : category;
  });
}

export function heroLinkMap(categories: ReadonlyArray<{ id: string } & HeroLink>): Map<string, HeroLink> {
  return new Map(categories.filter((category) => category.hero_template_id).map((category) => [category.id, category]));
}
