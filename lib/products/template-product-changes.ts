/**
 * Product-level changes in a Claude "changes" draft for a saved product: its sub categories, the
 * photo shown for a sub category, and its product photos (Image 1 to 20). Checked against the saved
 * product by the connector, and planned again in the browser against the form as it is, where the
 * person ticks what to use and presses Save Changes. Pure.
 */
export const PRODUCT_PHOTO_SLOTS = 20;

export type ProductChangePatch =
  | { op: "set_sub_categories"; names: string[] }
  | { op: "set_sub_category_image"; sub_category: string; photo: string }
  | { op: "set_product_photo"; slot: number; photo: string };

export const PRODUCT_CHANGE_OPS = new Set(["set_sub_categories", "set_sub_category_image", "set_product_photo"]);

export function isProductChangePatch(value: unknown): value is ProductChangePatch {
  if (!value || typeof value !== "object") return false;
  const patch = value as Record<string, unknown>;
  if (patch.op === "set_sub_categories") return Array.isArray(patch.names) && patch.names.every((name) => typeof name === "string");
  if (patch.op === "set_sub_category_image") return typeof patch.sub_category === "string" && typeof patch.photo === "string";
  if (patch.op === "set_product_photo") return typeof patch.slot === "number" && typeof patch.photo === "string";
  return false;
}

export function productChangeKey(patch: ProductChangePatch): string {
  if (patch.op === "set_sub_categories") return "subs";
  if (patch.op === "set_sub_category_image") return `subimg:${patch.sub_category.trim().toLowerCase()}`;
  return `photo:${patch.slot}`;
}

export type ProductChangeCategory = { id: string; name: string; parent_id: string | null; brand_id: string | null };
export type ProductChangeContext = {
  brandId: string | null;
  mainCategoryId: string | null;
  /** Primary sub category first, then the extras. */
  subCategoryIds: string[];
  /** Image 1 to 20: whether each slot has a photo now (index 0 = Image 1). */
  slotFilled: boolean[];
  /** Sub category id -> slot field (proposed_image_url_N) of the photo shown for it. */
  categoryImages: Record<string, string>;
  categories: ProductChangeCategory[];
  /** @product-N photos uploaded to the draft. */
  uploadedPhotos: ReadonlySet<string>;
};

export type ProductChangePlan = {
  subCategoryIds: string[] | null;
  photos: Array<{ slot: number; photo: string }>;
  /** Sub category id -> slot number (1 to 20) whose photo is shown for it. */
  subCategoryImages: Record<string, number>;
};

export type ProductChangeLine = { key: string; what: string; where: string; current: string | null; new: string | null };

const slotField = (slot: number) => `proposed_image_url_${slot}`;
const slotOfField = (field: string) => { const match = /^proposed_image_url_(\d+)$/.exec(field); return match ? Number(match[1]) : null; };
const norm = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
const PRODUCT_PHOTO = /^@product-([1-9]|1\d|20)$/;
const CURRENT_IMAGE = /^image-([1-9]|1\d|20)$/;

/** "Sub" or "Main > Sub", matched to exactly one sub category of the brand. */
export function resolveSubCategory(name: string, context: Pick<ProductChangeContext, "brandId" | "categories">): { id: string } | { error: string } {
  const subs = context.categories.filter((category) => category.parent_id && category.brand_id === context.brandId);
  const mains = new Map(context.categories.filter((category) => !category.parent_id).map((category) => [category.id, category.name]));
  const [mainPart, subPart] = name.includes(">") ? name.split(">").map((part) => part.trim()) : [null, name.trim()];
  const matches = subs.filter((sub) => norm(sub.name) === norm(subPart ?? "") && (!mainPart || norm(mains.get(sub.parent_id!) ?? "") === norm(mainPart)));
  if (matches.length === 1) return { id: matches[0].id };
  if (!matches.length) return { error: `no sub category "${name}" for this brand` };
  return { error: `"${name}" matches ${matches.length} sub categories; write it as "Main > Sub"` };
}

function subLabel(id: string, categories: ProductChangeCategory[]) {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const sub = byId.get(id);
  const main = sub?.parent_id ? byId.get(sub.parent_id) : null;
  return sub ? (main ? `${main.name} > ${sub.name}` : sub.name) : id;
}

/**
 * Checks product-level patches against the product as it is and says what each would change. Later
 * patches with the same key were already merged away, so each key appears once.
 */
