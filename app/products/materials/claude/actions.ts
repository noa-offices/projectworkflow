"use server";

import { revalidatePath } from "next/cache";
import { requireProductLibraryManager } from "@/lib/auth";
import { duplicateOf, parseMaterialBatchPayload } from "@/lib/mcp/materials";
import { MCP_DRAFT_IMAGE_BUCKET, latestMcpDraftImages, mcpDraftImageFolder } from "@/lib/products/mcp-draft-images";
import { createClient } from "@/lib/supabase/server";

// Adds Claude's material draft to the Brand Material Library as the person pressing the button: a few materials per call,
// each marked Needs review, with its swatch copied from the private draft folder to the library's images.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PER_CALL = 20;

export type MaterialBatchStep = { groupId: string; added: number; skipped: Array<{ name: string; reason: string }>; next: number | null };

async function load(draftId: string) {
  if (!UUID.test(draftId)) throw Error("Draft not found.");
  await requireProductLibraryManager();
  const client = await createClient();
  const { data: draft } = await client.from("mcp_drafts").select("id,kind,status,payload,created_by,target_record_id").eq("id", draftId).maybeSingle<{ id: string; kind: string; status: string; payload: unknown; created_by: string; target_record_id: string | null }>();
  if (!draft || draft.kind !== "material_batch") throw Error("Draft not found.");
  if (draft.status !== "pending") throw Error("These materials were already added or discarded.");
  const payload = parseMaterialBatchPayload(draft.payload);
  if (!payload) throw Error("This draft can't be read.");
  return { client, draft, payload };
}

/** The group the materials go into: the draft's group, or the new group (made once, then kept on the draft). Same brand only. */
async function targetGroup(client: Awaited<ReturnType<typeof createClient>>, draftId: string, brandId: string, groupId: string | null, newName: string | undefined) {
  if (groupId) {
    const { data } = await client.from("brand_material_groups").select("id,brand_id,is_active").eq("id", groupId).maybeSingle<{ id: string; brand_id: string; is_active: boolean }>();
    if (!data || !data.is_active) throw Error("The material group is no longer available.");
    if (data.brand_id !== brandId) throw Error("The material group belongs to another brand.");
    return data.id;
  }
  const name = (newName ?? "").trim();
  if (!name) throw Error("The new group has no name.");
  const { data: existing } = await client.from("brand_material_groups").select("id").eq("brand_id", brandId).ilike("group_name", name).limit(1);
  let id = (existing?.[0] as { id: string } | undefined)?.id;
  if (!id) {
    const { data, error } = await client.from("brand_material_groups").insert({ brand_id: brandId, group_name: name, sort_order: 0, is_active: true }).select("id").single<{ id: string }>();
    if (error || !data) throw Error("The new material group could not be created.");
    id = data.id;
  }
  await client.from("mcp_drafts").update({ target_record_id: id }).eq("id", draftId).eq("status", "pending");
  return id;
}

export async function addMaterialBatchStepAction(draftId: string, offset: number): Promise<MaterialBatchStep> {
  const { client, draft, payload } = await load(draftId);
  const groupId = await targetGroup(client, draftId, payload.brand_id, payload.group_id ?? draft.target_record_id, payload.new_group_name);
  const slice = payload.materials.slice(Math.max(0, offset), Math.max(0, offset) + PER_CALL);
  const { data: existingRows } = await client.from("brand_materials").select("id,material_code,material_name,material_category,material_collection,is_active").eq("material_group_id", groupId).limit(5000);
  const existing = (existingRows ?? []) as Parameters<typeof duplicateOf>[1];
  const folder = mcpDraftImageFolder(draft.created_by, draft.id);
  const { data: files } = await client.storage.from(MCP_DRAFT_IMAGE_BUCKET).list(folder, { limit: 1000 });
  const images = latestMcpDraftImages((files ?? []).map((file) => file.name));
  const skipped: MaterialBatchStep["skipped"] = [];
  let added = 0;
  for (const [index, item] of slice.entries()) {
    if (duplicateOf(item, existing)) { skipped.push({ name: item.name, reason: "Already in the group." }); continue; }
    let imageUrl: string | null = null;
    const image = images.find((entry) => entry.rowId === item.key);
    if (image) {
      const { data: blob } = await client.storage.from(MCP_DRAFT_IMAGE_BUCKET).download(`${folder}/${image.name}`);
      if (blob) {
        const extension = image.name.split(".").pop() ?? "webp";
        const safe = (item.code || item.name).replace(/[^a-zA-Z0-9-]+/g, "-").slice(0, 40) || "swatch";
        const path = `brand-materials/${payload.brand_id}/${groupId}/${Date.now()}-${index}-${safe}.${extension}`;
        const { data: uploaded } = await client.storage.from("product-images").upload(path, blob, { cacheControl: "3600", contentType: blob.type || `image/${extension === "jpg" ? "jpeg" : extension}`, upsert: false });
        if (uploaded?.path) imageUrl = `product-images:${uploaded.path}`;
      }
    }
    const { error } = await client.from("brand_materials").insert({
      brand_id: payload.brand_id, material_group_id: groupId, review_status: "needs_review",
      material_code: item.code ?? null, material_name: item.name, material_category: item.grade ?? null, material_collection: item.collection ?? null,
      color_family: item.colour ?? null, description: item.description ?? null, image_url: imageUrl, image_alt: imageUrl ? item.name : null,
      sort_order: offset + index, is_active: true,
    });
    if (error) { skipped.push({ name: item.name, reason: "Could not be added." }); continue; }
    existing.push({ id: item.key, material_code: item.code ?? null, material_name: item.name, material_category: item.grade ?? null, material_collection: item.collection ?? null, is_active: true });
    added += 1;
  }
  const end = offset + slice.length;
  return { groupId, added, skipped, next: end < payload.materials.length ? end : null };
}

export async function finishMaterialBatchAction(draftId: string, groupId: string): Promise<void> {
  const { client } = await load(draftId);
  if (!UUID.test(groupId)) throw Error("Group not found.");
  await client.from("mcp_drafts").update({ status: "applied", applied_record_id: groupId }).eq("id", draftId).eq("status", "pending");
  revalidatePath("/products/materials");
  revalidatePath(`/products/materials/groups/${groupId}`);
}
