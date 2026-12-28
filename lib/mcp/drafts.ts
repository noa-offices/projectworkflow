import { quotePicksLink } from "./quote-picks";
import { materialDraftLink } from "./materials";
import type { SupabaseClient } from "@supabase/supabase-js";
import { MAX_ROWS, trim } from "./format";
import { checkProductJson } from "./product-json";
import { priceDraftLink } from "./prices";
import { parseSourceImageHints } from "../products/source-image-hints";
import { listDraftImages } from "./draft-images";
import { brandPriceCheckLink } from "./brand-price-check";

/** Drafts are saved through two database functions only; every other connector request stays read-only. */
const DRAFT_PAGE = "https://erp.noaoffices.com/products/manage?addTemplate=1&mcpDraft=";
const MAX_JSON_CHARS = 1_500_000;

export type DraftKind = "product_template" | "template_price_update" | "template_update" | "brand_price_check";

function failed(what: string, error: { message?: string; code?: string } | null): never {
  console.error("[mcp] draft write failed", { what, code: error?.code });
  // Messages raised by our own functions are plain and safe to pass on; anything else stays generic.
  const own = error?.message && /^(Draft not found|Only discarded)/.test(error.message);
  throw new Error(own ? error!.message! : `Could not ${what}.`);
}

export function draftLink(id: string): string {
  return `${DRAFT_PAGE}${id}`;
}

export async function saveProductDraft(
  client: SupabaseClient,
  args: { json: string; title?: string; brand_id?: string; category_id?: string; focus?: string; draft_id?: string; image_hints?: unknown[] },
) {
  if (args.json.length > MAX_JSON_CHARS) throw new Error("The JSON is too large to save as one draft. Split the product into smaller drafts.");
  const report = await checkProductJson(client, { json: args.json, brand_id: args.brand_id, category_id: args.category_id });
  if (report.status !== "ok") {
    const { saved: _notSaved, ...checks } = report;
    void _notSaved;
    return { saved: false as const, reason: "The JSON does not pass the app's checks yet. Fix the blocking problems and save again.", ...checks };
  }

  let payload: unknown;
  try {
    payload = JSON.parse(args.json);
  } catch {
    return { saved: false as const, reason: "Send the final JSON exactly as it should be imported, with no text around it." };
  }
  const hints = parseSourceImageHints(args.image_hints);
  if (hints.length && payload && typeof payload === "object" && !Array.isArray(payload)) payload = { ...(payload as Record<string, unknown>), imageHints: hints };
  const draftTitle = (trim(args.title?.trim() || templateNameOf(payload) || "Product draft", 200) ?? "Product draft").slice(0, 200);

  const { data, error } = await client.rpc("mcp_save_draft", {
    p_kind: "product_template",
    p_title: draftTitle,
    p_payload: payload,
    p_check_report: { warnings_total: report.warnings_total, warnings: report.warnings, summary: report.summary ?? null, row_counts: report.row_counts ?? null },
    p_brand_id: args.brand_id ?? null,
    p_focus: args.focus ?? null,
    p_draft_id: args.draft_id ?? null,
  });
  if (error || typeof data !== "string") failed("save the draft", error);

  return {
    saved: true as const,
    draft_id: data,
    title: draftTitle,
    open_link: draftLink(data),
    image_hints_saved: hints.length,
    image_hints_dropped: (args.image_hints?.length ?? 0) - hints.length,
    next_step: "Add row photos: upload the price list pages as @page-N with get_draft_image_upload_links and call crop_draft_images (cheapest), or upload cropped photos one per row id. Check prices and required items with preview_product_draft and fix small things with edit_product_draft (no need to resend the JSON). Then give the person open_link. It opens Smart Setup with the draft already checked, the images in place and applied to the form when nothing blocks it; they look it over and press Add template. Nothing is in the Product Library until they save.",
    warnings_total: report.warnings_total,
    warnings: report.warnings,
    summary: report.summary,
    row_counts: report.row_counts,
  };
}

