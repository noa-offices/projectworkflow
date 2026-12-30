import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { latestMcpDraftImages, MCP_DRAFT_IMAGE_BUCKET, mcpDraftImageFolder } from "../products/mcp-draft-images";

/**
 * Finishing steps in the Product Library through the connector, each after a preview in chat and the person's yes:
 *  - a product's status (Active / Archive / Discontinued), as the template list's Restore, Move to Archive and Mark discontinued;
 *    never a permanent delete.
 *  - a material's swatch picture, replaced from a swatch uploaded to a material draft (@swatch-<material id>); the old file stays.
 * Same roles as Product Setup; the database checks again, logs, and undo_claude_change puts it back.
 */
export const MAX_LIFECYCLE = 50;
export const MAX_SWATCHES = 50;
export type LifecycleStatus = "active" | "archived" | "discontinued";
export const SWATCH_ROW_PREFIX = "@swatch-";

type Template = { id: string; template_name: string; is_active: boolean; lifecycle_status: string | null; updated_at: string };
const statusLabel = (template: Pick<Template, "is_active" | "lifecycle_status">) =>
  template.lifecycle_status === "archived" || template.lifecycle_status === "discontinued" ? template.lifecycle_status : template.is_active ? "active" : "inactive";
const statusWords: Record<string, string> = { active: "Active", archived: "Archive", discontinued: "Discontinued", inactive: "Inactive" };
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);

async function planLifecycle(client: SupabaseClient, args: { changes: Array<{ template_id: string; status: LifecycleStatus }> }) {
  const ids = [...new Set(args.changes.map((item) => item.template_id))];
  const problems: string[] = [];
  if (ids.length !== args.changes.length) problems.push("A product is listed twice.");
  if (!ids.length || ids.length > MAX_LIFECYCLE) problems.push(`Give 1 to ${MAX_LIFECYCLE} products.`);
  const { data, error } = await client.from("product_templates").select("id,template_name,is_active,lifecycle_status,updated_at").in("id", ids);
  if (error) throw new Error("Could not read the products.");
  const byId = new Map(((data ?? []) as Template[]).map((row) => [row.id, row]));
  const { data: links } = await client.from("product_template_linked_families").select("parent_template_id,linked_template_id").eq("is_active", true).or(`parent_template_id.in.(${ids.join(",")}),linked_template_id.in.(${ids.join(",")})`);
  const linkCount = (id: string) => ((links ?? []) as Array<{ parent_template_id: string; linked_template_id: string }>).filter((link) => link.linked_template_id === id || link.parent_template_id === id).length;
  const planned: Array<{ template: Template; status: LifecycleStatus }> = [];
  for (const change of args.changes) {
    const template = byId.get(change.template_id);
    if (!template) { problems.push(`${change.template_id}: product not found.`); continue; }
    if (statusLabel(template) === change.status) { problems.push(`${template.template_name}: already ${statusWords[change.status]}.`); continue; }
    planned.push({ template, status: change.status });
  }
  const token = hash(planned.map((item) => [item.template.id, item.template.updated_at, item.status]).sort());
  return { planned, problems, token, linkCount };
}

export async function previewTemplateLifecycle(client: SupabaseClient, args: { changes: Array<{ template_id: string; status: LifecycleStatus }> }) {
  const { planned, problems, token, linkCount } = await planLifecycle(client, args);
  const ok = !problems.length && planned.length > 0;
  return {
    changes: planned.map((item) => ({
      template_id: item.template.id, product: item.template.template_name, now: statusWords[statusLabel(item.template)], after: statusWords[item.status],
      ...(item.status !== "active" && linkCount(item.template.id) ? { note: `It has ${linkCount(item.template.id)} active product link(s); those links stay, but an archived or discontinued product is no longer offered in new quotations.` } : {}),
    })),
    problems,
    preview_token: ok ? token : null,
    note: "Archive and Discontinued hide the product from new quotations, as in the template list; nothing is deleted and saved quotations keep their lines. Undo puts the old status back.",
    next_step: ok
      ? "Show the person every product with its status now and after, and ask for a clear yes in the chat. Only then call apply_template_lifecycle with the same changes, this preview_token and confirmed true."
      : "Fix the problems (or leave those products out) and preview again. Nothing was saved.",
  };
}

