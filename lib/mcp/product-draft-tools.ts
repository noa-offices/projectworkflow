import type { SupabaseClient } from "@supabase/supabase-js";
import { parseSmartProductJsonImport } from "../products/smart-product-json-import";
import { smartSetupDraftApplyCheck } from "../products/smart-setup-apply-gate";
import { smartSetupConfigurationPreview, smartSetupPreviewModels } from "../products/smart-setup-configuration-preview";
import { isMcpDraftPageImage, isMcpDraftProductImage } from "../products/mcp-draft-images";
import { parseSourceImageHints } from "../products/source-image-hints";
import { listDraftImages } from "./draft-images";
import { checkProductJson } from "./product-json";
import { draftLink, getProductDraft } from "./drafts";
import { templateChangesPayload } from "../products/template-change-patches";

/**
 * Claude's way to check and fix a pending product draft without the browser and without resending
 * the whole JSON: a compact summary, a per-model price preview made with the same mapping as Apply,
 * and small patches by id. Nothing here reaches the Product Library; the person still presses Add template.
 */

type DraftRecord = { id: string; kind: string; title: string; status: string; brand_id: string | null; focus: string | null; payload: unknown; check_report: unknown };
type Json = Record<string, unknown>;

async function readOwnDraft(client: SupabaseClient, draftId: string, anyKind = false): Promise<DraftRecord> {
  const { data, error } = await client.from("mcp_drafts").select("id,kind,title,status,brand_id,focus,payload,check_report").eq("id", draftId).maybeSingle();
  if (error) {
    console.error("[mcp] read failed", { what: "draft", code: error.code });
    throw new Error("Could not read the draft.");
  }
  if (!data) throw new Error("Draft not found, or it is not yours.");
  if (!anyKind && data.kind !== "product_template") throw new Error("This works on new product drafts only.");
  return data as DraftRecord;
}

/** The product JSON of a draft (without image hints), and the object that holds draft fields (some JSON wraps them in "draft"). */
function splitPayload(payload: unknown): { json: Json; imageHints: unknown; body: Json } {
  const { imageHints, ...json } = (payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {}) as Json;
  const body = (json.draft && typeof json.draft === "object" && !Array.isArray(json.draft) ? json.draft : json) as Json;
  return { json, imageHints, body };
}

function parsedDraft(json: Json) {
  const result = parseSmartProductJsonImport(JSON.stringify(json));
  if (!("validation" in result) || result.kind !== "valid" || !result.validation.draft) return null;
  return result.validation.draft;
}

const arr = (value: unknown): Json[] => Array.isArray(value) ? value.filter((item): item is Json => Boolean(item) && typeof item === "object") : [];

// ---------- get_product_draft summary ----------

export const DRAFT_SECTIONS = ["template", "subCategories", "workstationRows", "baseModelRows", "priceMatrices", "modularGroups", "optionGroups", "other"] as const;
export type DraftSection = (typeof DRAFT_SECTIONS)[number];

/** Short outline: every group with its id, name and row count. Lets Claude find ids without reading 80 KB. */
export function draftOutline(body: Json) {
  const pricing = (body.pricing ?? {}) as Json;
  const baseRows = arr(pricing.baseModelRows);
  const baseGroups = [...new Set(baseRows.map((row) => String(row.groupId ?? "")))];
  return {
    template_name: (body.template as Json | undefined)?.templateName ?? null,
    sub_categories: body.subCategories ?? [],
    ...(body.subCategoryImages ? { sub_category_images: body.subCategoryImages } : {}),
    workstation_rows: arr(pricing.workstationRows).length,
    base_model_groups: baseGroups.map((groupId) => ({ id: groupId || "(ungrouped)", name: groupId ? String(baseRows.find((row) => row.groupId === groupId)?.groupLabel ?? groupId) : "Base / Model rows", rows: baseRows.filter((row) => String(row.groupId ?? "") === groupId).length })),
    price_matrices: arr(pricing.priceMatrices).map((matrix) => ({ id: matrix.id, name: matrix.label ?? matrix.id, columns: arr(matrix.columns).map((column) => column.id), rows: arr(matrix.rows).length })),
    modular_groups: arr(pricing.modularGroups).map((group) => ({ id: group.id, name: group.label ?? group.id, rows: arr((group.matrix as Json | undefined)?.rows).length + arr(group.directRows).length })),
    option_groups: arr(body.optionGroups).map((group) => ({ id: group.id, name: group.label ?? group.id, items: arr(group.items).length, rules: arr((group.conditionalConfiguration as Json | undefined)?.applicability).length })),
  };
}

