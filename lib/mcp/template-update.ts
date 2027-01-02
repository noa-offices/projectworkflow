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
import { isCabinetWidthsPatch, resolveCabinetWidthsPatch, type CabinetWidthsPatch } from "../products/template-change-patches";
import { readWidthCheck, type WidthCheck } from "../products/cabinet-width-check";
import { applyTemplateChangePatches, templateDraftRows, mergeTemplateChangePatches, TEMPLATE_CHANGES_MODE, templateChangeKey, templateChangesPayload, type TemplateChangePatch } from "../products/template-change-patches";
import { priceComponentsText, readPriceComponents } from "../products/price-components";
import { createReviewedProductTemplateDraft } from "../products/smart-product-review";
import { optionGroupRuleWarnings } from "../products/option-group-rule-warnings";
import type { ProductTemplateDraft } from "../products/product-template-draft";
import { additionSummary, applyTemplateAdditions, parseAdditionJson, type AdditionChoice } from "../products/template-additions";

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

/** Saved cabinet width checks of top groups (set_width_check changes them). */
function widthChecksOf(draft: { optionGroups: Array<{ id: string; label: string | null; widthCheck?: unknown }> }) {
  const checks = draft.optionGroups.flatMap((group) => group.widthCheck ? [{ group_id: group.id, group: group.label ?? group.id, width_check: group.widthCheck }] : []);
  return checks.length ? { width_checks: checks } : {};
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
    return { template_id: template.id, name: template.template_name, product: productChangeSummary(await productChangeContext(client, args.template_id)), option_group_rules: offset ? undefined : savedOptionGroupRules(workspace.draft, workspace.plan.routes), ...(offset ? {} : widthChecksOf(workspace.draft)), rows_total: rows.length, rows: rows.slice(offset, offset + ROWS_PAGE), offset, how_to_use: "Row and accessory item ids of the saved product, and its sub categories and photos. Use the ids as row_id for row images in a template update draft saved without json, and in edit_template_update_draft (which also changes sub categories, sub category photos and product photos)." };
  }
  return {
    template_id: template.id,
    name: template.template_name,
    how_to_use: "current_template_json is this product as saved, in Smart Setup JSON. Change only what the person asked (texts, specifications, dimensions, prices, or new rows and accessory items with new ids). Keep every existing id, code and label you are not changing. Leaving a row out does not delete it. Then run check_template_update_json and show the person the changes before saving a draft. For only row images or a few changes, don't resend this JSON: save_template_update_draft without json, then edit_template_update_draft and crop_draft_images.",
    current_template_json: JSON.stringify(workspace.draft),
    product: productChangeSummary(await productChangeContext(client, args.template_id)),
    option_group_rules: savedOptionGroupRules(workspace.draft, workspace.plan.routes),
    ...widthChecksOf(workspace.draft),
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
  const groups = (body.optionGroups as ProductTemplateDraft["optionGroups"] | undefined ?? []).map((group) => {
    const rule = "results" in rules ? rules.results.find((item) => item.groupId === group.id) : undefined;
    return rule ? { ...group, conditionalConfiguration: rule.conditionalConfiguration } : group;
  });
  const warnings = optionGroupRuleWarnings(groups).map((warning) => `${warning.groupId}: ${warning.message}`);
  return { template, lines: [...product.lines, ...rows.lines, ...rules.lines], refused: [...product.refused, ...rows.refused, ...rules.refused], warnings };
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
    ...(check.warnings.length ? { rule_warnings: check.warnings } : {}),
    next_step: "This draft holds small changes and row images for the saved product, keyed by its row and item ids (see get_template_update_kit). Add row images with get_draft_image_upload_links (@page-N pages) and crop_draft_images, or the row id with a cropped photo. Add changes with edit_template_update_draft. Then give the person open_link: it opens the product's Edit in Smart Setup with a Changes from Claude list (current and new); they tick what to use and press Save Changes. Nothing changes until they save.",
  };
}

async function resolveCabinetWidths(client: SupabaseClient, templateId: string, pending: readonly TemplateChangePatch[], patches: ReadonlyArray<TemplateChangePatch | CabinetWidthsPatch>): Promise<TemplateChangePatch[]> {
  if (!patches.some(isCabinetWidthsPatch)) return patches as TemplateChangePatch[];
  const { workspace } = await savedWorkspace(client, templateId);
  const checks = new Map<string, WidthCheck | null>(workspace.draft.optionGroups.map((group) => [group.id, group.widthCheck ?? null]));
  for (const patch of pending) if (patch.op === "set_width_check") checks.set(patch.group_id, readWidthCheck(patch.width_check));
  return patches.map((patch) => {
    if (!isCabinetWidthsPatch(patch)) {
      if (patch.op === "set_width_check") checks.set(patch.group_id, readWidthCheck(patch.width_check));
      return patch;
    }
    const resolved = resolveCabinetWidthsPatch(patch, checks.get(patch.group_id) ?? null);
    checks.set(patch.group_id, readWidthCheck(resolved.width_check));
    return resolved;
  });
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
  // set_cabinet_widths changes some widths: turn it into the group's whole set_width_check (pending change first, else saved).
  const incoming = await resolveCabinetWidths(client, data.target_record_id as string, current.patches, args.patches as Array<TemplateChangePatch | CabinetWidthsPatch>);
  const merged = mergeTemplateChangePatches(current.patches, incoming);
  if (merged.length > MAX_PATCHES) return { saved: false as const, reason: `A draft holds at most ${MAX_PATCHES} changes.` };
  const uploaded = userId && merged.some((patch) => patch.op === "set_product_photo") ? (await listDraftImages(client, userId, data.id as string)).map((image) => image.row_id) : [];
  const check = await checkPatches(client, data.target_record_id as string, merged, uploaded);
  if (check.refused.length) return { saved: false as const, refused: check.refused.slice(0, MAX_ROWS), reason: "Some changes don't fit the saved product. Nothing was saved." };
  await writeTemplateUpdateDraft(client, { templateId: data.target_record_id as string, title: data.title as string, payload: { mode: TEMPLATE_CHANGES_MODE, patches: merged, ...(current.additions?.length ? { additions: current.additions } : {}) }, checkReport: { changes_total: check.lines.length, ...(current.additions?.length ? { additions: current.additions.length } : {}) }, draftId: data.id as string });
  const newKeys = new Set(incoming.map(templateChangeKey));
  const changedNow = check.lines.filter((line) => newKeys.has(line.key));
  return {
    saved: true as const,
    draft_id: data.id,
    changes_total: check.lines.length,
    changed_now: changedNow.slice(0, MAX_ROWS),
    ...(check.warnings.length ? { rule_warnings: check.warnings } : {}),
    open_link: templateUpdateDraftLink(data.target_record_id as string, data.id as string),
    next_step: "Show the person the changes (current and new). They see them again in the app and press Save Changes; nothing changes before that.",
  };
}

