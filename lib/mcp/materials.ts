import type { SupabaseClient } from "@supabase/supabase-js";
import { materialDisplayCategory, materialDisplayCategoryLabel } from "../products/material-classification";
import { materialGroupVisibilityChoices, materialGroupVisibilityGroupsByKind } from "../products/material-group-visibility-choices";
import { materialGroupLinkClash, materialGroupVisibilityLabels, normalizeMaterialGroupVisibilityTargets, type MaterialGroupVisibilityTargetKind } from "../products/material-group-visibility";
import { unwrap } from "./format";

/**
 * Claude and the Brand Material Library. A product may only use materials of its own brand.
 * New materials are saved as a draft the person checks and adds in the app (saved as confirmed); a material group is linked to a product
 * by Claude only after a preview in chat and the person's yes there (system owner and admin managers), logged and undoable.
 */
export const MATERIAL_BATCH_MAX = 300;
/** The person checked the swatches on the draft page before pressing Add to library, so these materials need no second review. */
export const MATERIAL_DRAFT_REVIEW_STATUS = "confirmed";
const KEY = /^[a-z0-9][a-z0-9-]{0,59}$/;

type GroupRow = { id: string; brand_id: string; group_name: string; description: string | null; is_active: boolean };
type MaterialRow = { id: string; material_code: string | null; material_name: string; material_category: string | null; material_collection: string | null; is_active: boolean };

export type MaterialBatchItem = { key: string; code?: string; name: string; grade?: string; collection?: string; colour?: string; description?: string };
export type MaterialBatchPayload = { brand_id: string; group_id?: string; new_group_name?: string; materials: MaterialBatchItem[]; skipped?: Array<{ key: string; name: string; reason: string }>; /** Existing materials of the group whose swatch Claude replaces (apply_material_swatches); their images use row_id @swatch-<id>. */ swatch_material_ids?: string[] };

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
export async function saveMaterialBatchDraft(client: SupabaseClient, args: { brand_id: string; group_id?: string; new_group_name?: string; materials: MaterialBatchItem[]; draft_id?: string; swatch_material_ids?: string[] }) {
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
  const swatchIds = [...new Set(args.swatch_material_ids ?? [])];
  if (swatchIds.length && !group) return { saved: false as const, reason: "Swatches can only be replaced for materials of an existing group: give group_id." };
  if (swatchIds.length > MATERIAL_BATCH_MAX) return { saved: false as const, reason: `At most ${MATERIAL_BATCH_MAX} swatches in one draft.` };
  if ((!args.materials.length && !swatchIds.length) || args.materials.length > MATERIAL_BATCH_MAX) return { saved: false as const, reason: `Give 1 to ${MATERIAL_BATCH_MAX} materials, or swatch_material_ids.` };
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
  if (swatchIds.some((id) => !existing.some((row) => row.id === id))) return { saved: false as const, reason: `Every swatch_material_ids entry must be a material of ${group?.group_name ?? "this group"} (list_material_groups / find_finishes).` };
  if (!materials.length && !swatchIds.length) return { saved: false as const, reason: "Every material is already in the library, so nothing was saved.", skipped };
  const payload: MaterialBatchPayload = { brand_id: brand.id, ...(group ? { group_id: group.id } : { new_group_name: args.new_group_name!.trim().slice(0, 120) }), materials, ...(skipped.length ? { skipped } : {}), ...(swatchIds.length ? { swatch_material_ids: swatchIds } : {}) };
  const title = `${brand.name} · ${group?.group_name ?? payload.new_group_name} · ${materials.length ? `${materials.length} material${materials.length === 1 ? "" : "s"}` : ""}${materials.length && swatchIds.length ? " + " : ""}${swatchIds.length ? `${swatchIds.length} swatch${swatchIds.length === 1 ? "" : "es"}` : ""}`.slice(0, 200);
  const { data, error } = await client.rpc("mcp_save_draft", {
    p_kind: "material_batch", p_title: title, p_payload: payload,
    p_check_report: { materials: materials.length, skipped: skipped.length, new_group: !group, swatches: swatchIds.length },
    p_brand_id: brand.id, p_focus: null, p_draft_id: args.draft_id ?? null,
    // mcp_drafts.target_record_id points at product_templates, so a group id can't go there. The group is in payload.group_id.
    p_target_record_id: null,
  });
  if (error || typeof data !== "string") throw new Error(error?.message && /^Draft not found/.test(error.message) ? error.message : "Could not save the materials draft.");
  return {
    saved: true as const,
    draft_id: data,
    materials: materials.length,
    ...(skipped.length ? { skipped } : {}),
    ...(swatchIds.length ? { swatches_to_replace: swatchIds.length, swatch_step: "Upload one square swatch per material with row_id @swatch-<material id> (get_draft_image_upload_links or attach_draft_image), then preview_material_swatches and, after the person's yes, apply_material_swatches." } : {}),
    ...(materials.length ? { open_link: materialDraftLink(data) } : {}),
    next_step: !materials.length ? "Upload the swatches (row_id @swatch-<material id>), then call preview_material_swatches with this draft_id." : "Upload a cropped swatch for each material with get_draft_image_upload_links (row_id = the material's key, one square image each), or attach_draft_image. Then give the person open_link: they check the swatches and press Add to library; the materials are added as confirmed. Nothing is in the library before that.",
  };
}

