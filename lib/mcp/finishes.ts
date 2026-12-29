import type { SupabaseClient } from "@supabase/supabase-js";
import { materialDisplayCategory } from "../products/material-classification";
import { materialGroupVisibilityChoices, materialGroupVisibilityGroupsByKind } from "../products/material-group-visibility-choices";
import { materialGroupVisibilityLabels, normalizeMaterialGroupVisibilityTargets } from "../products/material-group-visibility";
import { searchTerm, unwrap } from "./format";

/**
 * Finishes (fabric, leather, wood, metal swatches) for Claude's quote picks. Read only.
 * A product offers the material groups linked to it in Product Setup; only those materials, and only materials of the
 * product's own brand, can be picked. Nothing here writes.
 */
type LinkRow = { id: string; material_group_id: string; label_override: string | null; is_required: boolean; show_in_specification: boolean; show_in_quotation: boolean; sort_order: number | null; selection_mode: string | null; visible_for_targets?: unknown };
type GroupRow = { id: string; brand_id: string; group_name: string; is_active: boolean };
export type MaterialRow = { id: string; brand_id: string; material_group_id: string; material_code: string | null; material_name: string; material_category: string | null; material_collection: string | null; color_family: string | null; description: string | null; image_url: string | null; is_active: boolean };
export type FinishLink = LinkRow & { group: GroupRow };

const MATERIAL_COLUMNS = "id,brand_id,material_group_id,material_code,material_name,material_category,material_collection,color_family,description,image_url,is_active";

/** "Grade A", "CAT B", "A", "SG 2" -> "a", "b", "a", "sg2": a price grade and a material grade compare this way. */
export function gradeKey(value: string | null | undefined): string {
  return (value ?? "").toLowerCase().replace(/\b(grade|cat|category)\b/g, "").replace(/[^a-z0-9+]+/g, "");
}

/** The material grade only counts when it is one of the product's price columns (fabric and leather grades, not "Melamine"). */
export function gradeMismatch(materialGrade: string | null | undefined, priceColumns: Array<{ id: string; label: string }>, chosenColumn: string | undefined): string | null {
  const grade = gradeKey(materialGrade);
  if (!grade) return null;
  const matching = priceColumns.filter((column) => gradeKey(column.label) === grade || gradeKey(column.id) === grade);
  if (!matching.length || !chosenColumn) return null;
  return matching.some((column) => column.id === chosenColumn || column.label === chosenColumn) ? null : matching[0].label;
}

export function priceColumnsOf(categoryPricing: unknown): Array<{ id: string; label: string }> {
  const seen = new Map<string, string>();
  for (const group of Array.isArray(categoryPricing) ? categoryPricing : []) {
    for (const column of Array.isArray((group as { price_columns?: unknown }).price_columns) ? (group as { price_columns: Array<{ id?: unknown; label?: unknown }> }).price_columns : []) {
      if (typeof column.id === "string") seen.set(column.id, typeof column.label === "string" && column.label.trim() ? column.label.trim() : column.id);
    }
  }
  return [...seen].map(([id, label]) => ({ id, label }));
}

/** The active material-group links of a product whose group belongs to the product's brand. */
export async function productFinishLinks(client: SupabaseClient, templateId: string, brandId: string | null): Promise<FinishLink[]> {
  const links = (unwrap(await client.from("product_template_material_groups")
    .select("id,material_group_id,label_override,is_required,show_in_specification,show_in_quotation,sort_order,selection_mode,visible_for_targets")
    .eq("product_template_id", templateId).eq("is_active", true).order("sort_order"), "finish groups") ?? []) as LinkRow[];
  if (!links.length || !brandId) return [];
  const groups = (unwrap(await client.from("brand_material_groups").select("id,brand_id,group_name,is_active")
    .in("id", links.map((link) => link.material_group_id)), "finish groups") ?? []) as GroupRow[];
  return links.flatMap((link) => {
    const group = groups.find((row) => row.id === link.material_group_id);
    return group && group.is_active && group.brand_id === brandId ? [{ ...link, group }] : [];
  });
}

/**
 * "Show only for these variants" of each link, for Claude: the variant groups (and rows) where the group shows, with names.
 * Links with no setting are left out (they show for every variant). Reads the product's pricing only when needed.
 */
export async function finishVisibilityByLink(client: SupabaseClient, templateId: string, links: readonly FinishLink[]) {
  const limited = links.filter((link) => normalizeMaterialGroupVisibilityTargets(link.visible_for_targets).length);
  const result = new Map<string, Array<{ variant_kind: string; group_id: string; row_id?: string; name: string }>>();
  if (!limited.length) return result;
  const template = unwrap(await client.from("product_templates").select("variant_pricing,category_pricing,desking_size_pricing,accessory_pricing").eq("id", templateId).maybeSingle(), "the product pricing") as { variant_pricing: unknown; category_pricing: unknown; desking_size_pricing: unknown; accessory_pricing: unknown } | null;
  const byKind = materialGroupVisibilityGroupsByKind(materialGroupVisibilityChoices(template ?? {}));
  for (const link of limited) {
    const targets = normalizeMaterialGroupVisibilityTargets(link.visible_for_targets);
    const names = materialGroupVisibilityLabels(targets, byKind);
    result.set(link.id, targets.map((target, index) => ({ variant_kind: target.kind, group_id: target.group_id, ...(target.row_id ? { row_id: target.row_id } : {}), name: names[index] })));
  }
  return result;
}