/** Objects of the draft whose id is in ids (groups, rows or option items), in full. */
export function draftObjectsById(body: Json, ids: readonly string[]): Json[] {
  const wanted = new Set(ids);
  const found: Json[] = [];
  const pricing = (body.pricing ?? {}) as Json;
  const consider = (item: Json, where: string) => { if (wanted.has(String(item.id))) found.push({ where, ...item }); };
  arr(pricing.workstationRows).forEach((row) => consider(row, "workstationRows"));
  arr(pricing.baseModelRows).forEach((row) => consider(row, "baseModelRows"));
  arr(pricing.priceMatrices).forEach((matrix) => { consider(matrix, "priceMatrices"); if (!wanted.has(String(matrix.id))) arr(matrix.rows).forEach((row) => consider(row, `priceMatrices / ${matrix.id}`)); });
  arr(pricing.modularGroups).forEach((group) => { consider(group, "modularGroups"); if (!wanted.has(String(group.id))) [...arr((group.matrix as Json | undefined)?.rows), ...arr(group.directRows)].forEach((row) => consider(row, `modularGroups / ${group.id}`)); });
  arr(body.optionGroups).forEach((group) => { consider(group, "optionGroups"); if (!wanted.has(String(group.id))) arr(group.items).forEach((item) => consider(item, `optionGroups / ${group.id}`)); });
  return found;
}

function draftSection(body: Json, section: DraftSection): unknown {
  const pricing = (body.pricing ?? {}) as Json;
  if (section === "template") return body.template;
  if (section === "subCategories") return { subCategories: body.subCategories, subCategoryImages: body.subCategoryImages };
  if (section === "optionGroups") return body.optionGroups;
  if (section === "other") { const { template: _t, pricing: _p, optionGroups: _o, subCategories: _s, subCategoryImages: _i, ...rest } = body; void _t; void _p; void _o; void _s; void _i; return rest; }
  return pricing[section];
}