export async function applyTemplateLifecycle(client: SupabaseClient, args: { changes: Array<{ template_id: string; status: LifecycleStatus }>; preview_token: string; confirmed: boolean }) {
  if (args.confirmed !== true) throw new Error("Show the person preview_template_lifecycle first and call again with confirmed true only after their clear yes in the chat.");
  const { planned, problems, token } = await planLifecycle(client, args);
  if (problems.length || !planned.length) throw new Error("These changes can't be made now. Preview again. Nothing was saved.");
  if (token !== args.preview_token) throw new Error("A product was saved after the preview. Preview again and show the person. Nothing was saved.");
  const { data, error } = await client.rpc("mcp_set_template_lifecycle", { p_items: planned.map((item) => ({ template_id: item.template.id, status: item.status, expect_updated_at: item.template.updated_at })) });
  if (error || !data) throw new Error(error?.message ? `Not saved. ${error.message}` : "Could not change the status. Nothing was saved.");
  const saved = data as { change_id: string; changed: number };
  return { changed: saved.changed, change_id: saved.change_id, next_step: "Tell the person which products changed status, and that undo_claude_change with this change_id puts the old status back." };
}

type Material = { id: string; brand_id: string; material_group_id: string; material_name: string; material_code: string | null; image_url: string | null; is_active: boolean; updated_at: string };
type MaterialDraft = { id: string; kind: string; status: string; created_by: string; payload: { brand_id?: string; group_id?: string; materials?: unknown[]; swatch_material_ids?: string[] } | null };

async function planSwatches(client: SupabaseClient, args: { draft_id: string }, userId: string) {
  const { data: draft } = await client.from("mcp_drafts").select("id,kind,status,created_by,payload").eq("id", args.draft_id).maybeSingle<MaterialDraft>();
  if (!draft || draft.created_by !== userId || draft.kind !== "material_batch") throw new Error("Material draft not found, or it is not yours.");
  if (draft.status !== "pending") throw new Error("This draft is no longer pending. Save a new material draft with swatch_material_ids.");
  const groupId = draft.payload?.group_id, brandId = draft.payload?.brand_id;
  const ids = [...new Set(draft.payload?.swatch_material_ids ?? [])];
  if (!groupId || !brandId || !ids.length) throw new Error("This draft has no swatches to replace. Save a material draft for the group with swatch_material_ids.");
  const folder = mcpDraftImageFolder(userId, draft.id);
  const { data: files } = await client.storage.from(MCP_DRAFT_IMAGE_BUCKET).list(folder, { limit: 1000 });
  const images = latestMcpDraftImages((files ?? []).map((file) => file.name));
  const { data } = await client.from("brand_materials").select("id,brand_id,material_group_id,material_name,material_code,image_url,is_active,updated_at").in("id", ids);
  const byId = new Map(((data ?? []) as Material[]).map((row) => [row.id, row]));
  const problems: string[] = [];
  const planned: Array<{ material: Material; image: { name: string } }> = [];
  const waiting: string[] = [];
  for (const id of ids.slice(0, MAX_SWATCHES)) {
    const material = byId.get(id);
    if (!material || material.material_group_id !== groupId || material.brand_id !== brandId) { problems.push(`${id}: not a material of this draft's group.`); continue; }
    const image = images.find((entry) => entry.rowId === `${SWATCH_ROW_PREFIX}${id}`);
    if (!image) { waiting.push(material.material_name); continue; }
    planned.push({ material, image });
  }
  const token = hash([draft.id, planned.map((item) => [item.material.id, item.material.updated_at, item.material.image_url, item.image.name]).sort()]);
  return { draft, brandId, groupId, folder, planned, waiting, problems, token };
}

