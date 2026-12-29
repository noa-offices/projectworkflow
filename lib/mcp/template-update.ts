import type { SupabaseClient } from "@supabase/supabase-js";
import { manufacturerFieldPatches, type ManufacturerFieldPatch } from "../products/manufacturer-field-patches";
import { compareManufacturerUpdate } from "../products/manufacturer-update-diff";
import { parseSmartProductJsonImport } from "../products/smart-product-json-import";
import { MAX_ROWS, trim, unwrap } from "./format";
import { priceDraftLink, savedWorkspace } from "./prices";
import { isRowChangePatch } from "../products/template-change-patches";
import { isProductChangePatch, planProductChanges, type ProductChangePatch } from "../products/template-product-changes";
import { isApplicabilityPatch, planApplicabilityChanges, savedOptionGroupRules } from "../products/template-applicability-changes";
import { productChangeContext, productChangeSummary } from "./template-product-context";
import { listDraftImages } from "./draft-images";
import { applyTemplateChangePatches, templateDraftRows, mergeTemplateChangePatches, TEMPLATE_CHANGES_MODE, templateChangeKey, templateChangesPayload, type TemplateChangePatch } from "../products/template-change-patches";
import { priceComponentsText, readPriceComponents } from "../products/price-components";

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

export async function getTemplateUpdateKit(client: SupabaseClient, args: { template_id: string; rows_only?: boolean; offset?: number }) {
  const { template, workspace } = await savedWorkspace(client, args.template_id);
  if (args.rows_only) {
    // Just the ids, codes and names: enough to add row images or small changes without the whole JSON.
    const rows = templateDraftRows(workspace.draft as unknown as Record<string, unknown>).map(({ row, where }) => ({
      id: row.id, code: Array.isArray(row.supplierCodes) ? row.supplierCodes[0] ?? null : null, name: row.displayName ?? row.label ?? null, where, ...(row.isActive === false ? { active: false } : {}),
      ...(typeof row.price === "number" ? { price: row.price } : {}),
      // Parts: what the row's one price is built from. Its order notes help Claude propose parts; they are never parts by themselves.
      ...partsInfo(row),
    }));
    const offset = args.offset ?? 0;
    return { template_id: template.id, name: template.template_name, product: productChangeSummary(await productChangeContext(client, args.template_id)), option_group_rules: offset ? undefined : savedOptionGroupRules(workspace.draft, workspace.plan.routes), rows_total: rows.length, rows: rows.slice(offset, offset + ROWS_PAGE), offset, how_to_use: "Row and accessory item ids of the saved product, and its sub categories and photos. Use the ids as row_id for row images in a template update draft saved without json, and in edit_template_update_draft (which also changes sub categories, sub category photos and product photos)." };
  }
  return {
    template_id: template.id,
    name: template.template_name,
    how_to_use: "current_template_json is this product as saved, in Smart Setup JSON. Change only what the person asked (texts, specifications, dimensions, prices, or new rows and accessory items with new ids). Keep every existing id, code and label you are not changing. Leaving a row out does not delete it. Then run check_template_update_json and show the person the changes before saving a draft. For only row images or a few changes, don't resend this JSON: save_template_update_draft without json, then edit_template_update_draft and crop_draft_images.",
    current_template_json: JSON.stringify(workspace.draft),
    product: productChangeSummary(await productChangeContext(client, args.template_id)),
    option_group_rules: savedOptionGroupRules(workspace.draft, workspace.plan.routes),
    product_note: "Sub categories, photos and the option group rules of the saved product (option_group_rules) are not in current_template_json. Change them with edit_template_update_draft on a draft saved without json.",
  };
}

const ROWS_PAGE = 200;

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