export const MAX_ADDITIONS = 5;

/**
 * "Add More JSON" for a saved product: keeps a product JSON with new rows, option groups or rules in a pending changes
 * draft, with the same groups and recommendations as the app's Add More JSON dialog (and the caller's choices per group).
 * Only apply_draft saves it (preview, the person's yes, undo); the app's link does not open a draft that holds additions.
 */
export async function addJsonToTemplateUpdateDraft(client: SupabaseClient, args: { draft_id: string; json: string; groups?: AdditionChoice[]; replace?: boolean }) {
  if (args.json.length > MAX_JSON_CHARS) return { saved: false as const, reason: "The JSON is larger than the app accepts (1.5 MB)." };
  const { data, error } = await client.from("mcp_drafts").select("id,kind,status,title,payload,target_record_id").eq("id", args.draft_id).maybeSingle();
  if (error) { console.error("[mcp] read failed", { what: "template update draft", code: error.code }); throw new Error("Could not read the draft."); }
  if (!data || data.kind !== "template_update" || !data.target_record_id) throw new Error("Draft not found, or it is not one of your template update drafts.");
  if (data.status !== "pending") throw new Error("This draft is no longer pending. Save a new one with save_template_update_draft.");
  const current = templateChangesPayload(data.payload);
  if (!current) return { saved: false as const, reason: "This draft holds a whole product JSON. Added JSON goes into a draft saved with save_template_update_draft without json." };
  const parsed = parseAdditionJson(args.json);
  if ("errors" in parsed) return { saved: false as const, blocking: parsed.errors.slice(0, MAX_ROWS).map((text) => trim(text, 300)), reason: "The JSON does not pass the import checks. Nothing was saved." };
  const { workspace } = await savedWorkspace(client, data.target_record_id as string);
  if (workspace.idGaps.rows || workspace.idGaps.groups) return { saved: false as const, reason: "Some rows of this product have no saved id yet. Ask the person to open the product and press Save Changes once." };
  const kept = args.replace ? [] : current.additions ?? [];
  if (kept.length >= MAX_ADDITIONS) return { saved: false as const, reason: `A draft holds at most ${MAX_ADDITIONS} added JSONs. Give replace true to start over.` };
  // The new JSON is added after the ones already in the draft, so check it against the product as it will be then.
  const base = applyTemplateAdditions(createReviewedProductTemplateDraft(workspace.draft), workspace.plan, kept.map((item) => ({ json: item.json, groups: item.groups as AdditionChoice[] | undefined })));
  if (base.problems.length) return { saved: false as const, problems: base.problems.slice(0, MAX_ROWS), reason: "An earlier added JSON in this draft no longer fits. Give replace true to start over." };
  const summary = additionSummary(base.draft, base.plan, parsed.draft, args.groups);
  if (summary.problems.length) return { saved: false as const, problems: summary.problems.slice(0, MAX_ROWS), groups: summary.groups.slice(0, MAX_ROWS), reason: "Some choices don't fit. Nothing was saved." };
  let json: Record<string, unknown>;
  try { json = JSON.parse(args.json) as Record<string, unknown>; } catch { return { saved: false as const, reason: "Send the JSON as strict JSON (no comments or trailing commas). Nothing was saved." }; }
  const additions = [...kept, { json, ...(args.groups?.length ? { groups: args.groups } : {}) }];
  await writeTemplateUpdateDraft(client, { templateId: data.target_record_id as string, title: data.title as string, payload: { mode: TEMPLATE_CHANGES_MODE, patches: current.patches, additions }, checkReport: { changes_total: current.patches.length, additions: additions.length }, draftId: data.id as string });
  return {
    saved: true as const,
    draft_id: data.id,
    added_json_total: additions.length,
    groups: summary.groups.slice(0, MAX_ROWS),
    next_step: "Each group shows what Add More JSON would do (add as a new group, merge into an existing group, or skip), as the app's dialog recommends. To change a choice, call again with replace true and groups [{route_key, action, target_key, destination, update_rules, duplicates}]. Then preview_apply_draft with this draft_id shows every new row and price, and apply_draft saves it after the person's yes. The app's link does not open a draft with added JSON.",
  };
}