export async function previewMaterialSwatches(client: SupabaseClient, args: { draft_id: string }, userId: string) {
  const plan = await planSwatches(client, args, userId);
  const ok = !plan.problems.length && plan.planned.length > 0;
  return {
    swatches: plan.planned.map((item) => ({ material_id: item.material.id, material: [item.material.material_code, item.material.material_name].filter(Boolean).join(" · "), has_picture_now: Boolean(item.material.image_url), ...(item.material.is_active ? {} : { note: "This material is switched off." }) })),
    ...(plan.waiting.length ? { no_swatch_uploaded_yet: plan.waiting } : {}),
    problems: plan.problems,
    preview_token: ok ? plan.token : null,
    note: "The new swatch replaces the material's picture everywhere it shows. The old picture file is kept, and undo puts it back.",
    next_step: ok
      ? "Show the person every material whose swatch changes (and the new swatches if you can), and ask for a clear yes in the chat. Only then call apply_material_swatches with this draft_id, this preview_token and confirmed true."
      : plan.waiting.length && !plan.problems.length ? "Upload a square swatch for each material first: get_draft_image_upload_links or attach_draft_image with row_id @swatch-<material id>. Nothing was saved." : "Fix the problems and preview again. Nothing was saved.",
  };
}

export async function applyMaterialSwatches(client: SupabaseClient, args: { draft_id: string; preview_token: string; confirmed: boolean }, userId: string) {
  if (args.confirmed !== true) throw new Error("Show the person preview_material_swatches first and call again with confirmed true only after their clear yes in the chat.");
  const plan = await planSwatches(client, args, userId);
  if (plan.problems.length || !plan.planned.length) throw new Error("These swatches can't be saved now. Preview again. Nothing was saved.");
  if (plan.token !== args.preview_token) throw new Error("A material or swatch changed after the preview. Preview again and show the person. Nothing was saved.");
  const items: Array<{ material_id: string; image_url: string; expect_updated_at: string }> = [];
  for (const item of plan.planned) {
    const { data: blob, error } = await client.storage.from(MCP_DRAFT_IMAGE_BUCKET).download(`${plan.folder}/${item.image.name}`);
    if (error || !blob) throw new Error("Could not read an uploaded swatch. Nothing was saved.");
    const extension = item.image.name.split(".").pop() ?? "webp";
    // The connector may only add files named claude-<draft id>-... under this group's own folder.
    const path = `brand-materials/${plan.brandId}/${plan.groupId}/claude-${plan.draft.id}-${randomBytes(6).toString("hex")}.${extension}`;
    const { data: uploaded, error: uploadError } = await client.storage.from("product-images").upload(path, blob, { cacheControl: "3600", contentType: blob.type || `image/${extension === "jpg" ? "jpeg" : extension}`, upsert: false });
    if (uploadError || !uploaded?.path) throw new Error("Could not copy a swatch into the Material Library. Nothing was changed.");
    items.push({ material_id: item.material.id, image_url: `product-images:${uploaded.path}`, expect_updated_at: item.material.updated_at });
  }
  const { data, error } = await client.rpc("mcp_set_material_swatches", { p_draft_id: plan.draft.id, p_items: items });
  if (error || !data) throw new Error(error?.message ? `Not saved. ${error.message}` : "Could not replace the swatches. Nothing was changed.");
  const saved = data as { change_id: string; replaced: number; draft_closed: boolean };
  return { replaced: saved.replaced, change_id: saved.change_id, ...(plan.waiting.length ? { not_replaced_no_swatch: plan.waiting } : {}), next_step: "Tell the person which swatches were replaced, and that undo_claude_change with this change_id puts the old pictures back." };
}
