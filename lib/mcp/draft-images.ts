import type { SupabaseClient } from "@supabase/supabase-js";
import {
  MCP_DRAFT_IMAGE_BUCKET,
  MCP_DRAFT_IMAGE_MAX_BYTES,
  detectMcpDraftImageType,
  isMcpDraftProductImage,
  latestMcpDraftImages,
  mcpDraftImageFolder,
  mcpDraftImageObjectName,
  type McpDraftImageType,
} from "../products/mcp-draft-images";

/**
 * Cropped product photos for a pending product draft. The database only lets a connector token
 * ADD files to <its user>/<its own pending draft>/ in the private mcp-draft-images bucket; it can't
 * change or delete files, and every table stays read-only.
 */
const MAX_LINKS = 100;

function collectIds(value: unknown, ids: Set<string>, depth = 0) {
  if (depth > 12 || !value || typeof value !== "object") return;
  if (Array.isArray(value)) { value.forEach((item) => collectIds(item, ids, depth + 1)); return; }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (key === "id" && typeof child === "string" && child.trim()) ids.add(child);
    else collectIds(child, ids, depth + 1);
  }
}

async function ownPendingProductDraft(client: SupabaseClient, draftId: string, userId: string) {
  const { data, error } = await client.from("mcp_drafts").select("id,kind,status,created_by,payload").eq("id", draftId).maybeSingle();
  if (error) {
    console.error("[mcp] read failed", { what: "draft for images", code: error.code });
    throw new Error("Could not read the draft.");
  }
  if (!data || data.created_by !== userId) throw new Error("Draft not found, or it is not yours.");
  if (data.kind !== "product_template" && data.kind !== "material_batch" && data.kind !== "quote_picks") throw new Error("Images can only be added to new product drafts, new material drafts and quote picks with manual items.");
  if (data.status !== "pending") throw new Error("This draft is no longer pending, so images can't be added. Save a new draft.");
  if (data.kind === "quote_picks") {
    // Quote picks: each manual item's key (custom-1 ...) gets one picture, copied into the quotation when the item is added.
    const sections = Array.isArray((data.payload as { sections?: unknown } | null)?.sections) ? (data.payload as { sections: Array<{ custom?: Array<{ key?: unknown }> }> }).sections : [];
    return { id: data.id as string, kind: "quote_picks" as const, rowIds: new Set(sections.flatMap((section) => section.custom ?? []).map((item) => item.key).filter((key): key is string => typeof key === "string")) };
  }
  if (data.kind === "material_batch") {
    // A material draft's rows are its materials; each key gets one swatch.
    const materials = Array.isArray((data.payload as { materials?: unknown } | null)?.materials) ? (data.payload as { materials: Array<{ key?: unknown }> }).materials : [];
    return { id: data.id as string, kind: "material_batch" as const, rowIds: new Set(materials.map((item) => item.key).filter((key): key is string => typeof key === "string")) };
  }
  const { imageHints: _hints, ...productJson } = (data.payload && typeof data.payload === "object" ? data.payload : {}) as Record<string, unknown>;
  void _hints;
  const ids = new Set<string>();
  collectIds(productJson, ids);
  return { id: data.id as string, kind: "product_template" as const, rowIds: ids };
}

type DraftKind = "product_template" | "material_batch" | "quote_picks";

function unknownRows(rowIds: string[], known: Set<string>, kind: DraftKind = "product_template"): string[] {
  return rowIds.filter((rowId) => !known.has(rowId) && (kind !== "product_template" || !isMcpDraftProductImage(rowId)));
}

function unknownRowReason(kind: DraftKind): string {
  if (kind === "material_batch") return "These row ids are not material keys of the draft. Use each material's key.";
  if (kind === "quote_picks") return "These row ids are not manual item keys of the picks draft. Use each manual item's key (custom-1 ...) from save_quote_picks_draft.";
  return "These row ids are not in the draft's JSON. Use the exact id of each row or option item, or @product-1 to @product-20 for the product's own reference images.";
}

