import type { SupabaseClient } from "@supabase/supabase-js";
import { isMcpDraftProductImage } from "../products/mcp-draft-images";
import { PRODUCT_PHOTO_SLOTS, type ProductChangeCategory, type ProductChangeContext } from "../products/template-product-changes";
import { unwrap } from "./format";

const SLOT_COLUMNS = Array.from({ length: PRODUCT_PHOTO_SLOTS }, (_value, index) => `proposed_image_url_${index + 1}`);

/** The saved product's sub categories, photos and sub category photos, read as the signed-in person (RLS). */
export async function productChangeContext(client: SupabaseClient, templateId: string, uploaded: readonly string[] = []): Promise<ProductChangeContext> {
  const template = unwrap(await client.from("product_templates").select(["id", "brand_id", "main_category_id", "sub_category_id", ...SLOT_COLUMNS].join(",")).eq("id", templateId).maybeSingle(), "the product") as Record<string, unknown> | null;
  if (!template) throw new Error("No product with that id is visible to you.");
  const brandId = typeof template.brand_id === "string" ? template.brand_id : null;
  const extras = (unwrap(await client.from("product_template_sub_categories").select("sub_category_id,sort_order").eq("product_template_id", templateId), "the sub categories") ?? []) as Array<{ sub_category_id: string; sort_order: number | null }>;
  const images = (unwrap(await client.from("product_template_category_images").select("sub_category_id,image_slot").eq("product_template_id", templateId), "the sub category photos") ?? []) as Array<{ sub_category_id: string; image_slot: string }>;
  const categories = brandId ? (unwrap(await client.from("product_categories").select("id,name,parent_id,brand_id").eq("brand_id", brandId), "the categories") ?? []) as ProductChangeCategory[] : [];
  const primary = typeof template.sub_category_id === "string" ? template.sub_category_id : null;
  const extraIds = [...extras].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)).map((row) => row.sub_category_id).filter((id) => id !== primary);
  return {
    brandId,
    mainCategoryId: typeof template.main_category_id === "string" ? template.main_category_id : null,
    subCategoryIds: [...(primary ? [primary] : []), ...extraIds],
    slotFilled: SLOT_COLUMNS.map((column) => typeof template[column] === "string" && Boolean((template[column] as string).trim())),
    categoryImages: Object.fromEntries(images.map((row) => [row.sub_category_id, row.image_slot])),
    categories,
    uploadedPhotos: new Set(uploaded.filter(isMcpDraftProductImage)),
  };
}

/** For the kit: the product's sub categories (primary first), which Image slots hold a photo, and each sub category's photo. */
export function productChangeSummary(context: ProductChangeContext) {
  const byId = new Map(context.categories.map((category) => [category.id, category]));
  const name = (id: string) => { const sub = byId.get(id); const main = sub?.parent_id ? byId.get(sub.parent_id) : null; return sub ? (main ? `${main.name} > ${sub.name}` : sub.name) : id; };
  return {
    sub_categories: context.subCategoryIds.map(name),
    photos_filled: context.slotFilled.flatMap((filled, index) => filled ? [`image-${index + 1}`] : []),
    sub_category_photos: Object.fromEntries(Object.entries(context.categoryImages).map(([id, slot]) => [name(id), slot.replace("proposed_image_url_", "image-")])),
    brand_sub_categories: context.categories.filter((category) => category.parent_id).map((category) => name(category.id)).slice(0, 200),
  };
}