export function planProductChanges(patches: readonly ProductChangePatch[], context: ProductChangeContext): { lines: ProductChangeLine[]; refused: string[]; plan: ProductChangePlan } {
  const lines: ProductChangeLine[] = [];
  const refused: string[] = [];
  const plan: ProductChangePlan = { subCategoryIds: null, photos: [], subCategoryImages: {} };
  const label = (ids: string[]) => ids.length ? ids.map((id) => subLabel(id, context.categories)).join(", ") : "(none)";

  const subsPatch = patches.find((patch): patch is Extract<ProductChangePatch, { op: "set_sub_categories" }> => patch.op === "set_sub_categories");
  if (subsPatch) {
    const ids: string[] = [];
    const errors: string[] = [];
    for (const name of subsPatch.names) { const found = resolveSubCategory(name, context); if ("error" in found) errors.push(found.error); else if (!ids.includes(found.id)) ids.push(found.id); }
    const byId = new Map(context.categories.map((category) => [category.id, category]));
    if (errors.length) refused.push(`set_sub_categories: ${errors.join("; ")}.`);
    else if (!ids.length) refused.push("set_sub_categories: give at least one sub category (a product keeps its sub categories otherwise).");
    else if (context.mainCategoryId && !ids.some((id) => byId.get(id)?.parent_id === context.mainCategoryId)) refused.push("set_sub_categories: at least one sub category must be under the product's main category.");
    else {
      // The primary sub category is the first one under the product's main category.
      const primary = ids.find((id) => !context.mainCategoryId || byId.get(id)?.parent_id === context.mainCategoryId)!;
      const ordered = [primary, ...ids.filter((id) => id !== primary)];
      plan.subCategoryIds = ordered;
      lines.push({ key: "subs", what: "Sub categories", where: "Product", current: label(context.subCategoryIds), new: label(ordered) });
    }
  }
  const finalSubs = plan.subCategoryIds ?? context.subCategoryIds;

  for (const patch of patches) {
    if (patch.op !== "set_product_photo") continue;
    if (!Number.isInteger(patch.slot) || patch.slot < 1 || patch.slot > PRODUCT_PHOTO_SLOTS) { refused.push(`set_product_photo: slot must be 1 to ${PRODUCT_PHOTO_SLOTS}.`); continue; }
    if (!PRODUCT_PHOTO.test(patch.photo)) { refused.push(`set_product_photo: photo must be @product-1 to @product-20 (uploaded to this draft).`); continue; }
    if (!context.uploadedPhotos.has(patch.photo)) { refused.push(`set_product_photo: ${patch.photo} is not uploaded to this draft yet. Upload it with get_draft_image_upload_links first.`); continue; }
    plan.photos.push({ slot: patch.slot, photo: patch.photo });
    lines.push({ key: productChangeKey(patch), what: patch.slot === 1 ? "Main product photo (Image 1)" : `Product photo (Image ${patch.slot})`, where: "Product", current: context.slotFilled[patch.slot - 1] ? `Image ${patch.slot} (saved photo)` : "(empty)", new: patch.photo });
  }

  for (const patch of patches) {
    if (patch.op !== "set_sub_category_image") continue;
    const found = resolveSubCategory(patch.sub_category, context);
    if ("error" in found) { refused.push(`set_sub_category_image: ${found.error}.`); continue; }
    if (!finalSubs.includes(found.id)) { refused.push(`set_sub_category_image: "${patch.sub_category}" is not one of the product's sub categories.`); continue; }
    let slot: number | null = null;
    const current = CURRENT_IMAGE.exec(patch.photo);
    if (current) {
      slot = Number(current[1]);
      if (!context.slotFilled[slot - 1] && !plan.photos.some((photo) => photo.slot === slot)) { refused.push(`set_sub_category_image: Image ${slot} has no photo.`); continue; }
    } else if (PRODUCT_PHOTO.test(patch.photo)) {
      slot = plan.photos.find((photo) => photo.photo === patch.photo)?.slot ?? null;
      if (!slot) { refused.push(`set_sub_category_image: ${patch.photo} needs a set_product_photo change that puts it in an Image slot first.`); continue; }
    } else { refused.push(`set_sub_category_image: photo must be image-1 to image-20 (a saved photo) or an @product-N set with set_product_photo.`); continue; }
    plan.subCategoryImages[found.id] = slot;
    const currentSlot = context.categoryImages[found.id] ? slotOfField(context.categoryImages[found.id]) : null;
    lines.push({ key: productChangeKey(patch), what: "Sub category photo", where: subLabel(found.id, context.categories), current: currentSlot ? `Image ${currentSlot}` : "(not set)", new: `Image ${slot}${current ? "" : ` (${patch.photo})`}` });
  }
  return { lines, refused, plan };
}

export const productPhotoSlotField = slotField;