/** "Shows only for": a variant group (or one row), or an accessory group (or one accessory), as find_finishes reports it. */
export type ShowsOnlyFor = { variant_kind: MaterialGroupVisibilityTargetKind; group_id: string; row_id?: string };
type LinkArgs = { template_id: string; group_id: string; selection: "whole_group" | "grades" | "finishes"; grades?: string[]; material_ids?: string[]; label?: string; required?: boolean; show_in_specification?: boolean; show_in_quotation?: boolean; shows_only_for?: ShowsOnlyFor[] };
type TemplateRow = { id: string; template_name: string; brand_id: string | null; is_active: boolean; variant_pricing: unknown; category_pricing: unknown; desking_size_pricing: unknown; accessory_pricing: unknown };
type LinkRow = { id: string; product_template_id: string; material_group_id: string; label_override: string | null; selection_mode: string; is_required: boolean; show_in_specification: boolean; show_in_quotation: boolean; visible_for_targets: unknown; is_active: boolean; updated_at: string };
const LINK_COLUMNS = "id,product_template_id,material_group_id,label_override,selection_mode,is_required,show_in_specification,show_in_quotation,visible_for_targets,is_active,updated_at";

async function activeTemplate(client: SupabaseClient, templateId: string): Promise<TemplateRow & { brand_id: string }> {
  const template = unwrap(await client.from("product_templates").select("id,template_name,brand_id,is_active,variant_pricing,category_pricing,desking_size_pricing,accessory_pricing").eq("id", templateId).maybeSingle(), "the product") as TemplateRow | null;
  if (!template || !template.is_active || !template.brand_id) throw new Error("No active product with a brand and that id is visible to you.");
  return template as TemplateRow & { brand_id: string };
}

/** Checks shows_only_for against the product's own variant and accessory groups; returns the stored targets and their names. */
function visibilityTargets(template: TemplateRow, showsOnlyFor: ShowsOnlyFor[] | undefined) {
  const choices = materialGroupVisibilityChoices(template);
  const targets = normalizeMaterialGroupVisibilityTargets((showsOnlyFor ?? []).map((entry) => ({ kind: entry.variant_kind, group_id: entry.group_id, ...(entry.row_id ? { row_id: entry.row_id } : {}) })));
  for (const target of targets) {
    const choice = choices.find((entry) => entry.kind === target.kind && entry.groupId === target.group_id);
    if (!choice) throw new Error(`${target.kind} group ${target.group_id} is not a variant or accessory group of this product. Use the ids from get_product_template.`);
    if (target.row_id && !choice.rows.some((row) => row.id === target.row_id)) throw new Error(`Row ${target.row_id} is not in ${choice.groupName}. Use the row ids from get_product_template.`);
  }
  const names = materialGroupVisibilityLabels(targets, materialGroupVisibilityGroupsByKind(choices));
  return { targets, names };
}

