import type { SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { parseSourceImageHints } from "../products/source-image-hints";
import { templateChangesPayload, templateDraftRowIds } from "../products/template-change-patches";
import { savedWorkspace } from "./prices";
import {
  MCP_DRAFT_IMAGE_BUCKET,
  MCP_DRAFT_IMAGE_MAX_BYTES,
  detectMcpDraftImageType,
  isMcpDraftPageImage,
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
  const { data, error } = await client.from("mcp_drafts").select("id,kind,status,created_by,payload,target_record_id").eq("id", draftId).maybeSingle();
  if (error) {
    console.error("[mcp] read failed", { what: "draft for images", code: error.code });
    throw new Error("Could not read the draft.");
  }
  if (!data || data.created_by !== userId) throw new Error("Draft not found, or it is not yours.");
  if (data.kind !== "product_template" && data.kind !== "material_batch" && data.kind !== "quote_picks" && data.kind !== "template_update") throw new Error("Images can only be added to new product drafts, template update drafts, new material drafts and quote picks with manual items.");
  if (data.status !== "pending") throw new Error("This draft is no longer pending, so images can't be added. Save a new draft.");
  if (data.kind === "template_update") {
    // A saved product: images are keyed by its saved row and accessory item ids.
    if (!templateChangesPayload(data.payload) || !data.target_record_id) throw new Error("Images go into a template update draft saved without json (save_template_update_draft with only template_id).");
    const { workspace } = await savedWorkspace(client, data.target_record_id as string);
    if (workspace.idGaps.rows || workspace.idGaps.groups) throw new Error("Some rows of this product have no saved id yet. Ask the person to open the product and press Save Changes once, then try again.");
    const { ids, duplicated } = templateDraftRowIds(workspace.draft as unknown as Record<string, unknown>);
    duplicated.forEach((id) => ids.delete(id));
    return { id: data.id as string, kind: "template_update" as const, rowIds: ids, duplicated };
  }
  if (data.kind === "quote_picks") {
    // Quote picks: each manual item's key (custom-1 ...) gets one picture, copied into the quotation when the item is added.
    const sections = Array.isArray((data.payload as { sections?: unknown } | null)?.sections) ? (data.payload as { sections: Array<{ custom?: Array<{ key?: unknown }> }> }).sections : [];
    return { id: data.id as string, kind: "quote_picks" as const, rowIds: new Set(sections.flatMap((section) => section.custom ?? []).map((item) => item.key).filter((key): key is string => typeof key === "string")) };
  }
  if (data.kind === "material_batch") {
    // A material draft's rows are its materials; each key gets one swatch.
    const materials = Array.isArray((data.payload as { materials?: unknown } | null)?.materials) ? (data.payload as { materials: Array<{ key?: unknown }> }).materials : [];
    // Existing materials whose swatch is replaced (apply_material_swatches) take row_id @swatch-<material id>.
    const swatches = Array.isArray((data.payload as { swatch_material_ids?: unknown } | null)?.swatch_material_ids) ? (data.payload as { swatch_material_ids: unknown[] }).swatch_material_ids : [];
    return { id: data.id as string, kind: "material_batch" as const, rowIds: new Set([...materials.map((item) => item.key), ...swatches.map((id) => typeof id === "string" ? `@swatch-${id}` : null)].filter((key): key is string => typeof key === "string")) };
  }
  const { imageHints: _hints, ...productJson } = (data.payload && typeof data.payload === "object" ? data.payload : {}) as Record<string, unknown>;
  const ids = new Set<string>();
  collectIds(productJson, ids);
  return { id: data.id as string, kind: "product_template" as const, rowIds: ids, imageHints: parseSourceImageHints(_hints) };
}

type DraftKind = "product_template" | "material_batch" | "quote_picks" | "template_update";

function unknownRows(rowIds: string[], known: Set<string>, kind: DraftKind = "product_template"): string[] {
  return rowIds.filter((rowId) => !known.has(rowId) && !((kind === "product_template" || kind === "template_update") && (isMcpDraftPageImage(rowId) || isMcpDraftProductImage(rowId))));
}

function unknownRowReason(kind: DraftKind): string {
  if (kind === "material_batch") return "These row ids are not material keys of the draft. Use each material's key, or @swatch-<material id> for a material in swatch_material_ids.";
  if (kind === "quote_picks") return "These row ids are not manual item keys of the picks draft. Use each manual item's key (custom-1 ...) from save_quote_picks_draft.";
  if (kind === "template_update") return "These row ids are not rows or accessory items of the saved product (or the id is used twice). Use the ids from get_template_update_kit with rows_only, @product-1 to @product-20 for product photos (then set_product_photo in edit_template_update_draft), or @page-1 to @page-2000 for whole price list pages to crop from.";
  return "These row ids are not in the draft's JSON. Use the exact id of each row or option item, @product-1 to @product-20 for the product's own reference images, or @page-1 to @page-2000 for whole price list pages to crop from.";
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
  // Every link starts the same way; send that part once so each link is only its own token.
  const prefix = commonPrefix(links.map((link) => link.upload_url));
  return {
    ok: true as const,
    ...(links.length > 1 && prefix.length > 20 ? { url_prefix: prefix, links: links.map(({ upload_url, ...link }) => ({ ...link, url_end: upload_url.slice(prefix.length) })) } : { links }),
    how_to_upload: "When url_prefix is given, each upload link is url_prefix + url_end. For each link, send the image file with an HTTP PUT, the body being the raw file bytes and the Content-Type header set to content_type. Example: curl -X PUT -H \"Content-Type: image/webp\" --data-binary @row.webp \"<upload_url>\". Each link works once, for about 2 hours. Max 3 MB per image. If your code environment can't reach the link, use attach_draft_image instead.",
    next_step: draft.kind === "quote_picks" ? "After uploading, give the person the picks open_link; each picture is copied into the quotation with its manual item." : draft.kind === "template_update" ? "After uploading pages, call crop_draft_images; then get_product_draft shows which rows have images. Give the person the draft's open_link." : "After uploading, call get_product_draft to see which rows have images, then give the person the draft's open_link.",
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

function commonPrefix(values: string[]): string {
  if (!values.length) return "";
  let prefix = values[0];
  for (const value of values.slice(1)) { let index = 0; while (index < prefix.length && prefix[index] === value[index]) index += 1; prefix = prefix.slice(0, index); }
  return prefix;
}

export type DraftImageCrop = { row_id: string; page: number; box: { x: number; y: number; width: number; height: number } };
const MAX_CROPS = 300;
const CROP_LONG_SIDE = 1600;

/** The crop box in pixels, clamped inside the page; null when it is too small to be a photo. */
export function cropRectangle(width: number, height: number, box: DraftImageCrop["box"]): { left: number; top: number; width: number; height: number } | null {
  const left = Math.max(0, Math.min(width - 1, Math.floor(box.x * width)));
  const top = Math.max(0, Math.min(height - 1, Math.floor(box.y * height)));
  const right = Math.max(left + 1, Math.min(width, Math.ceil((box.x + box.width) * width)));
  const bottom = Math.max(top + 1, Math.min(height, Math.ceil((box.y + box.height) * height)));
  return right - left < 8 || bottom - top < 8 ? null : { left, top, width: right - left, height: bottom - top };
}

/**
 * Crops row photos on the server from price list pages uploaded as @page-N, so Claude needs one
 * upload link per page instead of one per row. Each crop is saved as that row's image in the same
 * private draft folder (add only; nothing is changed or deleted). With no crops given, the
 * draft's saved image_hints are used.
 */
export async function cropDraftImages(client: SupabaseClient, args: { draft_id: string; crops?: DraftImageCrop[] }, userId: string) {
  const draft = await ownPendingProductDraft(client, args.draft_id, userId);
  if (draft.kind !== "product_template" && draft.kind !== "template_update") return { ok: false as const, reason: "Crops from price list pages work on new product drafts and template update drafts only." };
  const hints = draft.kind === "product_template" ? draft.imageHints : [];
  const crops: DraftImageCrop[] = (args.crops?.length ? args.crops : hints.map((hint) => ({ row_id: hint.rowId, page: hint.page, box: hint.box }))).slice(0, MAX_CROPS);
  if (!crops.length) return { ok: false as const, reason: draft.kind === "template_update" ? "Give crops: row_id, page and box for each row." : "Give crops, or save the draft with image_hints first." };
  const missing = unknownRows(crops.map((crop) => crop.row_id), draft.rowIds, draft.kind).filter((rowId) => !isMcpDraftPageImage(rowId));
  if (missing.length) return { ok: false as const, reason: unknownRowReason(draft.kind), unknown_row_ids: missing.slice(0, 50) };

  const folder = mcpDraftImageFolder(userId, draft.id);
  const { data: files, error: listError } = await client.storage.from(MCP_DRAFT_IMAGE_BUCKET).list(folder, { limit: 1000 });
  if (listError) throw new Error("Could not read the draft's images.");
  const pages = new Map(latestMcpDraftImages((files ?? []).map((file) => file.name)).filter((image) => isMcpDraftPageImage(image.rowId)).map((image) => [Number(image.rowId.slice("@page-".length)), image.name]));
  const pagesNeeded = [...new Set(crops.map((crop) => crop.page))];
  const missingPages = pagesNeeded.filter((page) => !pages.has(page));

  const cropped: string[] = [];
  const failed: Array<{ row_id: string; reason: string }> = [];
  let stamp = Date.now();
  for (const page of pagesNeeded.filter((entry) => pages.has(entry))) {
    const { data: blob, error } = await client.storage.from(MCP_DRAFT_IMAGE_BUCKET).download(`${folder}/${pages.get(page)}`);
    if (error || !blob) { crops.filter((crop) => crop.page === page).forEach((crop) => failed.push({ row_id: crop.row_id, reason: `Could not read @page-${page}.` })); continue; }
    const source = Buffer.from(await blob.arrayBuffer());
    const meta = await sharp(source).metadata();
    if (!meta.width || !meta.height) { crops.filter((crop) => crop.page === page).forEach((crop) => failed.push({ row_id: crop.row_id, reason: `@page-${page} is not a readable image.` })); continue; }
    for (const crop of crops.filter((entry) => entry.page === page)) {
      const rect = cropRectangle(meta.width, meta.height, crop.box);
      if (!rect) { failed.push({ row_id: crop.row_id, reason: "The box is too small." }); continue; }
      const image = await sharp(source).extract(rect).resize({ width: CROP_LONG_SIDE, height: CROP_LONG_SIDE, fit: "inside", withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
      if (image.length > MCP_DRAFT_IMAGE_MAX_BYTES) { failed.push({ row_id: crop.row_id, reason: "The crop is larger than 3 MB." }); continue; }
      stamp += 1;
      const { error: uploadError } = await client.storage.from(MCP_DRAFT_IMAGE_BUCKET).upload(`${folder}/${mcpDraftImageObjectName(crop.row_id, "image/webp", stamp)}`, image, { contentType: "image/webp", upsert: false });
      if (uploadError) { failed.push({ row_id: crop.row_id, reason: "Could not save the crop." }); continue; }
      cropped.push(crop.row_id);
    }
  }
  return {
    ok: true as const,
    cropped: cropped.length,
    ...(missingPages.length ? { missing_pages: missingPages.map((page) => `@page-${page}`), missing_page_rows: crops.filter((crop) => missingPages.includes(crop.page)).length } : {}),
    ...(failed.length ? { failed: failed.slice(0, 50) } : {}),
    next_step: missingPages.length ? "Upload the missing pages with get_draft_image_upload_links (row_id @page-N), then call crop_draft_images again." : draft.kind === "template_update" ? "Check with get_product_draft (which rows have images), then give the person the draft's open_link." : "Check with preview_product_draft (image yes/no), then give the person the draft's open_link.",
  };
}
