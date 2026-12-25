import type { SupabaseClient } from "@supabase/supabase-js";
import { materialDisplayCategory, materialDisplayCategoryLabel } from "../products/material-classification";
import { unwrap } from "./format";

/**
 * Claude and the Brand Material Library. A product may only use materials of its own brand.
 * New materials are saved as a draft the person adds in the app (marked Needs review); a material group is linked to a product
 * by Claude only after a preview in chat and the person's yes there (system owner and admin managers), logged and undoable.
 */
export const MATERIAL_BATCH_MAX = 300;
const KEY = /^[a-z0-9][a-z0-9-]{0,59}$/;

type GroupRow = { id: string; brand_id: string; group_name: string; description: string | null; is_active: boolean };
type MaterialRow = { id: string; material_code: string | null; material_name: string; material_category: string | null; material_collection: string | null; is_active: boolean };

export type MaterialBatchItem = { key: string; code?: string; name: string; grade?: string; collection?: string; colour?: string; description?: string };
export type MaterialBatchPayload = { brand_id: string; group_id?: string; new_group_name?: string; materials: MaterialBatchItem[]; skipped?: Array<{ key: string; name: string; reason: string }> };

export function materialDraftLink(draftId: string): string {
  return `https://erp.noaoffices.com/products/materials/claude/${draftId}`;
}

export function parseMaterialBatchPayload(value: unknown): MaterialBatchPayload | null {
  if (!value || typeof value !== "object") return null;
  const payload = value as Partial<MaterialBatchPayload>;
  if (typeof payload.brand_id !== "string" || !Array.isArray(payload.materials)) return null;
  if (!payload.group_id && !payload.new_group_name) return null;
  return payload.materials.every((item) => item && typeof item.key === "string" && typeof item.name === "string") ? payload as MaterialBatchPayload : null;
}

/** Same code (or, without a code, same name) as an active material of the group: it is already in the library. */
export function duplicateOf(item: MaterialBatchItem, existing: MaterialRow[]): MaterialRow | null {
  const code = item.code?.trim().toLowerCase();
  const name = item.name.trim().toLowerCase();
  return existing.find((row) => row.is_active && (code ? (row.material_code ?? "").trim().toLowerCase() === code : row.material_name.trim().toLowerCase() === name)) ?? null;
}

/** list_material_groups: the material groups of a brand (or of a product's brand), with finish counts and grades. */
export async function listMaterialGroups(client: SupabaseClient, args: { brand_id?: string; template_id?: string }) {
  let brandId = args.brand_id ?? null;
  if (args.template_id) {
    const template = unwrap(await client.from("product_templates").select("brand_id").eq("id", args.template_id).maybeSingle(), "the product") as { brand_id: string | null } | null;
    if (!template?.brand_id) throw new Error("No product with a brand and that id is visible to you.");
    if (brandId && brandId !== template.brand_id) throw new Error("That product belongs to another brand. A product can only use materials of its own brand.");
    brandId = template.brand_id;
  }
  if (!brandId) throw new Error("Give brand_id or template_id.");
  const groups = (unwrap(await client.from("brand_material_groups").select("id,brand_id,group_name,description,is_active").eq("brand_id", brandId).eq("is_active", true).order("sort_order"), "material groups") ?? []) as GroupRow[];
  const result = await Promise.all(groups.map(async (group) => {
    const rows = (unwrap(await client.from("brand_materials").select("id,material_code,material_name,material_category,material_collection,is_active").eq("material_group_id", group.id).eq("is_active", true).limit(2000), "materials") ?? []) as MaterialRow[];
    const grades = [...new Set(rows.map((row) => materialDisplayCategoryLabel(row)))].slice(0, 40);
    return { group_id: group.id, name: group.group_name, finishes: rows.length, grades };
  }));
  return { brand_id: brandId, groups: result };
}