export async function getProductDraftView(client: SupabaseClient, args: { draft_id: string; view?: "summary" | "full"; sections?: DraftSection[]; ids?: string[] }, userId: string) {
  if (args.view === "full") return getProductDraft(client, args, userId);
  const record = await readOwnDraft(client, args.draft_id, true);
  // A template update "changes" draft: its small changes and which saved rows have new images.
  const changes = record.kind === "template_update" ? templateChangesPayload(record.payload) : null;
  if (changes) {
    const images = await listDraftImages(client, userId, record.id);
    const full = await getProductDraft(client, { draft_id: record.id }, userId) as Record<string, unknown>;
    return {
      id: record.id, title: record.title, status: record.status, mode: "changes",
      open_link: full.open_link ?? null,
      changes_total: changes.patches.length, changes: changes.patches,
      images: {
        rows_total: images.filter((image) => !isMcpDraftPageImage(image.row_id) && !isMcpDraftProductImage(image.row_id)).length,
        rows: images.filter((image) => !isMcpDraftPageImage(image.row_id) && !isMcpDraftProductImage(image.row_id)).map((image) => image.row_id).slice(0, 300),
        product: images.filter((image) => isMcpDraftProductImage(image.row_id)).map((image) => image.row_id),
        pages: images.filter((image) => isMcpDraftPageImage(image.row_id)).map((image) => image.row_id),
      },
    };
  }
  // Price update, template update and other drafts are small; they are always returned whole.
  if (record.kind !== "product_template") return getProductDraft(client, args, userId);
  const { body, imageHints } = splitPayload(record.payload);
  const images = await listDraftImages(client, userId, record.id);
  const report = (record.check_report ?? {}) as Json;
  return {
    id: record.id,
    title: record.title,
    status: record.status,
    brand_id: record.brand_id,
    focus: record.focus,
    open_link: record.status === "pending" ? draftLink(record.id) : null,
    outline: draftOutline(body),
    check: { summary: report.summary ?? null, warnings_total: report.warnings_total ?? null, row_counts: report.row_counts ?? undefined },
    images: {
      rows: images.filter((image) => !isMcpDraftProductImage(image.row_id) && !isMcpDraftPageImage(image.row_id)).length,
      product: images.filter((image) => isMcpDraftProductImage(image.row_id)).map((image) => image.row_id),
      pages: images.filter((image) => isMcpDraftPageImage(image.row_id)).map((image) => image.row_id),
    },
    image_hints: parseSourceImageHints(imageHints).length,
    ...(args.sections?.length ? { sections: Object.fromEntries(args.sections.map((section) => [section, draftSection(body, section)])) } : {}),
    ...(args.ids?.length ? { objects: draftObjectsById(body, args.ids) } : {}),
  };
}

// ---------- preview_product_draft ----------

const MAX_PREVIEW_MODELS = 40;

/**
 * Per model, with the same routing and accessory mapping as Apply: base price per finish, the
 * required accessory picks (item x quantity) and optional group ids, and the total with the
 * required items, per finish. image = an uploaded image exists for that row.
 */
export async function previewProductDraft(client: SupabaseClient, args: { draft_id: string; model_ids?: string[]; offset?: number }, userId: string) {
  const record = await readOwnDraft(client, args.draft_id);
  const { json } = splitPayload(record.payload);
  const parsed = parsedDraft(json);
  if (!parsed) return { ok: false as const, reason: "The draft JSON no longer passes the import checks. Read its problems with check_product_json." };
  const { draft, plan, issues } = smartSetupDraftApplyCheck(parsed);
  const imageRows = new Set((await listDraftImages(client, userId, record.id)).map((image) => image.row_id));
  const allModels = smartSetupPreviewModels(draft, plan);
  const wanted = args.model_ids?.length ? new Set(args.model_ids) : null;
  const models = allModels.filter((model) => !wanted || wanted.has(model.target.row_id));
  const start = args.offset ?? 0;
  const page = models.slice(start, start + MAX_PREVIEW_MODELS);
  return {
    ok: true as const,
    apply_blocked: issues.length > 0,
    ...(issues.length ? { blocking: issues.slice(0, 10).map((issue) => issue.text) } : {}),
    models_total: models.length,
    ...(start + page.length < models.length ? { next_offset: start + page.length } : {}),
    models: page.map((model) => {
      const columns = model.columns.length ? model.columns : [null];
      const previews = columns.map((column) => smartSetupConfigurationPreview(draft, plan, { modelKey: model.key, columnId: column?.id ?? null }));
      const first = previews[0];
      const finishLabel = (index: number) => columns[index]?.label ?? "price";
      return {
        id: model.target.row_id,
        group: model.groupName,
        name: model.label,
        currency: model.currency,
        price: Object.fromEntries(previews.map((preview, index) => [finishLabel(index), preview?.modelPrice ?? null])),
        total_with_required: Object.fromEntries(previews.map((preview, index) => [finishLabel(index), preview && preview.modelPrice !== null ? Math.round(preview.total * 100) / 100 : null])),
        required: (first?.required ?? []).map((group) => `${group.groupId}: ${group.selected.map(({ item, quantity }) => `${item.id} x${quantity}`).join(", ") || "none chosen"}${group.items.length > 1 ? ` (${group.items.length} choices)` : ""}`),
        optional: (first?.optional ?? []).map((group) => group.groupId),
        image: imageRows.has(model.target.row_id),
        ...(first?.problems.length ? { problems: first.problems.slice(0, 5) } : {}),
      };
    }),
    not_covered: draft.pricing.workstationRows.length || draft.pricing.modularGroups.length ? "Workstation and Modular rows are not previewed yet; check them in Smart Setup." : undefined,
  };
}