export async function saveTemplateUpdateDraft(client: SupabaseClient, args: { template_id: string; json?: string; title?: string; draft_id?: string }) {
  // No JSON: a "changes" draft for small patches and row images (edit_template_update_draft, crop_draft_images).
  if (!args.json?.trim()) return saveTemplateChangesDraft(client, { template_id: args.template_id, title: args.title, draft_id: args.draft_id, patches: [] });
  const check = await checkTemplateUpdateJson(client, { ...args, json: args.json });
  if (check.status !== "ok") return { ...check, saved: false as const, reason: "The changes do not pass the check yet. Fix them and save again." };
  let payload: unknown;
  try { payload = JSON.parse(args.json); } catch { return { saved: false as const, reason: "Send the JSON exactly as it should be pasted, with no text around it." }; }
  const title = (trim(args.title?.trim() || `Changes: ${check.name ?? "product"}`, 200) ?? "Changes").slice(0, 200);
  const data = await writeTemplateUpdateDraft(client, { templateId: args.template_id, title, payload, checkReport: { changes_total: check.changes_total, new_items_total: check.new_items_total }, draftId: args.draft_id });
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

async function writeTemplateUpdateDraft(client: SupabaseClient, input: { templateId: string; title: string; payload: unknown; checkReport: unknown; draftId?: string }): Promise<string> {
  const brand = unwrap(await client.from("product_templates").select("brand_id").eq("id", input.templateId).maybeSingle(), "the product") as { brand_id: string | null } | null;
  const { data, error } = await client.rpc("mcp_save_draft", {
    p_kind: "template_update",
    p_title: input.title,
    p_payload: input.payload,
    p_check_report: input.checkReport,
    p_brand_id: brand?.brand_id ?? null,
    p_focus: null,
    p_draft_id: input.draftId ?? null,
    p_target_record_id: input.templateId,
  });
  if (error || typeof data !== "string") {
    console.error("[mcp] draft write failed", { what: "template update draft", code: error?.code });
    throw new Error(error?.message && /^Draft not found/.test(error.message) ? error.message : "Could not save the template update draft.");
  }
  return data;
}

const MAX_PATCHES = 500;

function partsInfo(row: Record<string, unknown>) {
  const parts = readPriceComponents(row.priceComponents);
  const notes = Array.isArray(row.importantRequirements) ? row.importantRequirements.filter((item): item is string => typeof item === "string") : [];
  return { ...(parts.kind === "parts" ? { parts: priceComponentsText(parts.parts) } : parts.kind === "invalid" ? { parts_problem: parts.reason } : {}), ...(notes.length ? { order_notes: notes } : {}) };
}

/** Checks patches against the saved product: every one must apply, or nothing is saved. */
async function checkPatches(client: SupabaseClient, templateId: string, patches: readonly TemplateChangePatch[], uploaded: readonly string[] = []) {
  const { template, workspace } = await savedWorkspace(client, templateId);
  const body = structuredClone(workspace.draft) as unknown as Record<string, unknown>;
  const rows = applyTemplateChangePatches(body, patches.filter(isRowChangePatch));
  const productPatches = patches.filter((patch): patch is ProductChangePatch => isProductChangePatch(patch));
  const product = productPatches.length ? planProductChanges(productPatches, await productChangeContext(client, templateId, uploaded)) : { lines: [], refused: [] };
  const rulePatches = patches.filter(isApplicabilityPatch);
  const rules = rulePatches.length ? planApplicabilityChanges(workspace.draft, workspace.plan.routes, rulePatches) : { lines: [], refused: [] };
  return { template, lines: [...product.lines, ...rows.lines, ...rules.lines], refused: [...product.refused, ...rows.refused, ...rules.refused] };
}

async function saveTemplateChangesDraft(client: SupabaseClient, args: { template_id: string; title?: string; draft_id?: string; patches: TemplateChangePatch[] }) {
  const check = await checkPatches(client, args.template_id, args.patches);
  if (check.refused.length) return { saved: false as const, refused: check.refused.slice(0, MAX_ROWS), reason: "Some changes don't fit the saved product. Nothing was saved." };
  const title = (trim(args.title?.trim() || `Changes: ${check.template.template_name ?? "product"}`, 200) ?? "Changes").slice(0, 200);
  const payload = { mode: TEMPLATE_CHANGES_MODE, patches: args.patches };
  const data = await writeTemplateUpdateDraft(client, { templateId: args.template_id, title, payload, checkReport: { changes_total: check.lines.length }, draftId: args.draft_id });
  return {
    saved: true as const,
    draft_id: data,
    title,
    mode: TEMPLATE_CHANGES_MODE,
    open_link: templateUpdateDraftLink(args.template_id, data),
    changes_total: check.lines.length,
    next_step: "This draft holds small changes and row images for the saved product, keyed by its row and item ids (see get_template_update_kit). Add row images with get_draft_image_upload_links (@page-N pages) and crop_draft_images, or the row id with a cropped photo. Add changes with edit_template_update_draft. Then give the person open_link: it opens the product's Edit in Smart Setup with a Changes from Claude list (current and new); they tick what to use and press Save Changes. Nothing changes until they save.",
  };
}

/**
 * Small changes to a saved product by id, kept in a pending "changes" template update draft. Each
 * call adds to the draft's changes (the same field again replaces the earlier change). Saves only
 * when every change fits the saved product.
 */
export async function editTemplateUpdateDraft(client: SupabaseClient, args: { draft_id: string; patches: TemplateChangePatch[] }, userId?: string) {
  const { data, error } = await client.from("mcp_drafts").select("id,kind,status,title,payload,target_record_id").eq("id", args.draft_id).maybeSingle();
  if (error) { console.error("[mcp] read failed", { what: "template update draft", code: error.code }); throw new Error("Could not read the draft."); }
  if (!data || data.kind !== "template_update" || !data.target_record_id) throw new Error("Draft not found, or it is not one of your template update drafts.");
  if (data.status !== "pending") throw new Error("This draft is no longer pending. Save a new one with save_template_update_draft.");
  const current = templateChangesPayload(data.payload);
  if (!current) return { saved: false as const, reason: "This draft holds a whole product JSON. Small changes work on drafts saved with save_template_update_draft without json." };
  const merged = mergeTemplateChangePatches(current.patches, args.patches);
  if (merged.length > MAX_PATCHES) return { saved: false as const, reason: `A draft holds at most ${MAX_PATCHES} changes.` };
  const uploaded = userId && merged.some((patch) => patch.op === "set_product_photo") ? (await listDraftImages(client, userId, data.id as string)).map((image) => image.row_id) : [];
  const check = await checkPatches(client, data.target_record_id as string, merged, uploaded);
  if (check.refused.length) return { saved: false as const, refused: check.refused.slice(0, MAX_ROWS), reason: "Some changes don't fit the saved product. Nothing was saved." };
  await writeTemplateUpdateDraft(client, { templateId: data.target_record_id as string, title: data.title as string, payload: { mode: TEMPLATE_CHANGES_MODE, patches: merged }, checkReport: { changes_total: check.lines.length }, draftId: data.id as string });
  const newKeys = new Set(args.patches.map(templateChangeKey));
  const changedNow = check.lines.filter((line) => newKeys.has(line.key));
  return {
    saved: true as const,
    draft_id: data.id,
    changes_total: check.lines.length,
    changed_now: changedNow.slice(0, MAX_ROWS),
    open_link: templateUpdateDraftLink(data.target_record_id as string, data.id as string),
    next_step: "Show the person the changes (current and new). They see them again in the app and press Save Changes; nothing changes before that.",
  };
}