/** save_material_batch_draft: new materials for ONE group of ONE brand, as a draft the person adds in the app. */
export async function saveMaterialBatchDraft(client: SupabaseClient, args: { brand_id: string; group_id?: string; new_group_name?: string; materials: MaterialBatchItem[]; draft_id?: string }) {
  if (Boolean(args.group_id) === Boolean(args.new_group_name?.trim())) return { saved: false as const, reason: "Give either group_id (an existing group of this brand) or new_group_name, not both." };
  const brand = unwrap(await client.from("brands").select("id,name").eq("id", args.brand_id).maybeSingle(), "the brand") as { id: string; name: string } | null;
  if (!brand) return { saved: false as const, reason: "No brand with that id is visible to you. Use list_brands." };
  let group: GroupRow | null = null;
  if (args.group_id) {
    group = unwrap(await client.from("brand_material_groups").select("id,brand_id,group_name,description,is_active").eq("id", args.group_id).maybeSingle(), "the material group") as GroupRow | null;
    if (!group || !group.is_active) return { saved: false as const, reason: "That material group is unavailable. Use list_material_groups." };
    if (group.brand_id !== brand.id) return { saved: false as const, reason: "That material group belongs to another brand. Materials never cross brands." };
  } else {
    const { data } = await client.from("brand_material_groups").select("id,group_name").eq("brand_id", brand.id).ilike("group_name", args.new_group_name!.trim()).limit(1);
    if (data?.length) return { saved: false as const, reason: `${brand.name} already has a group named ${(data[0] as { group_name: string }).group_name}. Use its group_id ${(data[0] as { id: string }).id}.` };
  }
  if (!args.materials.length || args.materials.length > MATERIAL_BATCH_MAX) return { saved: false as const, reason: `Give 1 to ${MATERIAL_BATCH_MAX} materials.` };
  const keys = new Set<string>();
  for (const item of args.materials) {
    if (!KEY.test(item.key) || keys.has(item.key)) return { saved: false as const, reason: `Each material needs its own key of lowercase letters, digits and dashes (bad or repeated: ${item.key}).` };
    keys.add(item.key);
  }
  const existing = group ? (unwrap(await client.from("brand_materials").select("id,material_code,material_name,material_category,material_collection,is_active").eq("material_group_id", group.id).limit(5000), "materials") ?? []) as MaterialRow[] : [];
  const skipped: NonNullable<MaterialBatchPayload["skipped"]> = [];
  const materials: MaterialBatchItem[] = [];
  const clean = (value: string | undefined, max: number) => value?.trim() ? value.trim().slice(0, max) : undefined;
  for (const item of args.materials) {
    const duplicate = duplicateOf(item, existing) ?? duplicateOf(item, materials.map((row) => ({ id: row.key, material_code: row.code ?? null, material_name: row.name, material_category: null, material_collection: null, is_active: true })));
    if (duplicate) { skipped.push({ key: item.key, name: item.name, reason: `Already in ${group?.group_name ?? "this list"}${duplicate.material_code ? ` as ${duplicate.material_code}` : ""}.` }); continue; }
    materials.push({ key: item.key, code: clean(item.code, 60), name: item.name.trim().slice(0, 200), grade: clean(item.grade, 60), collection: clean(item.collection, 120), colour: clean(item.colour, 60), description: clean(item.description, 500) });
  }
  if (!materials.length) return { saved: false as const, reason: "Every material is already in the library, so nothing was saved.", skipped };
  const payload: MaterialBatchPayload = { brand_id: brand.id, ...(group ? { group_id: group.id } : { new_group_name: args.new_group_name!.trim().slice(0, 120) }), materials, ...(skipped.length ? { skipped } : {}) };
  const title = `${brand.name} · ${group?.group_name ?? payload.new_group_name} · ${materials.length} material${materials.length === 1 ? "" : "s"}`.slice(0, 200);
  const { data, error } = await client.rpc("mcp_save_draft", {
    p_kind: "material_batch", p_title: title, p_payload: payload,
    p_check_report: { materials: materials.length, skipped: skipped.length, new_group: !group },
    p_brand_id: brand.id, p_focus: null, p_draft_id: args.draft_id ?? null, p_target_record_id: group?.id ?? null,
  });
  if (error || typeof data !== "string") throw new Error(error?.message && /^Draft not found/.test(error.message) ? error.message : "Could not save the materials draft.");
  return {
    saved: true as const,
    draft_id: data,
    materials: materials.length,
    ...(skipped.length ? { skipped } : {}),
    open_link: materialDraftLink(data),
    next_step: "Upload a cropped swatch for each material with get_draft_image_upload_links (row_id = the material's key, one square image each), or attach_draft_image. Then give the person open_link: they check the swatches and press Add to library; the materials are added marked Needs review. Nothing is in the library before that.",
  };
}

type LinkArgs = { template_id: string; group_id: string; selection: "whole_group" | "grades" | "finishes"; grades?: string[]; material_ids?: string[]; label?: string; required?: boolean; show_in_specification?: boolean; show_in_quotation?: boolean };