export async function getDraftImageUploadLinks(
  client: SupabaseClient,
  args: { draft_id: string; images: Array<{ row_id: string; content_type: McpDraftImageType }> },
  userId: string,
) {
  const draft = await ownPendingProductDraft(client, args.draft_id, userId);
  const missing = unknownRows(args.images.map((image) => image.row_id), draft.rowIds, draft.kind);
  if (missing.length) return { ok: false as const, reason: unknownRowReason(draft.kind), unknown_row_ids: missing.slice(0, 50) };
  const folder = mcpDraftImageFolder(userId, draft.id);
  const links = [];
  const wanted = args.images.slice(0, MAX_LINKS);
  for (let index = 0; index < wanted.length; index += 1) {
    const image = wanted[index];
    const path = `${folder}/${mcpDraftImageObjectName(image.row_id, image.content_type, Date.now() + index)}`;
    const { data, error } = await client.storage.from(MCP_DRAFT_IMAGE_BUCKET).createSignedUploadUrl(path);
    if (error || !data?.signedUrl) {
      console.error("[mcp] draft image link failed", { message: error?.message });
      throw new Error("Could not create upload links for this draft.");
    }
    links.push({ row_id: image.row_id, content_type: image.content_type, upload_url: data.signedUrl });
  }
  return {
    ok: true as const,
    links,
    how_to_upload: "For each link, send the image file with an HTTP PUT, the body being the raw file bytes and the Content-Type header set to content_type. Example: curl -X PUT -H \"Content-Type: image/webp\" --data-binary @row.webp \"<upload_url>\". Each link works once, for about 2 hours. Max 3 MB per image. If your code environment can't reach the link, use attach_draft_image instead.",
    next_step: draft.kind === "quote_picks" ? "After uploading, give the person the picks open_link; each picture is copied into the quotation with its manual item." : "After uploading, call get_product_draft to see which rows have images, then give the person the draft's open_link.",
  };
}

export async function attachDraftImage(
  client: SupabaseClient,
  args: { draft_id: string; row_id: string; image_base64: string },
  userId: string,
) {
  const draft = await ownPendingProductDraft(client, args.draft_id, userId);
  if (unknownRows([args.row_id], draft.rowIds, draft.kind).length) return { attached: false as const, reason: unknownRowReason(draft.kind) };
  const cleaned = args.image_base64.replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
  const bytes = new Uint8Array(Buffer.from(cleaned, "base64"));
  if (!bytes.length) return { attached: false as const, reason: "The image data is empty or not base64." };
  if (bytes.length > MCP_DRAFT_IMAGE_MAX_BYTES) return { attached: false as const, reason: "The image is larger than 3 MB." };
  const type = detectMcpDraftImageType(bytes);
  if (!type) return { attached: false as const, reason: "Only WebP, PNG or JPEG images can be added." };
  const path = `${mcpDraftImageFolder(userId, draft.id)}/${mcpDraftImageObjectName(args.row_id, type)}`;
  const { error } = await client.storage.from(MCP_DRAFT_IMAGE_BUCKET).upload(path, bytes, { contentType: type, upsert: false });
  if (error) {
    console.error("[mcp] draft image upload failed", { message: error.message });
    throw new Error("Could not add the image to the draft.");
  }
  return { attached: true as const, row_id: args.row_id, bytes: bytes.length, content_type: type };
}

/** Rows of a draft that already have an uploaded image (newest per row). */
export async function listDraftImages(client: SupabaseClient, userId: string, draftId: string): Promise<Array<{ row_id: string; uploaded_at: string }>> {
  const { data, error } = await client.storage.from(MCP_DRAFT_IMAGE_BUCKET).list(mcpDraftImageFolder(userId, draftId), { limit: 1000 });
  if (error || !data) return [];
  return latestMcpDraftImages(data.map((file) => file.name)).map((image) => ({ row_id: image.rowId, uploaded_at: new Date(image.stamp).toISOString() }));
}