function templateNameOf(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const root = payload as Record<string, unknown>;
  const draft = (root.draft && typeof root.draft === "object" ? root.draft : root) as Record<string, unknown>;
  const template = draft.template as Record<string, unknown> | undefined;
  return typeof template?.templateName === "string" ? template.templateName : null;
}

type DraftRow = { id: string; kind: string; title: string; status: string; brand_id: string | null; focus: string | null; target_record_id: string | null; applied_record_id: string | null; created_at: string; updated_at: string };

function openLink(row: { id: string; kind: string; status: string; target_record_id?: string | null; brand_id?: string | null }): string | null {
  if (row.status !== "pending") return null;
  if (row.kind === "brand_price_check") return row.brand_id ? brandPriceCheckLink(row.brand_id, row.id) : null;
  if (row.kind === "template_price_update") return row.target_record_id ? priceDraftLink(row.target_record_id, row.id) : null;
  if (row.kind === "template_update") return row.target_record_id ? priceDraftLink(row.target_record_id, row.id) : null;
  if (row.kind === "quote_picks") return quotePicksLink(row.id, row.target_record_id);
  if (row.kind === "material_batch") return materialDraftLink(row.id);
  return draftLink(row.id);
}

export async function listMyDrafts(client: SupabaseClient, args: { status?: "pending" | "applied" | "discarded"; offset?: number }, userId: string) {
  const offset = args.offset ?? 0;
  let query = client.from("mcp_drafts")
    .select("id,kind,title,status,brand_id,focus,target_record_id,applied_record_id,created_at,updated_at", { count: "exact" })
    .eq("created_by", userId);
  if (args.status) query = query.eq("status", args.status);
  const { data, error, count } = await query.order("created_at", { ascending: false }).range(offset, offset + MAX_ROWS - 1);
  if (error) {
    console.error("[mcp] read failed", { what: "drafts", code: error.code });
    throw new Error("Could not read drafts.");
  }
  return {
    total: count,
    offset,
    drafts: ((data ?? []) as DraftRow[]).map((row) => ({
      id: row.id,
      kind: row.kind,
      title: row.title,
      status: row.status,
      brand_id: row.brand_id,
      focus: row.focus,
      product_id: row.target_record_id,
      applied_template_id: row.applied_record_id,
      created_at: row.created_at,
      updated_at: row.updated_at,
      open_link: openLink(row),
    })),
  };
}

export async function getProductDraft(client: SupabaseClient, args: { draft_id: string }, userId?: string) {
  const { data, error } = await client.from("mcp_drafts")
    .select("id,kind,title,status,brand_id,focus,target_record_id,payload,check_report,applied_record_id,created_at,updated_at")
    .eq("id", args.draft_id).maybeSingle();
  if (error) {
    console.error("[mcp] read failed", { what: "draft", code: error.code });
    throw new Error("Could not read the draft.");
  }
  if (!data) throw new Error("Draft not found, or it is not yours.");
  const { imageHints, ...productJson } = (data.payload && typeof data.payload === "object" && !Array.isArray(data.payload) ? data.payload : {}) as Record<string, unknown>;
  const json = data.kind === "product_template" ? productJson : data.payload;
  const images = (data.kind === "product_template" || data.kind === "material_batch") && userId ? await listDraftImages(client, userId, data.id) : [];
  return { ...data, json: JSON.stringify(json), image_hints: data.kind === "product_template" ? parseSourceImageHints(imageHints) : [], images, payload: undefined, open_link: openLink(data) };
}

export async function discardDraft(client: SupabaseClient, args: { draft_id: string }) {
  const { data, error } = await client.rpc("mcp_set_draft_status", { p_draft_id: args.draft_id, p_status: "discarded" });
  if (error || typeof data !== "string") failed("discard the draft", error);
  return { discarded: true, draft_id: data };
}