// ---------- edit_product_draft ----------

export type DraftPatch =
  | { op: "rename_group"; group_id: string; name: string }
  | { op: "set_price"; row_id: string; column_id?: string; price: number | null }
  | { op: "set_row_text"; row_id: string; field: "label" | "displayName" | "specification"; value: string }
  | { op: "set_applicability"; group_id: string; rules: unknown[]; role?: string; selection?: string }
  | { op: "set_sub_categories"; names: string[] }
  | { op: "set_sub_category_images"; images: Record<string, string> };

type Located = { row: Json; container: "matrix" | "base_model" | "workstation" | "modular" | "option" };

function findRow(body: Json, rowId: string): Located | null {
  const pricing = (body.pricing ?? {}) as Json;
  for (const row of arr(pricing.workstationRows)) if (row.id === rowId) return { row, container: "workstation" };
  for (const row of arr(pricing.baseModelRows)) if (row.id === rowId) return { row, container: "base_model" };
  for (const matrix of arr(pricing.priceMatrices)) for (const row of arr(matrix.rows)) if (row.id === rowId) return { row, container: "matrix" };
  for (const group of arr(pricing.modularGroups)) for (const row of [...arr((group.matrix as Json | undefined)?.rows), ...arr(group.directRows)]) if (row.id === rowId) return { row, container: "modular" };
  for (const group of arr(body.optionGroups)) for (const item of arr(group.items)) if (item.id === rowId) return { row: item, container: "option" };
  return null;
}

/** Applies patches to a copy of the draft body. Returns the changes made and the patches it could not apply. */
export function applyDraftPatches(body: Json, patches: readonly DraftPatch[]): { changed: string[]; refused: string[] } {
  const changed: string[] = [];
  const refused: string[] = [];
  const pricing = (body.pricing ?? {}) as Json;
  for (const patch of patches) {
    if (patch.op === "rename_group") {
      const group = [...arr(pricing.priceMatrices), ...arr(pricing.modularGroups), ...arr(body.optionGroups)].find((item) => item.id === patch.group_id);
      const baseRows = arr(pricing.baseModelRows).filter((row) => row.groupId === patch.group_id);
      if (group) { changed.push(`${patch.group_id}: name "${group.label ?? ""}" -> "${patch.name}"`); group.label = patch.name; }
      else if (baseRows.length) { changed.push(`${patch.group_id}: name -> "${patch.name}" (${baseRows.length} rows)`); baseRows.forEach((row) => { row.groupLabel = patch.name; }); }
      else refused.push(`rename_group: no group "${patch.group_id}".`);
    } else if (patch.op === "set_price") {
      const found = findRow(body, patch.row_id);
      if (!found) { refused.push(`set_price: no row "${patch.row_id}".`); continue; }
      const prices = found.row.prices && typeof found.row.prices === "object" ? found.row.prices as Json : null;
      if (patch.column_id) {
        if (!prices || !(patch.column_id in prices)) { refused.push(`set_price: row "${patch.row_id}" has no price column "${patch.column_id}".`); continue; }
        changed.push(`${patch.row_id} [${patch.column_id}]: ${prices[patch.column_id] ?? "none"} -> ${patch.price ?? "none"}`);
        prices[patch.column_id] = patch.price;
      } else if (prices && !("price" in found.row)) {
        refused.push(`set_price: row "${patch.row_id}" is priced by column; give column_id (${Object.keys(prices).join(", ")}).`);
      } else {
        changed.push(`${patch.row_id}: ${found.row.price ?? "none"} -> ${patch.price ?? "none"}`);
        found.row.price = patch.price;
      }
    } else if (patch.op === "set_row_text") {
      const found = findRow(body, patch.row_id);
      if (!found) { refused.push(`set_row_text: no row "${patch.row_id}".`); continue; }
      changed.push(`${patch.row_id}: ${patch.field} changed`);
      found.row[patch.field] = patch.value;
    } else if (patch.op === "set_applicability") {
      const group = arr(body.optionGroups).find((item) => item.id === patch.group_id);
      if (!group) { refused.push(`set_applicability: no option group "${patch.group_id}".`); continue; }
      const current = (group.conditionalConfiguration && typeof group.conditionalConfiguration === "object" ? group.conditionalConfiguration : {}) as Json;
      group.conditionalConfiguration = { role: patch.role ?? current.role ?? "accessory", selection: patch.selection ?? current.selection ?? "unrestricted", applicability: patch.rules };
      changed.push(`${patch.group_id}: applicability ${arr(current.applicability).length} -> ${patch.rules.length} rules`);
    } else if (patch.op === "set_sub_categories") {
      body.subCategories = patch.names;
      changed.push(`subCategories: ${patch.names.join(", ") || "(none)"}`);
    } else if (patch.op === "set_sub_category_images") {
      body.subCategoryImages = patch.images;
      changed.push(`subCategoryImages: ${Object.entries(patch.images).map(([sub, image]) => `${sub} = ${image}`).join(", ") || "(none)"}`);
    }
  }
  return { changed, refused };
}

