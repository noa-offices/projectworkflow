import type { SupabaseClient } from "@supabase/supabase-js";
import { manufacturerFieldPatches, type ManufacturerFieldPatch } from "../products/manufacturer-field-patches";
import { compareManufacturerUpdate } from "../products/manufacturer-update-diff";
import { parseSmartProductJsonImport } from "../products/smart-product-json-import";
import { MAX_ROWS, trim, unwrap } from "./format";
import { priceDraftLink, savedWorkspace } from "./prices";

/**
 * Claude edits an EXISTING product template through a draft: it reads the saved template as Smart Setup
 * JSON, changes what the person asked, checks the differences, and saves a pending draft. The draft's link
 * opens that product's "Selected Sections" review (current vs new, the app's own screen); the person ticks
 * what to apply and presses Save. Nothing is deleted: rows missing from the JSON stay as they are unless
 * the person marks them inactive in the review.
 */
const MAX_JSON_CHARS = 1_500_000;

/** Same page as a price draft; the draft's kind decides which review opens. */
export const templateUpdateDraftLink = priceDraftLink;

const SECTION_LABELS: Record<string, string> = { template: "Product details", base_model: "Base / Model", workstation: "Workstation", category_matrix: "Category / Matrix", modular: "Modular", accessory: "Accessories" };
const shown = (value: unknown) => value === null || value === undefined || value === "" ? null : typeof value === "object" ? trim(JSON.stringify(value), 200) : trim(String(value), 300);

function changeLine(patch: ManufacturerFieldPatch) {
  return {
    section: SECTION_LABELS[patch.section] ?? patch.section,
    item: patch.scope === "row" ? patch.displayName ?? patch.supplierCode ?? patch.rowId : null,
    group: patch.scope === "row" ? patch.groupName : null,
    column: patch.scope === "row" ? patch.columnLabel ?? null : null,
    field: patch.field,
    current: shown(patch.currentValue),
    new: shown(patch.incomingValue),
  };
}

export async function getTemplateUpdateKit(client: SupabaseClient, args: { template_id: string }) {
  const { template, workspace } = await savedWorkspace(client, args.template_id);
  return {
    template_id: template.id,
    name: template.template_name,
    how_to_use: "current_template_json is this product as saved, in Smart Setup JSON. Change only what the person asked (texts, specifications, dimensions, prices, or new rows and accessory items with new ids). Keep every existing id, code and label you are not changing. Leaving a row out does not delete it. Then run check_template_update_json and show the person the changes before saving a draft.",
    current_template_json: JSON.stringify(workspace.draft),
  };
}

export async function checkTemplateUpdateJson(client: SupabaseClient, args: { template_id: string; json: string; offset?: number }) {
  if (args.json.length > MAX_JSON_CHARS) return { status: "blocked" as const, blocking: ["The JSON is larger than the app accepts (1.5 MB)."], saved: false };
  const { template, workspace } = await savedWorkspace(client, args.template_id);
  const parsed = parseSmartProductJsonImport(args.json);
  if (parsed.kind !== "valid" || !parsed.validation.draft) {
    const blocking = parsed.kind === "validation" ? parsed.validation.errors.map((issue) => `${issue.path}: ${trim(issue.message, 300)}`) : ["message" in parsed ? parsed.message : "Invalid JSON."];
    return { status: "blocked" as const, blocking: blocking.slice(0, MAX_ROWS), blocking_total: blocking.length, saved: false };
  }
  const incoming = parsed.validation.draft;
  const diff = compareManufacturerUpdate(workspace, incoming);
  const changes = manufacturerFieldPatches(diff, workspace, incoming);
  const sections = Object.values(diff.sections);
  const newItems = sections.flatMap((section) => section.newCandidates.map((item) => ({ group: item.groupName, item: item.incoming.displayName ?? item.incoming.supplierCode ?? item.incoming.rowId })));
  const blocking: string[] = [];
  if (!changes.length && !newItems.length) blocking.push("Nothing differs from the saved product.");
  const offset = args.offset ?? 0;
  return {
    status: blocking.length ? "blocked" as const : "ok" as const,
    blocking,
    template_id: template.id,
    name: template.template_name,
    changes_total: changes.length,
    changes: changes.slice(offset, offset + MAX_ROWS).map(changeLine),
    offset,
    new_items_total: newItems.length,
    new_items: newItems.slice(0, MAX_ROWS),
    not_in_new_json: diff.summary.notFoundInImportedSource,
    not_in_new_json_note: "Rows of the saved product that the JSON leaves out are not deleted; they stay unless the person marks them inactive in the review.",
    ambiguous: diff.summary.ambiguousMatches,
    structural_differences: diff.summary.structuralDifferences,
    saved: false,
  };
}

export async function saveTemplateUpdateDraft(client: SupabaseClient, args: { template_id: string; json: string; title?: string; draft_id?: string }) {
  const check = await checkTemplateUpdateJson(client, args);
  if (check.status !== "ok") return { ...check, saved: false as const, reason: "The changes do not pass the check yet. Fix them and save again." };
  let payload: unknown;
  try { payload = JSON.parse(args.json); } catch { return { saved: false as const, reason: "Send the JSON exactly as it should be pasted, with no text around it." }; }
  const title = (trim(args.title?.trim() || `Changes: ${check.name ?? "product"}`, 200) ?? "Changes").slice(0, 200);
  const brand = unwrap(await client.from("product_templates").select("brand_id").eq("id", args.template_id).maybeSingle(), "the product") as { brand_id: string | null } | null;
  const { data, error } = await client.rpc("mcp_save_draft", {
    p_kind: "template_update",
    p_title: title,
    p_payload: payload,
    p_check_report: { changes_total: check.changes_total, new_items_total: check.new_items_total },
    p_brand_id: brand?.brand_id ?? null,
    p_focus: null,
    p_draft_id: args.draft_id ?? null,
    p_target_record_id: args.template_id,
  });
  if (error || typeof data !== "string") {
    console.error("[mcp] draft write failed", { what: "template update draft", code: error?.code });
    throw new Error(error?.message && /^Draft not found/.test(error.message) ? error.message : "Could not save the template update draft.");
  }
  return {
    saved: true as const,
    draft_id: data,
    title,
    open_link: templateUpdateDraftLink(args.template_id, data),
    next_step: "Give the person open_link. It opens this product's Selected Sections review with current and new values; they tick what to apply and press Save. Nothing changes until they save.",
    changes_total: check.changes_total,
    new_items_total: check.new_items_total,
  };
}