/** What a link would do: same brand check, the finishes it covers, and whether the group is already linked. */
async function planLink(client: SupabaseClient, args: LinkArgs) {
  const template = unwrap(await client.from("product_templates").select("id,template_name,brand_id,is_active").eq("id", args.template_id).maybeSingle(), "the product") as { id: string; template_name: string; brand_id: string | null; is_active: boolean } | null;
  if (!template || !template.is_active || !template.brand_id) throw new Error("No active product with a brand and that id is visible to you.");
  const group = unwrap(await client.from("brand_material_groups").select("id,brand_id,group_name,description,is_active").eq("id", args.group_id).maybeSingle(), "the material group") as GroupRow | null;
  if (!group || !group.is_active) throw new Error("That material group is unavailable. Use list_material_groups.");
  if (group.brand_id !== template.brand_id) throw new Error("That material group belongs to another brand. A product can only use materials of its own brand.");
  const { data: existingLink } = await client.from("product_template_material_groups").select("id,is_active").eq("product_template_id", template.id).eq("material_group_id", group.id).maybeSingle();
  if ((existingLink as { is_active?: boolean } | null)?.is_active) throw new Error(`${group.group_name} is already linked to ${template.template_name}. Change it in Product Setup.`);
  const rows = (unwrap(await client.from("brand_materials").select("id,material_code,material_name,material_category,material_collection,is_active").eq("material_group_id", group.id).eq("brand_id", template.brand_id).eq("is_active", true).limit(5000), "materials") ?? []) as MaterialRow[];
  let chosen = rows;
  let mode: "full_group" | "selected_categories" | "selected_items" = "full_group";
  if (args.selection === "grades") {
    const wanted = new Set((args.grades ?? []).map((grade) => grade.trim().toLowerCase()).filter(Boolean));
    if (!wanted.size) throw new Error("Give the grades to link.");
    chosen = rows.filter((row) => wanted.has(materialDisplayCategoryLabel(row).toLowerCase()));
    mode = "selected_categories";
  } else if (args.selection === "finishes") {
    const wanted = new Set(args.material_ids ?? []);
    chosen = rows.filter((row) => wanted.has(row.id));
    if (chosen.length !== wanted.size) throw new Error("Some finishes are not active materials of this group and brand.");
    mode = "selected_items";
  }
  if (!chosen.length) throw new Error("No active finishes match. Check the grades with list_material_groups.");
  return { template, group, mode, chosen, total: rows.length };
}

export async function previewMaterialLink(client: SupabaseClient, args: LinkArgs) {
  const plan = await planLink(client, args);
  return {
    product: plan.template.template_name,
    group: plan.group.group_name,
    links: plan.mode === "full_group" ? `the whole group (${plan.total} finishes, and future ones)` : `${plan.chosen.length} of ${plan.total} finishes`,
    grades: [...new Set(plan.chosen.map((row) => materialDisplayCategory(row) || "Uncategorized"))].slice(0, 30),
    sample: plan.chosen.slice(0, 8).map((row) => [row.material_code, row.material_name].filter(Boolean).join(" ")),
    required: args.required ?? false,
    shown_in_specification: args.show_in_specification ?? true,
    shown_in_quotation: args.show_in_quotation ?? false,
    next_step: "Show this to the person. Only after their yes in the chat, call link_material_group with the same arguments and confirmed true.",
  };
}

export async function linkMaterialGroup(client: SupabaseClient, args: LinkArgs & { confirmed: boolean }) {
  if (args.confirmed !== true) throw new Error("Show preview_material_link to the person and call again with confirmed true only after their yes in the chat.");
  const plan = await planLink(client, args);
  const { data, error } = await client.rpc("mcp_link_material_group", {
    p_template_id: plan.template.id, p_group_id: plan.group.id, p_selection_mode: plan.mode,
    p_material_ids: plan.mode === "full_group" ? [] : plan.chosen.map((row) => row.id),
    p_label: args.label ?? null, p_required: args.required ?? false,
    p_show_in_specification: args.show_in_specification ?? true, p_show_in_quotation: args.show_in_quotation ?? false,
  });
  if (error) throw new Error(error.message);
  const result = data as { change_id: string; link_id: string; items: number };
  return { linked: true, product: plan.template.template_name, group: plan.group.group_name, finishes: plan.mode === "full_group" ? plan.total : result.items, change_id: result.change_id, note: "Logged; undo_claude_change with this change_id switches the link off again." };
}