function choicesAvailable(template: TemplateRow) {
  return materialGroupVisibilityChoices(template).map((choice) => ({ variant_kind: choice.kind, group_id: choice.groupId, name: choice.groupName, rows: choice.rows.slice(0, 40).map((row) => ({ row_id: row.id, name: row.name })) }));
}

async function sameGroupLinks(client: SupabaseClient, templateId: string, groupId: string): Promise<LinkRow[]> {
  return (unwrap(await client.from("product_template_material_groups").select(LINK_COLUMNS).eq("product_template_id", templateId).eq("material_group_id", groupId).eq("is_active", true), "the product's links") ?? []) as LinkRow[];
}

/** The finishes a selection covers (same brand and group only). */
async function chooseFinishes(client: SupabaseClient, brandId: string, groupId: string, args: { selection: "whole_group" | "grades" | "finishes"; grades?: string[]; material_ids?: string[] }) {
  const rows = (unwrap(await client.from("brand_materials").select("id,material_code,material_name,material_category,material_collection,is_active").eq("material_group_id", groupId).eq("brand_id", brandId).eq("is_active", true).limit(5000), "materials") ?? []) as MaterialRow[];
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
  return { mode, chosen, total: rows.length };
}

const finishesText = (mode: string, chosen: MaterialRow[], total: number) => mode === "full_group" ? `the whole group (${total} finishes, and future ones)` : `${chosen.length} of ${total} finishes`;
const sampleOf = (rows: MaterialRow[]) => rows.slice(0, 16).map((row) => [row.material_code, row.material_name].filter(Boolean).join(" "));

/** What a link would do: same brand check, the finishes it covers, its label and variants, and the group's other links. */
async function planLink(client: SupabaseClient, args: LinkArgs) {
  const template = await activeTemplate(client, args.template_id);
  const group = unwrap(await client.from("brand_material_groups").select("id,brand_id,group_name,description,is_active").eq("id", args.group_id).maybeSingle(), "the material group") as GroupRow | null;
  if (!group || !group.is_active) throw new Error("That material group is unavailable. Use list_material_groups.");
  if (group.brand_id !== template.brand_id) throw new Error("That material group belongs to another brand. A product can only use materials of its own brand.");
  const { targets, names } = visibilityTargets(template, args.shows_only_for);
  const others = await sameGroupLinks(client, template.id, group.id);
  const clash = materialGroupLinkClash(others, { material_group_id: group.id, label: args.label, visible_for_targets: targets });
  if (clash) throw new Error(`${clash} Other links of ${group.group_name}: ${others.map((link) => link.label_override?.trim() || "(no label)").join(", ")}. To change one, use preview_material_link_change.`);
  const { mode, chosen, total } = await chooseFinishes(client, template.brand_id, group.id, args);
  return { template, group, mode, chosen, total, targets, names, others };
}

