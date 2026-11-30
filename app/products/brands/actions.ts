"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireProductLibraryManager } from "@/lib/auth";
import { defaultCurrency, normalizeCurrency } from "@/lib/currencies";
import { brandCategoryRedirect } from "@/lib/products/brand-category-redirect";
import { ensureDefaultProductCategoryTree } from "@/lib/product-default-category-tree";
import {
  PROPOSED_IMAGE_SLOTS,
  canSetCategoryHero,
  heroCandidates,
  validateHeroSelection,
  type HeroTemplate,
} from "@/lib/products/category-hero";
import { createClient } from "@/lib/supabase/server";
import { setPriceCheckModeAction } from "@/components/products/manual-price-check-actions";

function textValue(formData: FormData, name: string) {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

function optionalTextValue(formData: FormData, name: string) {
  const value = textValue(formData, name);
  return value || null;
}

function boolValue(formData: FormData, name: string) {
  return formData.get(name) === "on";
}

function numberValue(formData: FormData, name: string) {
  const value = Number.parseInt(textValue(formData, name), 10);
  return Number.isFinite(value) ? value : 0;
}

function redirectWithMessage(message: string): never {
  redirect(`/products/brands?message=${encodeURIComponent(message)}`);
}

function redirectToBrands(message: string, params: Record<string, string> = {}): never {
  const query = new URLSearchParams(params);
  query.set("message", message);
  redirect(`/products/brands?${query.toString()}`);
}

export async function createBrand(formData: FormData) {
  const { user } = await requireProductLibraryManager();
  const name = textValue(formData, "name");

  if (!name) {
    redirectWithMessage("Brand name is required.");
  }

  const supabase = await createClient();
  const { data: brand, error } = await supabase
    .from("brands")
    .insert({
      name,
      code: optionalTextValue(formData, "code"),
      default_currency: normalizeCurrency(textValue(formData, "default_currency") || defaultCurrency),
      origin: optionalTextValue(formData, "origin"),
      description: optionalTextValue(formData, "description"),
      website: optionalTextValue(formData, "website"),
      logo_url: optionalTextValue(formData, "logo_url"),
      is_active: boolValue(formData, "is_active"),
      created_by: user.id,
    })
    .select("id")
    .single<{ id: string }>();

  if (error || !brand) {
    console.error("BRAND CREATE ERROR", error?.message);
    redirectWithMessage("Brand could not be created.");
  }

  try {
    await ensureDefaultProductCategoryTree({
      supabase,
      brandIds: [brand.id],
      userId: user.id,
    });
  } catch (seedError) {
    console.error("BRAND DEFAULT CATEGORY SEED ERROR", seedError);
    redirectWithMessage("Brand was created, but default categories could not be seeded.");
  }

  revalidatePath("/products/brands");
  redirectWithMessage("Brand created.");
}

export async function updateBrand(formData: FormData) {
  await requireProductLibraryManager();
  const id = textValue(formData, "id");
  const name = textValue(formData, "name");

  if (!id || !name) {
    redirectWithMessage("Brand id and name are required.");
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("brands")
    .update({
      name,
      code: optionalTextValue(formData, "code"),
      default_currency: normalizeCurrency(textValue(formData, "default_currency") || defaultCurrency),
      origin: optionalTextValue(formData, "origin"),
      description: optionalTextValue(formData, "description"),
      website: optionalTextValue(formData, "website"),
      logo_url: optionalTextValue(formData, "logo_url"),
      is_active: boolValue(formData, "is_active"),
    })
    .eq("id", id);

  if (error) {
    console.error("BRAND UPDATE ERROR", error.message);
    redirectWithMessage("Brand could not be updated.");
  }

  // Price check method: only sent when the person can change it. The existing action checks the permission again.
  const priceCheckMode = textValue(formData, "price_check_mode");
  if (priceCheckMode) {
    try {
      await setPriceCheckModeAction(id, priceCheckMode === "manual" ? "manual" : "supplier_codes");
    } catch (modeError) {
      console.error("BRAND PRICE CHECK MODE ERROR", modeError instanceof Error ? modeError.message : modeError);
      revalidatePath("/products/brands");
      redirectWithMessage("Brand updated, but the price check method could not be changed.");
    }
  }

  revalidatePath("/products/brands");
  redirectWithMessage("Brand updated.");
}

export async function archiveBrand(formData: FormData) {
  await requireProductLibraryManager();
  const id = textValue(formData, "id");

  if (!id) redirectWithMessage("Brand id is required.");

  const supabase = await createClient();
  const { error } = await supabase.from("brands").update({ is_active: false }).eq("id", id);

  if (error) {
    console.error("BRAND ARCHIVE ERROR", error.message);
    redirectWithMessage("Brand could not be moved to Archive.");
  }

  revalidatePath("/products/brands");
  redirectWithMessage("Brand moved to Archive.");
}

export async function restoreBrand(formData: FormData) {
  await requireProductLibraryManager();
  const id = textValue(formData, "id");

  if (!id) redirectToBrands("Brand id is required.", { status: "archive" });

  const supabase = await createClient();
  const { error } = await supabase.from("brands").update({ is_active: true }).eq("id", id);

  if (error) {
    console.error("BRAND RESTORE ERROR", error.message);
    redirectToBrands("Brand could not be restored.", { status: "archive" });
  }

  revalidatePath("/products/brands");
  redirectToBrands("Brand restored.", { status: "archive" });
}

export async function permanentlyDeleteBrand(formData: FormData) {
  await requireProductLibraryManager();
  const id = textValue(formData, "id");

  if (!id) redirectToBrands("Brand id is required.", { status: "archive" });

  const supabase = await createClient();
  const { count: categoryCount, error: categoryError } = await supabase
    .from("product_categories")
    .select("id", { count: "exact", head: true })
    .eq("brand_id", id);
  const { count: templateCount, error: templateError } = await supabase
    .from("product_templates")
    .select("id", { count: "exact", head: true })
    .eq("brand_id", id);

  if (categoryError || templateError) {
    console.error("BRAND DEPENDENCY CHECK ERROR", categoryError?.message ?? templateError?.message);
    redirectToBrands("Brand dependencies could not be checked.", { status: "archive" });
  }

  if ((categoryCount ?? 0) > 0 || (templateCount ?? 0) > 0) {
    redirectToBrands("This brand has categories or product templates. Keep it archived.", {
      status: "archive",
    });
  }

  const { error } = await supabase.from("brands").delete().eq("id", id);

  if (error) {
    console.error("BRAND PERMANENT DELETE ERROR", error.message);
    redirectToBrands("Brand could not be permanently deleted.", { status: "archive" });
  }

  revalidatePath("/products/brands");
  redirectToBrands("Brand permanently deleted.", { status: "archive" });
}

export async function createCategory(formData: FormData) {
  const { user } = await requireProductLibraryManager();
  const brandId = textValue(formData, "brand_id");
  const parentId = optionalTextValue(formData, "parent_id");
  const name = textValue(formData, "name");

  if (!brandId || !name) {
    redirect(brandCategoryRedirect(formData, "Category brand and name are required."));
  }

  const supabase = await createClient();
  const { error } = await supabase.from("product_categories").insert({
    brand_id: brandId,
    parent_id: parentId,
    name,
    code: optionalTextValue(formData, "code"),
    description: optionalTextValue(formData, "description"),
    is_active: boolValue(formData, "is_active"),
    sort_order: numberValue(formData, "sort_order"),
    created_by: user.id,
  });

  if (error) {
    console.error("CATEGORY CREATE ERROR", error.message);
    redirect(brandCategoryRedirect(formData, "Category could not be created."));
  }

  revalidatePath("/products/brands");
  redirect(brandCategoryRedirect(formData, "Category created."));
}

const HERO_TEMPLATE_COLUMNS = `id,brand_id,template_name,main_category_id,sub_category_id,is_active,lifecycle_status,default_image_url,reference_image_url,image_settings,${PROPOSED_IMAGE_SLOTS.join(",")}`;

type HeroExtraSub = { id: string; parent_id: string | null };

/** Extra subs of one template (id + parent main). Failure-tolerant: returns [] if the table is not there yet. */
async function readTemplateExtraSubs(supabase: Awaited<ReturnType<typeof createClient>>, templateId: string): Promise<HeroExtraSub[]> {
  const { data: rows, error } = await supabase
    .from("product_template_sub_categories")
    .select("sub_category_id")
    .eq("product_template_id", templateId);
  if (error || !rows?.length) return [];
  const { data: subs } = await supabase
    .from("product_categories")
    .select("id,parent_id")
    .in("id", rows.map((row) => row.sub_category_id as string));
  return (subs ?? []) as HeroExtraSub[];
}

/** Set or remove the hero image link of a category. User-session client; RLS still applies. */
export async function setCategoryHeroImage(formData: FormData) {
  const auth = await requireProductLibraryManager();
  const role = auth.profile?.role;
  const categoryId = textValue(formData, "category_id");
  const remove = textValue(formData, "remove") === "1";

  if (!canSetCategoryHero(role)) redirectWithMessage("You do not have permission to set a category hero image.");
  if (!categoryId) redirectWithMessage("Category id is required.");

  const supabase = await createClient();
  let link: { hero_template_id: string | null; hero_image_slot: string | null } = { hero_template_id: null, hero_image_slot: null };

  if (!remove) {
    const templateId = textValue(formData, "template_id");
    const slot = textValue(formData, "slot");
    const { data: category } = await supabase
      .from("product_categories")
      .select("id,brand_id,parent_id")
      .eq("id", categoryId)
      .maybeSingle();
    const { data: template } = templateId
      ? await supabase.from("product_templates").select(HERO_TEMPLATE_COLUMNS).eq("id", templateId).maybeSingle()
      : { data: null };
    const extraSubs = template ? await readTemplateExtraSubs(supabase, templateId) : [];
    const check = validateHeroSelection({
      role,
      category: category as { id: string; brand_id: string; parent_id: string | null } | null,
      template: template as unknown as HeroTemplate | null,
      slot,
      extraSubs,
    });
    if (!check.ok) redirectWithMessage(check.message);
    link = { hero_template_id: templateId, hero_image_slot: slot };
  }

  const { error } = await supabase.from("product_categories").update(link).eq("id", categoryId);
  if (error) {
    console.error("CATEGORY HERO SAVE ERROR", error.message);
    redirectWithMessage("Hero image could not be saved.");
  }

  revalidatePath("/products/brands");
  revalidatePath("/products/templates");
  redirectWithMessage(remove ? "Hero image removed." : "Hero image saved.");
}

export type CategoryHeroCandidate = { templateId: string; templateName: string; slot: string; label: string; path: string };

/** Reference images of the active templates in a category. Called only when the panel is opened. */
export async function loadCategoryHeroCandidates(categoryId: string): Promise<{ items: CategoryHeroCandidate[]; error?: string }> {
  const auth = await requireProductLibraryManager();
  if (!canSetCategoryHero(auth.profile?.role)) return { items: [], error: "You do not have permission." };
  if (!/^[0-9a-f-]{36}$/i.test(categoryId)) return { items: [], error: "Category was not found." };

  const supabase = await createClient();
  const { data: category } = await supabase
    .from("product_categories")
    .select("id,brand_id,parent_id")
    .eq("id", categoryId)
    .maybeSingle();
  if (!category) return { items: [], error: "Category was not found." };

  // Subs whose extras count for this category: itself (sub) or all its subs (main).
  let subIds = [category.id as string];
  if (!category.parent_id) {
    const { data: subs } = await supabase.from("product_categories").select("id").eq("parent_id", category.id);
    subIds = (subs ?? []).map((sub) => sub.id as string);
  }
  const { data: extraRows } = subIds.length
    ? await supabase.from("product_template_sub_categories").select("product_template_id").in("sub_category_id", subIds)
    : { data: [] as Array<{ product_template_id: string }> };
  const extraTemplateIds = [...new Set((extraRows ?? []).map((row) => row.product_template_id as string))];

  const primaryColumn = category.parent_id ? "sub_category_id" : "main_category_id";
  const filter = [`${primaryColumn}.eq.${category.id}`, ...(extraTemplateIds.length ? [`id.in.(${extraTemplateIds.join(",")})`] : [])].join(",");
  const { data: templates, error } = await supabase
    .from("product_templates")
    .select(HERO_TEMPLATE_COLUMNS)
    .eq("brand_id", category.brand_id)
    .eq("is_active", true)
    .eq("lifecycle_status", "active")
    .or(filter)
    .order("template_name", { ascending: true })
    .limit(60);
  if (error) {
    console.error("CATEGORY HERO CANDIDATES ERROR", error.message);
    return { items: [], error: "Images could not be loaded." };
  }

  const items: CategoryHeroCandidate[] = [];
  for (const template of (templates ?? []) as unknown as Array<HeroTemplate & { template_name: string }>) {
    for (const candidate of heroCandidates(template)) {
      items.push({ templateId: template.id, templateName: template.template_name, ...candidate });
    }
  }
  return { items };
}

export async function updateCategory(formData: FormData) {
  await requireProductLibraryManager();
  const id = textValue(formData, "id");
  const brandId = textValue(formData, "brand_id");
  const parentId = optionalTextValue(formData, "parent_id");
  const name = textValue(formData, "name");

  if (!id || !brandId || !name) {
    redirect(brandCategoryRedirect(formData, "Category id, brand, and name are required."));
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("product_categories")
    .update({
      brand_id: brandId,
      parent_id: parentId,
      name,
      code: optionalTextValue(formData, "code"),
      description: optionalTextValue(formData, "description"),
      is_active: boolValue(formData, "is_active"),
      sort_order: numberValue(formData, "sort_order"),
    })
    .eq("id", id);

  if (error) {
    console.error("CATEGORY UPDATE ERROR", error.message);
    redirect(brandCategoryRedirect(formData, "Category could not be updated."));
  }

  revalidatePath("/products/brands");
  redirect(brandCategoryRedirect(formData, "Category updated."));
}

export async function archiveCategory(formData: FormData) {
  await requireProductLibraryManager();
  const id = textValue(formData, "id");

  if (!id) redirect(brandCategoryRedirect(formData, "Category id is required."));

  const supabase = await createClient();
  const { error } = await supabase
    .from("product_categories")
    .update({ is_active: false })
    .eq("id", id);

  if (error) {
    console.error("CATEGORY ARCHIVE ERROR", error.message);
    redirect(brandCategoryRedirect(formData, "Category could not be moved to Archive."));
  }

  revalidatePath("/products/brands");
  redirect(brandCategoryRedirect(formData, "Category moved to Archive."));
}

export async function restoreCategory(formData: FormData) {
  await requireProductLibraryManager();
  const id = textValue(formData, "id");

  if (!id) redirect(brandCategoryRedirect(formData, "Category id is required.", true));

  const supabase = await createClient();
  const { data: category, error: readError } = await supabase
    .from("product_categories")
    .select("brand_id,parent_id")
    .eq("id", id)
    .single<{ brand_id: string; parent_id: string | null }>();

  if (readError || !category) {
    console.error("CATEGORY RESTORE READ ERROR", readError?.message);
    redirect(brandCategoryRedirect(formData, "Category could not be loaded.", true));
  }

  const { data: brand } = await supabase
    .from("brands")
    .select("is_active")
    .eq("id", category.brand_id)
    .single<{ is_active: boolean }>();

  if (!brand?.is_active) {
    redirect(brandCategoryRedirect(formData, "Restore the parent brand/category first.", true));
  }

  if (category.parent_id) {
    const { data: parent } = await supabase
      .from("product_categories")
      .select("is_active")
      .eq("id", category.parent_id)
      .single<{ is_active: boolean }>();

    if (!parent?.is_active) {
      redirect(brandCategoryRedirect(formData, "Restore the parent brand/category first.", true));
    }
  }

  const { error } = await supabase
    .from("product_categories")
    .update({ is_active: true })
    .eq("id", id);

  if (error) {
    console.error("CATEGORY RESTORE ERROR", error.message);
    redirect(brandCategoryRedirect(formData, "Category could not be restored.", true));
  }

  revalidatePath("/products/brands");
  redirect(brandCategoryRedirect(formData, "Category restored.", true));
}

export async function permanentlyDeleteCategory(formData: FormData) {
  await requireProductLibraryManager();
  const id = textValue(formData, "id");

  if (!id) redirect(brandCategoryRedirect(formData, "Category id is required.", true));

  const supabase = await createClient();
  const { count: childCount, error: childError } = await supabase
    .from("product_categories")
    .select("id", { count: "exact", head: true })
    .eq("parent_id", id);
  const { count: templateCount, error: templateError } = await supabase
    .from("product_templates")
    .select("id", { count: "exact", head: true })
    .or(`main_category_id.eq.${id},sub_category_id.eq.${id}`);

  // Extra sub categories of templates also count as use. If that table is not available the check fails safe.
  const { count: extraSubCount, error: extraSubError } = await supabase
    .from("product_template_sub_categories")
    .select("id", { count: "exact", head: true })
    .eq("sub_category_id", id);

  if (childError || templateError || extraSubError) {
    console.error("CATEGORY DEPENDENCY CHECK ERROR", childError?.message ?? templateError?.message ?? extraSubError?.message);
    redirect(brandCategoryRedirect(formData, "Category dependencies could not be checked.", true));
  }

  if ((childCount ?? 0) > 0 || (templateCount ?? 0) > 0 || (extraSubCount ?? 0) > 0) {
    redirect(brandCategoryRedirect(formData, "This category has subcategories or product templates. Keep it archived.", true));
  }

  const { error } = await supabase.from("product_categories").delete().eq("id", id);

  if (error) {
    console.error("CATEGORY PERMANENT DELETE ERROR", error.message);
    redirect(brandCategoryRedirect(formData, "Category could not be permanently deleted.", true));
  }

  revalidatePath("/products/brands");
  redirect(brandCategoryRedirect(formData, "Category permanently deleted.", true));
}