const warningKey = (warning: { where: string; message: string }) => `${warning.where}\u0000${warning.message}`;

/**
 * Small changes by id. The draft keeps its id, so uploaded images stay. Saves only when the result
 * still passes check_product_json; returns only what changed and warnings that are new.
 */
export async function editProductDraft(client: SupabaseClient, args: { draft_id: string; patches: DraftPatch[] }) {
  const record = await readOwnDraft(client, args.draft_id);
  if (record.status !== "pending") return { saved: false as const, reason: "This draft is no longer pending, so it can't be changed. Save a new draft." };
  const { json, imageHints, body } = splitPayload(structuredClone(record.payload));
  const { changed, refused } = applyDraftPatches(body, args.patches);
  if (!changed.length) return { saved: false as const, reason: "Nothing was changed.", refused };
  const report = await checkProductJson(client, { json: JSON.stringify(json), brand_id: record.brand_id ?? undefined });
  if (report.status !== "ok") return { saved: false as const, reason: "After these changes the JSON does not pass the app's checks, so nothing was saved.", changed, refused, blocking: report.blocking, blocking_total: report.blocking_total };

  const before = new Set(((record.check_report as { warnings?: Array<{ where: string; message: string }> } | null)?.warnings ?? []).map(warningKey));
  const payload = imageHints === undefined ? json : { ...json, imageHints };
  const { data, error } = await client.rpc("mcp_save_draft", {
    p_kind: "product_template",
    p_title: record.title,
    p_payload: payload,
    p_check_report: { warnings_total: report.warnings_total, warnings: report.warnings, summary: report.summary ?? null, row_counts: report.row_counts ?? null },
    p_brand_id: record.brand_id,
    p_focus: record.focus,
    p_draft_id: record.id,
  });
  if (error || typeof data !== "string") {
    console.error("[mcp] draft write failed", { what: "edit draft", code: error?.code });
    throw new Error("Could not save the changes to the draft.");
  }
  return {
    saved: true as const,
    draft_id: record.id,
    changed,
    ...(refused.length ? { refused } : {}),
    new_warnings: report.warnings.filter((warning) => !before.has(warningKey(warning))),
    rows: report.summary ? { rows_in: report.summary.rows_in, rows_to_template: report.summary.rows_to_template } : undefined,
    open_link: draftLink(record.id),
  };
}