export async function previewMaterialLink(client: SupabaseClient, args: LinkArgs) {
  const plan = await planLink(client, args);
  return {
    product: plan.template.template_name,
    group: plan.group.group_name,
    label: args.label?.trim() || plan.group.group_name,
    links: finishesText(plan.mode, plan.chosen, plan.total),
    grades: [...new Set(plan.chosen.map((row) => materialDisplayCategory(row) || "Uncategorized"))].slice(0, 30),
    sample: sampleOf(plan.chosen),
    shows_for: plan.names.length ? plan.names : "every variant",
    required: args.required ?? false,
    shown_in_specification: args.show_in_specification ?? true,
    shown_in_quotation: args.show_in_quotation ?? false,
    shows_only_for_choices: choicesAvailable(plan.template),
    ...(plan.others.length ? { other_links_of_this_group: plan.others.map((link) => ({ link_id: link.id, label: link.label_override?.trim() || plan.group.group_name })) } : {}),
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
    p_visible_for_targets: plan.targets,
  });
  if (error) throw new Error(error.message);
  const result = data as { change_id: string; link_id: string; items: number };
  return { linked: true, product: plan.template.template_name, group: plan.group.group_name, label: args.label?.trim() || plan.group.group_name, link_id: result.link_id, finishes: plan.mode === "full_group" ? plan.total : result.items, shows_for: plan.names.length ? plan.names : "every variant", change_id: result.change_id, note: "Logged; undo_claude_change with this change_id switches the link off again." };
}

type ChangeArgs = {
  link_id: string; label?: string; selection?: "whole_group" | "grades" | "finishes"; grades?: string[]; material_ids?: string[];
  shows_only_for?: ShowsOnlyFor[]; required?: boolean; show_in_specification?: boolean; show_in_quotation?: boolean; switch_off?: boolean;
};

async function linkFinishes(client: SupabaseClient, link: LinkRow, brandId: string) {
  if (link.selection_mode === "full_group") {
    const rows = (unwrap(await client.from("brand_materials").select("id,material_code,material_name,material_category,material_collection,is_active").eq("material_group_id", link.material_group_id).eq("brand_id", brandId).eq("is_active", true).limit(5000), "materials") ?? []) as MaterialRow[];
    return { text: finishesText("full_group", rows, rows.length), sample: sampleOf(rows) };
  }
  const items = (unwrap(await client.from("product_template_material_group_items").select("brand_material_id,sort_order").eq("product_template_material_group_id", link.id).eq("is_active", true).order("sort_order"), "linked finishes") ?? []) as Array<{ brand_material_id: string }>;
  const rows = items.length ? (unwrap(await client.from("brand_materials").select("id,material_code,material_name,material_category,material_collection,is_active").in("id", items.map((item) => item.brand_material_id)), "materials") ?? []) as MaterialRow[] : [];
  return { text: `${rows.length} chosen finishes`, sample: sampleOf(rows) };
}

/** What a change to one existing link would do: current and new label, finishes, variants and options. */
async function planChange(client: SupabaseClient, args: ChangeArgs) {
  const link = unwrap(await client.from("product_template_material_groups").select(LINK_COLUMNS).eq("id", args.link_id).maybeSingle(), "the material link") as LinkRow | null;
  if (!link || !link.is_active) throw new Error("No active material link with that link_id is visible to you. Use get_product_template or find_finishes for the link_id.");
  const template = await activeTemplate(client, link.product_template_id);
  const group = unwrap(await client.from("brand_material_groups").select("id,brand_id,group_name,description,is_active").eq("id", link.material_group_id).maybeSingle(), "the material group") as GroupRow | null;
  if (!group || group.brand_id !== template.brand_id) throw new Error("This link's material group is not of the product's own brand, so Claude can't change it. Change it in Product Setup.");
  const choices = materialGroupVisibilityGroupsByKind(materialGroupVisibilityChoices(template));
  const currentNames = materialGroupVisibilityLabels(link.visible_for_targets, choices);
  const nextVisibility = args.shows_only_for ? visibilityTargets(template, args.shows_only_for) : { targets: normalizeMaterialGroupVisibilityTargets(link.visible_for_targets), names: currentNames };
  const nextLabel = args.label === undefined ? link.label_override : args.label.trim() || null;
  if (!args.switch_off) {
    const clash = materialGroupLinkClash(await sameGroupLinks(client, template.id, group.id), { id: link.id, material_group_id: group.id, label: nextLabel, visible_for_targets: nextVisibility.targets });
    if (clash) throw new Error(clash);
  }
  const nextFinishes = args.selection ? await chooseFinishes(client, template.brand_id, group.id, { selection: args.selection, grades: args.grades, material_ids: args.material_ids }) : null;
  const current = await linkFinishes(client, link, template.brand_id);
  const unchanged = !args.switch_off && !nextFinishes && args.label === undefined && !args.shows_only_for && args.required === undefined && args.show_in_specification === undefined && args.show_in_quotation === undefined;
  if (unchanged) throw new Error("Nothing to change. Give a new label, selection, shows_only_for, an option, or switch_off true.");
  return { link, template, group, nextLabel, nextVisibility, nextFinishes, current, currentNames };
}