export const FINISH_VISIBILITY_NOTE = "A finish group with shows_only_for appears only when one of those variant groups (or rows) is chosen, or, for variant_kind accessory, once one of those accessories is picked on the line; otherwise leave it out (the app drops it when the picks are added, and it never reaches the specification). Groups without shows_only_for show for every variant. One material group can appear more than once with different labels (for example Structure and Fronts): pick a finish for each.";

/** Which materials a link allows: the whole group, or only the materials picked for this product. Same brand only. */
export async function allowedMaterials(client: SupabaseClient, link: FinishLink, brandId: string, filter: { ids?: string[]; search?: string; grade?: string; limit?: number } = {}): Promise<MaterialRow[]> {
  let query = client.from("brand_materials").select(MATERIAL_COLUMNS)
    .eq("material_group_id", link.material_group_id).eq("brand_id", brandId).eq("is_active", true);
  if (link.selection_mode && link.selection_mode !== "full_group") {
    const items = (unwrap(await client.from("product_template_material_group_items").select("brand_material_id")
      .eq("product_template_material_group_id", link.id).eq("is_active", true), "finish items") ?? []) as Array<{ brand_material_id: string }>;
    const ids = items.map((item) => item.brand_material_id);
    const wanted = filter.ids ? ids.filter((id) => filter.ids!.includes(id)) : ids;
    if (!wanted.length) return [];
    query = query.in("id", wanted);
  } else if (filter.ids) {
    if (!filter.ids.length) return [];
    query = query.in("id", filter.ids);
  }
  const term = searchTerm(filter.search);
  if (term) query = query.or(`material_name.ilike.%${term}%,material_code.ilike.%${term}%,color_family.ilike.%${term}%,material_collection.ilike.%${term}%`);
  const rows = (unwrap(await query.order("sort_order").order("material_name").limit(filter.ids ? 500 : 1000), "finishes") ?? []) as MaterialRow[];
  const grade = gradeKey(filter.grade);
  const graded = grade ? rows.filter((row) => gradeKey(materialDisplayCategory(row)) === grade) : rows;
  return graded.slice(0, filter.limit ?? graded.length);
}

/** Summary for get_product_template: each finish group with its grades and how many finishes it offers. */
export async function finishGroupsSummary(client: SupabaseClient, templateId: string, brandId: string | null) {
  const links = await productFinishLinks(client, templateId, brandId);
  const visibility = await finishVisibilityByLink(client, templateId, links);
  return Promise.all(links.map(async (link) => {
    const materials = await allowedMaterials(client, link, brandId as string);
    const grades = [...new Set(materials.map((row) => materialDisplayCategory(row)).filter(Boolean))].slice(0, 30);
    const showsOnlyFor = visibility.get(link.id);
    return { link_id: link.id, group: link.label_override?.trim() || link.group.group_name, ...(link.label_override?.trim() ? { material_group: link.group.group_name } : {}), required: link.is_required, finishes: materials.length, grades, shown_in_specification: link.show_in_specification, shown_in_quotation: link.show_in_quotation, ...(showsOnlyFor ? { shows_only_for: showsOnlyFor } : {}) };
  }));
}

/** find_finishes: the finishes a product offers, filtered by group, words or grade. */
export async function findFinishes(client: SupabaseClient, args: { template_id: string; link_id?: string; search?: string; grade?: string; limit?: number }) {
  const template = unwrap(await client.from("product_templates").select("id,template_name,brand_id").eq("id", args.template_id).eq("is_active", true).maybeSingle(), "the product") as { id: string; template_name: string; brand_id: string | null } | null;
  if (!template) throw new Error("No active product with that id is visible to you.");
  const links = (await productFinishLinks(client, template.id, template.brand_id)).filter((link) => !args.link_id || link.id === args.link_id);
  if (!links.length) {
    return { product: template.template_name, groups: [], note: args.link_id ? "That finish group is not linked to this product." : "No finish groups of this product's brand are linked to it in Product Setup, so no finish can be picked. Leave finishes out; the person picks them in the builder." };
  }
  const limit = Math.min(Math.max(args.limit ?? 40, 1), 100);
  const visibility = await finishVisibilityByLink(client, template.id, links);
  const groups = await Promise.all(links.map(async (link) => {
    const materials = await allowedMaterials(client, link, template.brand_id as string, { search: args.search, grade: args.grade });
    const showsOnlyFor = visibility.get(link.id);
    return {
      link_id: link.id,
      group: link.label_override?.trim() || link.group.group_name,
      ...(link.label_override?.trim() ? { material_group: link.group.group_name } : {}),
      required: link.is_required,
      ...(showsOnlyFor ? { shows_only_for: showsOnlyFor } : {}),
      finishes: materials.slice(0, limit).map((row) => ({ material_id: row.id, code: row.material_code, name: row.material_name, grade: materialDisplayCategory(row) || null, colour: row.color_family, swatch: Boolean(row.image_url) })),
      ...(materials.length > limit ? { more: materials.length - limit } : {}),
    };
  }));
  return { product: template.template_name, groups, ...(visibility.size ? { note: FINISH_VISIBILITY_NOTE } : {}) };
}