export async function previewMaterialLinkChange(client: SupabaseClient, args: ChangeArgs) {
  const plan = await planChange(client, args);
  const label = (value: string | null) => value?.trim() || plan.group.group_name;
  return {
    product: plan.template.template_name,
    group: plan.group.group_name,
    link_id: plan.link.id,
    version: plan.link.updated_at,
    now: {
      label: label(plan.link.label_override), finishes: plan.current.text, sample: plan.current.sample,
      shows_for: plan.currentNames.length ? plan.currentNames : "every variant",
      required: plan.link.is_required, shown_in_specification: plan.link.show_in_specification, shown_in_quotation: plan.link.show_in_quotation,
    },
    after: args.switch_off
      ? { switched_off: true, note: "The link is switched off, not deleted; its finishes are no longer offered for new lines of this product." }
      : {
          label: label(plan.nextLabel),
          finishes: plan.nextFinishes ? finishesText(plan.nextFinishes.mode, plan.nextFinishes.chosen, plan.nextFinishes.total) : plan.current.text,
          sample: plan.nextFinishes ? sampleOf(plan.nextFinishes.chosen) : plan.current.sample,
          shows_for: plan.nextVisibility.names.length ? plan.nextVisibility.names : "every variant",
          required: args.required ?? plan.link.is_required, shown_in_specification: args.show_in_specification ?? plan.link.show_in_specification, shown_in_quotation: args.show_in_quotation ?? plan.link.show_in_quotation,
        },
    shows_only_for_choices: choicesAvailable(plan.template),
    quotations: "Quotation lines already saved keep the finishes they have; only new picks follow this change.",
    next_step: "Show this to the person. Only after their yes in the chat, call apply_material_link_change with the same arguments, version and confirmed true.",
  };
}

export async function applyMaterialLinkChange(client: SupabaseClient, args: ChangeArgs & { version: string; confirmed: boolean }) {
  if (args.confirmed !== true) throw new Error("Show preview_material_link_change to the person and call again with confirmed true only after their yes in the chat.");
  const plan = await planChange(client, args);
  if (plan.link.updated_at !== args.version) throw new Error("This link changed after the preview. Run preview_material_link_change again and show it to the person.");
  const { data, error } = await client.rpc("mcp_change_material_link", {
    p_link_id: plan.link.id, p_expected_updated_at: args.version,
    p_label: args.label === undefined ? null : args.label.trim(),
    p_selection_mode: plan.nextFinishes?.mode ?? null,
    p_material_ids: plan.nextFinishes && plan.nextFinishes.mode !== "full_group" ? plan.nextFinishes.chosen.map((row) => row.id) : null,
    p_visible_for_targets: args.shows_only_for ? plan.nextVisibility.targets : null,
    p_required: args.required ?? null, p_show_in_specification: args.show_in_specification ?? null, p_show_in_quotation: args.show_in_quotation ?? null,
    p_active: args.switch_off ? false : null,
  });
  if (error) throw new Error(error.message);
  const result = data as { change_id: string; link_id: string; active: boolean };
  return { changed: true, product: plan.template.template_name, group: plan.group.group_name, link_id: result.link_id, switched_off: !result.active, change_id: result.change_id, note: "Logged; undo_claude_change with this change_id puts the link back as it was. Quotation lines already saved keep their finishes." };
}

