import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { unwrap, trim, MAX_ROWS } from "./format";
import { parseSmartProductJsonImport } from "../products/smart-product-json-import";
import { initialSmartSetupReviewSubgroups, smartSetupDraftApplyCheck } from "../products/smart-setup-apply-gate";
import { createReviewedProductTemplateDraft, reviewedProductTemplateDraftForApply } from "../products/smart-product-review";
import { canonicalSubgroupsForSmartSetupApply, pendingRowImagesForSmartSetupApply, reviewedRowImageKey } from "../products/smart-product-row-images";
import { headlessSmartSetupSave, savedTemplateSmartWorkspace, type SavedTemplatePricingColumns } from "../products/headless-template-pricing";
import type { ProductTemplateDraft } from "../products/product-template-draft";
import type { SmartSetupReviewRoutingPlan } from "../products/smart-product-review-routing";
import { claudeRowImageTargets } from "../products/template-change-images";
import { applyTemplateAdditions, type AdditionChoice } from "../products/template-additions";
import { applyTemplateChangePatches, isRowChangePatch, renameReviewRoutes, templateChangeKey, templateChangesPayload, type TemplateChangePatch } from "../products/template-change-patches";
import { isProductChangePatch, planProductChanges, productPhotoSlotField, resolveSubCategory, type ProductChangeCategory, type ProductChangePatch } from "../products/template-product-changes";
import { isApplicabilityPatch, planApplicabilityChanges } from "../products/template-applicability-changes";
import { resolveImportedSubCategories } from "../products/template-sub-categories";
import { draftSubCategoryImageChoices } from "../products/template-category-images";
import { mergeManufacturerFinishGuidance, normalizeManufacturerFinishGuidance } from "../products/manufacturer-finish-guidance";
import { resolveProductTemplatePricingRowIdentity, productTemplateRowReferencePath } from "../products/product-template-row-references";
import { MCP_DRAFT_IMAGE_BUCKET, detectMcpDraftImageType, isMcpDraftPageImage, isMcpDraftProductImage, mcpDraftImageFolder, mcpDraftProductImageOrder, latestMcpDraftImages, type McpDraftImageType } from "../products/mcp-draft-images";
import { productChangeContext } from "./template-product-context";
import { normalizeCurrency } from "../currencies";

/**
 * apply_draft: Claude saves one of the person's pending drafts into the Product Library, after a preview in the chat and
 * their yes there. A new product draft is saved as Add template does; a template update "changes" draft as Save Changes
 * does. The pricing comes from the form's own save code run without a browser (lib/products/headless-template-pricing.ts),
 * so the result is what the app would save. One database function writes it, keeps a copy of what it replaced and logs it;
 * undo_claude_change puts it back (a new product is archived, never deleted). Saved rows are never removed.
 */

const SLOT_FIELDS = Array.from({ length: 20 }, (_value, index) => `proposed_image_url_${index + 1}`);
const TEMPLATE_COLUMNS = ["id", "brand_id", "main_category_id", "sub_category_id", "template_code", "template_name", "internal_selection_name", "item_code", "description", "default_specification", "material_suggestions", "origin", "supplier_name", "default_image_url", "reference_image_url", "image_settings", ...SLOT_FIELDS, "desking_size_pricing", "variant_pricing", "category_pricing", "accessory_pricing", "unit_label", "currency", "default_unit_price", "price_notes", "is_active", "updated_at", "pricing_version", "last_price_checked_at"].join(",");
const DEFAULT_IMAGE_SETTINGS = { fit: "contain", zoom: 1, positionX: 50, positionY: 50 } as const;
const PRODUCT_IMAGES_BUCKET = "product-images";

type Json = Record<string, unknown>;
type TemplateRow = Json & { id: string; brand_id: string; template_name: string; updated_at: string; pricing_version: number | string; is_active: boolean; image_settings: Json | null; last_price_checked_at: string | null };
type DraftRow = { id: string; kind: string; status: string; title: string; brand_id: string | null; payload: unknown; target_record_id: string | null; created_by: string; updated_at: string };

/** A picture Claude cropped into the draft that goes onto a row of the product. */
type RowPicture = { rowId: string; pricingType: string; groupId: string; label: string; replaces: boolean };
type ProductPhoto = { slot: number; photo: string; replaces: boolean };

export type ApplyDraftArgs = {
  draft_id: string;
  /** New product drafts: the brand, when the draft has none. */
  brand_id?: string;
  /** New product drafts: the main category, when the draft's sub categories don't settle it. */
  main_category_id?: string;
  /** Changes drafts: use only these changes (keys from the preview). Default: all. */
  change_keys?: string[];
  /** Changes drafts: only these row photos (row ids). Default: every photo for a row that has no picture yet. */
  photo_row_ids?: string[];
  /** Changes drafts: also replace row pictures that are saved already (default false, as in the app). */
  replace_saved_pictures?: boolean;
};

type Plan = {
  draft: DraftRow;
  newProduct: boolean;
  template: TemplateRow | null;
  templateId: string | null;
  columns: Json;
  side: { extra_sub_ids?: string[]; category_images?: Array<{ sub_category_id: string; image_slot: string }> };
  rowPictures: RowPicture[];
  productPhotos: ProductPhoto[];
  problems: string[];
  notes: string[];
  report: Json;
};

const asArray = (value: unknown) => (Array.isArray(value) ? value : []);
const isUuid = (value: unknown) => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

async function readOwnPendingDraft(client: SupabaseClient, draftId: string, userId: string): Promise<DraftRow> {
  const { data, error } = await client.from("mcp_drafts").select("id,kind,status,title,brand_id,payload,target_record_id,created_by,updated_at").eq("id", draftId).maybeSingle<DraftRow>();
  if (error) { console.error("[mcp] read failed", { what: "draft to apply", code: error.code }); throw new Error("Could not read the draft."); }
  if (!data || data.created_by !== userId) throw new Error("Draft not found, or it is not yours.");
  if (data.status !== "pending") throw new Error("This draft is no longer pending (already saved or discarded).");
  if (data.kind !== "product_template" && data.kind !== "template_update") throw new Error("apply_draft saves new product drafts and template update changes drafts only.");
  return data;
}

async function readTemplate(client: SupabaseClient, templateId: string): Promise<TemplateRow> {
  const row = unwrap(await client.from("product_templates").select(TEMPLATE_COLUMNS).eq("id", templateId).maybeSingle(), "the product") as TemplateRow | null;
  if (!row) throw new Error("No product with that id is visible to you.");
  return row;
}

async function brandCategories(client: SupabaseClient, brandId: string) {
  return (unwrap(await client.from("product_categories").select("id,name,parent_id,brand_id").eq("brand_id", brandId), "the categories") ?? []) as Array<ProductChangeCategory & { brand_id: string }>;
}

/** The draft's own pictures (latest of each row id), with the storage object name. */
async function draftPictures(client: SupabaseClient, userId: string, draftId: string) {
  const { data, error } = await client.storage.from(MCP_DRAFT_IMAGE_BUCKET).list(mcpDraftImageFolder(userId, draftId), { limit: 1000 });
  if (error || !data) return [];
  return latestMcpDraftImages(data.map((file) => file.name)).filter((image) => !isMcpDraftPageImage(image.rowId)).map((image) => ({ rowId: image.rowId, name: image.name }));
}

function savedColumns(row: Json | null): SavedTemplatePricingColumns | null {
  return row ? { desking_size_pricing: row.desking_size_pricing, variant_pricing: row.variant_pricing, category_pricing: row.category_pricing, accessory_pricing: row.accessory_pricing } : null;
}

const TEXT_FIELDS = ["template_name", "internal_selection_name", "template_code", "item_code", "description", "default_specification", "origin", "supplier_name", "currency"] as const;
const textOf = (value: unknown) => (typeof value === "string" ? value : value === null || value === undefined ? "" : String(value));

/** Places row photos on the rows of the reviewed draft as Smart Setup does, and finds each row's saved group. */
function placeRowPictures(reviewed: ProductTemplateDraft, plan: SmartSetupReviewRoutingPlan, images: Array<{ rowId: string }>, columns: SavedTemplatePricingColumns) {
  const { targets, notPlaced } = claudeRowImageTargets(reviewed, images.map((image) => ({ rowId: image.rowId, url: "" })), {});
  const staged = Object.fromEntries(targets.map((target) => [reviewedRowImageKey(target.sourceKey, target.rowId), { file: target.rowId, previewUrl: "", sourceKey: target.sourceKey, sourceRowId: target.rowId }]));
  const pending = pendingRowImagesForSmartSetupApply(reviewed, plan, staged);
  const labels = new Map(targets.map((target) => [target.rowId, target.label]));
  const pictures: RowPicture[] = [];
  const lost: string[] = [...notPlaced];
  for (const item of pending) {
    const identity = resolveProductTemplatePricingRowIdentity({ deskingSizePricing: columns.desking_size_pricing, variantPricing: columns.variant_pricing, categoryPricing: columns.category_pricing, accessoryPricing: columns.accessory_pricing }, item.pricingType, item.rowId);
    if (!identity) { lost.push(item.rowId); continue; }
    pictures.push({ rowId: item.rowId, pricingType: item.pricingType, groupId: identity.groupId, label: labels.get(item.rowId) ?? item.rowId, replaces: false });
  }
  return { pictures, lost };
}

// ---------- what changes: a comparison of the saved and the new columns ----------

type FlatRow = { section: string; group: string; row: Json };
const SECTION_NAMES: Record<string, string> = { desking_size_pricing: "Workstation", variant_pricing: "Base / Model", category_pricing: "Matrix / Modular", accessory_pricing: "Accessories" };

function flatRows(columns: SavedTemplatePricingColumns | null) {
  const rows = new Map<string, FlatRow>();
  const groups = new Map<string, Json>();
  for (const [section, value] of Object.entries(columns ?? {})) {
    for (const entry of asArray(value) as Json[]) {
      if (!entry || typeof entry !== "object") continue;
      if (Array.isArray(entry.items)) {
        groups.set(`${section}:${String(entry.id)}`, entry);
        for (const row of entry.items as Json[]) if (row && typeof row.id === "string") rows.set(`${section}:${row.id}`, { section, group: String(entry.group_name ?? entry.id ?? ""), row });
      } else if (typeof entry.id === "string") rows.set(`${section}:${entry.id}`, { section, group: "", row: entry });
    }
  }
  return { rows, groups };
}

/** JSON with sorted keys: saved jsonb has no key order, so only values count. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value as Json).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Json)[key])}`).join(",")}}`;
  return JSON.stringify(value ?? null);
}
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const rowName = (row: Json) => String(row.display_name ?? row.variant_name ?? row.item_name ?? row.label ?? row.id ?? "");
const PRICE_FIELDS = ["price", "default_price", "additional_price"] as const;

/** What the save changes in the pricing, by row id: added, priced differently, switched on/off, other fields. Rows that would disappear are problems. */
export function pricingChanges(before: SavedTemplatePricingColumns | null, after: SavedTemplatePricingColumns) {
  const old = flatRows(before);
  const next = flatRows(after);
  const added: Json[] = [];
  const prices: Json[] = [];
  const switched: Json[] = [];
  const edited: Json[] = [];
  const removed: string[] = [];
  for (const [key, entry] of next.rows) {
    const previous = old.rows.get(key);
    const where = { section: SECTION_NAMES[entry.section] ?? entry.section, group: entry.group, item: rowName(entry.row) };
    if (!previous) { added.push({ ...where, id: entry.row.id, ...(entry.row.price !== undefined ? { price: entry.row.price } : {}), ...(entry.row.prices ? { prices: entry.row.prices } : {}), ...(entry.row.default_price !== undefined ? { price: entry.row.default_price } : {}), ...(entry.row.is_active === false ? { on: false } : {}) }); continue; }
    for (const field of PRICE_FIELDS) {
      if (!same(previous.row[field], entry.row[field]) && (previous.row[field] !== undefined || entry.row[field] !== undefined)) prices.push({ ...where, column: field === "price" ? null : field, old_price: previous.row[field] ?? null, new_price: entry.row[field] ?? null, currency: entry.row.currency ?? null });
    }
    const oldPrices = (previous.row.prices ?? {}) as Json;
    const newPrices = (entry.row.prices ?? {}) as Json;
    for (const column of new Set([...Object.keys(oldPrices), ...Object.keys(newPrices)])) {
      if (!same(oldPrices[column], newPrices[column])) prices.push({ ...where, column, old_price: oldPrices[column] ?? null, new_price: newPrices[column] ?? null, currency: entry.row.currency ?? null });
    }
    if ((previous.row.is_active !== false) !== (entry.row.is_active !== false)) switched.push({ ...where, on: entry.row.is_active !== false });
    const fields = [...new Set([...Object.keys(previous.row), ...Object.keys(entry.row)])].filter((field) => !["prices", "is_active", ...PRICE_FIELDS].includes(field) && !same(previous.row[field], entry.row[field]));
    if (fields.length) edited.push({ ...where, fields: fields.map((field) => field === "price_components" ? "parts (price_components)" : field === "supplier_price_list_code" ? "supplier code" : field) });
  }
  for (const [key, entry] of old.rows) if (!next.rows.has(key)) removed.push(`${SECTION_NAMES[entry.section] ?? entry.section}: ${rowName(entry.row)} (${String(entry.row.id)})`);
  const groupChanges: Json[] = [];
  for (const [key, group] of next.groups) {
    const previous = old.groups.get(key);
    if (!previous) { groupChanges.push({ group: group.group_name ?? group.id, change: "new group" }); continue; }
    const fields = [...new Set([...Object.keys(previous), ...Object.keys(group)])].filter((field) => field !== "items" && !same(previous[field], group[field]));
    if (fields.length) groupChanges.push({ group: group.group_name ?? group.id, change: fields.map((field) => field === "conditional_configuration" ? "rules" : field).join(", ") });
  }
  return { added, prices, switched, edited, removed, groupChanges };
}

// ---------- plans ----------

async function planNewProduct(client: SupabaseClient, draft: DraftRow, userId: string, args: ApplyDraftArgs): Promise<Plan> {
  const problems: string[] = [];
  const notes: string[] = [];
  const { imageHints: _hints, ...json } = (draft.payload && typeof draft.payload === "object" && !Array.isArray(draft.payload) ? draft.payload : {}) as Json;
  void _hints;
  const parsed = parseSmartProductJsonImport(JSON.stringify(json));
  if (parsed.kind !== "valid" || !parsed.validation.draft) throw new Error("The draft JSON no longer passes the import checks. Check it with check_product_json and save it again.");
  const check = smartSetupDraftApplyCheck(parsed.validation.draft);
  if (check.issues.length) problems.push(...check.issues.slice(0, 10).map((issue) => `Smart Setup would block Apply: ${issue.text}`));
  const reviewed = check.draft;
  const plan = check.plan;
  const assignments = canonicalSubgroupsForSmartSetupApply(reviewed, plan, initialSmartSetupReviewSubgroups(reviewed, "import"));
  let saved: ReturnType<typeof headlessSmartSetupSave> | null = null;
  try { if (!check.issues.length) saved = headlessSmartSetupSave(null, { draft: reviewedProductTemplateDraftForApply(reviewed), plan, subgroupAssignments: assignments }); }
  catch (error) { problems.push(`The app's save refuses this draft: ${error instanceof Error ? error.message : "unknown error"}`); }

  const brandId = args.brand_id ?? draft.brand_id;
  if (!isUuid(brandId)) problems.push("Give brand_id: the draft has no brand.");
  const brand = isUuid(brandId) ? unwrap(await client.from("brands").select("id,name,default_currency").eq("id", brandId!).maybeSingle(), "the brand") as { id: string; name: string; default_currency: string | null } | null : null;
  if (isUuid(brandId) && !brand) problems.push("No brand with that id is visible to you.");
  const categories = brand ? await brandCategories(client, brand.id) : [];
  const applyDraft = saved?.applyDraft ?? reviewed;
  const subNames = applyDraft.subCategories ?? [];

  // Main category: given, or the parent of the draft's sub categories when that is one main only.
  let mainId = args.main_category_id ?? "";
  if (mainId && !categories.some((category) => category.id === mainId && !category.parent_id)) problems.push("main_category_id is not a main category of this brand.");
  if (!mainId && brand) {
    const parents = new Set(subNames.map((name) => resolveSubCategory(name, { brandId: brand.id, categories })).flatMap((found) => "id" in found ? [categories.find((category) => category.id === found.id)?.parent_id ?? ""] : []).filter(Boolean));
    if (parents.size === 1) mainId = [...parents][0]; else problems.push("Give main_category_id: the draft's sub categories don't point to one main category.");
  }
  const subs = brand ? resolveImportedSubCategories(subNames, { mainId, brandId: brand.id, categories }) : { ids: [], warnings: [] };
  notes.push(...subs.warnings);
  const parentOf = new Map(categories.map((category) => [category.id, category.parent_id]));
  const primary = subs.ids.find((id) => parentOf.get(id) === mainId) ?? null;
  const extras = subs.ids.filter((id) => id !== primary);

  const pictures = await draftPictures(client, userId, draft.id);
  const productPictures = pictures.filter((picture) => isMcpDraftProductImage(picture.rowId)).sort((a, b) => mcpDraftProductImageOrder(a.rowId) - mcpDraftProductImageOrder(b.rowId)).slice(0, 20);
  const productPhotos: ProductPhoto[] = productPictures.map((picture, index) => ({ slot: index + 1, photo: picture.rowId, replaces: false }));
  const imageChoices = brand ? draftSubCategoryImageChoices(applyDraft.subCategoryImages, productPictures.map((picture) => picture.rowId), (name) => resolveImportedSubCategories([name], { mainId, brandId: brand.id, categories }).ids[0]) : {};
  const selected = new Set([primary, ...extras].filter(Boolean));
  const categoryImages = Object.entries(imageChoices).filter(([subId]) => selected.has(subId)).map(([subId, field]) => ({ sub_category_id: subId, image_slot: field }));
  const rowPlacement = saved ? placeRowPictures(reviewed, plan, pictures.filter((picture) => !isMcpDraftProductImage(picture.rowId)), saved.columns) : { pictures: [], lost: [] };
  if (rowPlacement.lost.length) notes.push(`${rowPlacement.lost.length} row photo${rowPlacement.lost.length === 1 ? "" : "s"} match no single row and are left out: ${rowPlacement.lost.slice(0, 10).join(", ")}.`);

  const template = applyDraft.template;
  const text = (value: string | null | undefined) => (value?.trim() ? value.trim() : null);
  const imageSettings = Object.fromEntries(productPhotos.map((photo) => [productPhotoSlotField(photo.slot), DEFAULT_IMAGE_SETTINGS]));
  const columns: Json = {
    brand_id: brand?.id ?? null,
    main_category_id: mainId || null,
    sub_category_id: primary,
    template_name: text(template.templateName),
    template_code: text(template.templateCode),
    item_code: text(template.itemCode),
    internal_selection_name: text(template.internalSelectionName),
    description: text(template.description),
    default_specification: text(template.specification),
    origin: text(template.origin),
    supplier_name: text(template.supplierName),
    material_suggestions: normalizeManufacturerFinishGuidance(JSON.parse(JSON.stringify(mergeManufacturerFinishGuidance([], applyDraft.materialSuggestions ?? [])))),
    currency: normalizeCurrency(brand?.default_currency ?? undefined),
    unit_label: "Pc",
    default_unit_price: 0,
    price_notes: null,
    reference_image_url: null,
    image_settings: imageSettings,
    ...(saved ? saved.columns : {}),
  };
  if (!columns.template_name) problems.push("The draft has no product name (template.templateName).");
  if (saved?.messages.length) notes.push(...saved.messages.slice(0, 10));
  if (applyDraft.linkedFamilySuggestions?.length) notes.push("The draft suggests linked products. They are not linked by this save; use preview_template_links after it.");
  const changes = saved ? pricingChanges(null, saved.columns) : null;
  return {
    draft, newProduct: true, template: null, templateId: null, columns,
    side: { ...(extras.length ? { extra_sub_ids: extras } : {}), ...(categoryImages.length ? { category_images: categoryImages } : {}) },
    rowPictures: rowPlacement.pictures, productPhotos, problems, notes,
    report: {
      action: "Creates a new product",
      product: columns.template_name, brand: brand?.name ?? null,
      main_category: categories.find((category) => category.id === mainId)?.name ?? null,
      sub_categories: [primary, ...extras].filter(Boolean).map((id) => categories.find((category) => category.id === id)?.name ?? id),
      rows_added: changes?.added.length ?? 0,
      rows_preview: changes?.added.slice(0, MAX_ROWS) ?? [],
      option_groups: asArray((saved?.columns.accessory_pricing)).length,
      row_photos: rowPlacement.pictures.length,
      product_photos: productPhotos.length,
    },
  };
}

function selectedPatches(patches: TemplateChangePatch[], keys: string[] | undefined) {
  if (!keys?.length) return { chosen: patches, unknown: [] as string[] };
  const wanted = new Set(keys);
  const known = new Set(patches.map(templateChangeKey));
  return { chosen: patches.filter((patch) => wanted.has(templateChangeKey(patch))), unknown: keys.filter((key) => !known.has(key)) };
}

async function planChanges(client: SupabaseClient, draft: DraftRow, userId: string, args: ApplyDraftArgs): Promise<Plan> {
  const problems: string[] = [];
  const notes: string[] = [];
  const payload = templateChangesPayload(draft.payload);
  if (!payload) throw new Error("This template update draft holds a whole product JSON (Selected Sections review). apply_draft saves changes drafts only; open its link in the app, or save the changes as a changes draft.");
  if (!draft.target_record_id) throw new Error("This draft has no product.");
  const template = await readTemplate(client, draft.target_record_id);
  const saved = savedColumns(template)!;
  const texts = Object.fromEntries(TEXT_FIELDS.map((field) => [field, textOf(template[field])]));
  const workspace = savedTemplateSmartWorkspace(saved, texts);
  if (workspace.idGaps.rows || workspace.idGaps.groups) throw new Error("Some rows of this product have no saved id yet. Ask the person to open the product and press Save Changes once.");

  const { chosen, unknown } = selectedPatches(payload.patches, args.change_keys);
  if (unknown.length) problems.push(`Unknown change keys: ${unknown.slice(0, 10).join(", ")}.`);
  const reviewed = createReviewedProductTemplateDraft(workspace.draft);
  const plan = structuredClone(workspace.plan);
  const body = structuredClone(reviewed) as unknown as Json;
  const rowResult = applyTemplateChangePatches(body, chosen.filter(isRowChangePatch));
  renameReviewRoutes(plan.routes, chosen);
  const rulePatches = chosen.filter(isApplicabilityPatch);
  const rules = rulePatches.length ? planApplicabilityChanges(reviewed, workspace.plan.routes, rulePatches) : { lines: [], refused: [], results: [] };
  const next = body as unknown as ProductTemplateDraft;
  if (rules.results.length) {
    next.optionGroups = next.optionGroups.map((group) => { const rule = rules.results.find((item) => item.groupId === group.id); return rule ? { ...group, conditionalConfiguration: rule.conditionalConfiguration } : group; });
    plan.routes = plan.routes.map((route) => { const rule = rules.results.find((item) => route.key === `option:${item.groupId}`); return rule ? { ...route, accessory: rule.accessory } : route; });
  }
  // Add More JSON parts, after the small changes, exactly as the app's dialog adds them.
  let final = next, finalPlan = plan;
  const additions = payload.additions ?? [];
  if (additions.length) {
    try {
      const added = applyTemplateAdditions(next, plan, additions.map((item) => ({ json: item.json, groups: item.groups as AdditionChoice[] | undefined })));
      problems.push(...added.problems);
      final = added.draft; finalPlan = added.plan;
    } catch (error) { problems.push(`Added JSON can't be used: ${error instanceof Error ? error.message : "unknown error"}`); }
  }
  const pictures = await draftPictures(client, userId, draft.id);
  const uploaded = pictures.map((picture) => picture.rowId);
  const productPatches = chosen.filter((patch): patch is ProductChangePatch => isProductChangePatch(patch));
  const context = productPatches.length ? await productChangeContext(client, template.id, uploaded) : null;
  const product = context ? planProductChanges(productPatches, context) : { lines: [], refused: [], plan: { subCategoryIds: null, photos: [], subCategoryImages: {} } };
  problems.push(...[...rowResult.refused, ...rules.refused, ...product.refused].map((reason) => `Change refused: ${reason}`));

  let result: ReturnType<typeof headlessSmartSetupSave> | null = null;
  try {
    result = headlessSmartSetupSave(saved, { draft: reviewedProductTemplateDraftForApply(final), plan: finalPlan, subgroupAssignments: canonicalSubgroupsForSmartSetupApply(final, finalPlan, workspace.subgroups ?? {}), snapshotTexts: texts });
  } catch (error) { problems.push(`The app's save refuses these changes: ${error instanceof Error ? error.message : "unknown error"}`); }

  // Row photos: rows without a picture by default; saved pictures only when asked, as the app's Use ticked.
  const existingRefs = (unwrap(await client.from("product_template_row_references").select("pricing_type,group_id,row_id").eq("template_id", template.id), "the row pictures") ?? []) as Array<{ pricing_type: string; group_id: string; row_id: string }>;
  const rowImages = pictures.filter((picture) => !isMcpDraftProductImage(picture.rowId));
  const placement = result ? placeRowPictures(additions.length ? final : reviewed, additions.length ? finalPlan : workspace.plan, rowImages, result.columns) : { pictures: [], lost: [] };
  const wantedPhotos = args.photo_row_ids?.length ? new Set(args.photo_row_ids) : null;
  const rowPictures = placement.pictures.map((picture) => ({ ...picture, replaces: existingRefs.some((ref) => ref.pricing_type === picture.pricingType && ref.group_id === picture.groupId && ref.row_id === picture.rowId) }))
    .filter((picture) => wantedPhotos ? wantedPhotos.has(picture.rowId) : (!picture.replaces || args.replace_saved_pictures === true));
  const leftOutReplacements = placement.pictures.length - rowPictures.length;
  if (placement.lost.length) notes.push(`${placement.lost.length} row photo${placement.lost.length === 1 ? "" : "s"} match no single row and are left out: ${placement.lost.slice(0, 10).join(", ")}.`);
  if (leftOutReplacements > 0 && !wantedPhotos) notes.push(`${leftOutReplacements} photo${leftOutReplacements === 1 ? " is" : "s are"} for rows that already have a picture and ${leftOutReplacements === 1 ? "is" : "are"} left out, as in the app. Give replace_saved_pictures true (or photo_row_ids) to replace them.`);

  const columns: Json = { ...(result?.columns ?? {}) };
  const side: Plan["side"] = {};
  const productPhotos: ProductPhoto[] = product.plan.photos.map((photo) => ({ ...photo, replaces: Boolean(context?.slotFilled[photo.slot - 1]) }));
  if (productPhotos.length) {
    const settings = { ...((template.image_settings ?? {}) as Json) };
    for (const field of SLOT_FIELDS) delete settings[`${field}_path`];
    for (const photo of productPhotos) settings[productPhotoSlotField(photo.slot)] = DEFAULT_IMAGE_SETTINGS;
    columns.image_settings = settings;
  }
  if (product.plan.subCategoryIds && context) {
    const [primary, ...extras] = product.plan.subCategoryIds;
    const parentOf = new Map(context.categories.map((category) => [category.id, category.parent_id]));
    if (parentOf.get(primary) === template.main_category_id) columns.sub_category_id = primary;
    side.extra_sub_ids = extras;
  }
  if (Object.keys(product.plan.subCategoryImages).length && context) {
    const finalSubs = product.plan.subCategoryIds ?? context.subCategoryIds;
    const choices = { ...context.categoryImages, ...Object.fromEntries(Object.entries(product.plan.subCategoryImages).map(([subId, slot]) => [subId, productPhotoSlotField(slot)])) };
    side.category_images = Object.entries(choices).filter(([subId]) => finalSubs.includes(subId)).map(([subId, field]) => ({ sub_category_id: subId, image_slot: field }));
  } else if (product.plan.subCategoryIds && context) {
    // The sub categories change: keep the photo choices of the ones that stay (the form only saves selected ones).
    const finalSubs = product.plan.subCategoryIds;
    side.category_images = Object.entries(context.categoryImages).filter(([subId]) => finalSubs.includes(subId)).map(([subId, field]) => ({ sub_category_id: subId, image_slot: field }));
  }

  const changes = result ? pricingChanges(saved, result.columns) : null;
  if (changes?.removed.length) problems.push(`These saved rows would be removed, and Claude never removes rows: ${changes.removed.slice(0, 10).join("; ")}.`);
  const lines = [...product.lines, ...rowResult.lines, ...rules.lines];
  if (!chosen.length && !rowPictures.length && !additions.length) problems.push("Nothing to save: no changes, added JSON or photos are chosen.");
  const pricesChanged = Boolean(changes?.prices.length);
  return {
    draft, newProduct: false, template, templateId: template.id, columns, side, rowPictures, productPhotos, problems, notes,
    report: {
      action: "Updates a saved product",
      product: template.template_name,
      changes_total: lines.length,
      changes: lines.slice(0, MAX_ROWS).map((line) => ({ key: line.key, what: line.what, where: line.where, current: line.current, new: line.new })),
      all_change_keys: payload.patches.map(templateChangeKey),
      ...(additions.length ? { added_json: additions.length, added_json_note: "Rows, groups and rules from the added JSON are saved as the app's Add More JSON adds them; see rows_added and groups_changed." } : {}),
      sections_saved: result?.changedSections ?? [],
      ...(changes ? {
        rows_added: changes.added.slice(0, MAX_ROWS), prices_changed: changes.prices.slice(0, MAX_ROWS), prices_changed_total: changes.prices.length,
        rows_switched: changes.switched.slice(0, MAX_ROWS), rows_edited: changes.edited.slice(0, MAX_ROWS), groups_changed: changes.groupChanges.slice(0, MAX_ROWS),
      } : {}),
      row_photos: rowPictures.map((picture) => ({ row: picture.label, replaces_saved_picture: picture.replaces })),
      product_photos: productPhotos.map((photo) => ({ slot: `Image ${photo.slot}`, photo: photo.photo, replaces_saved_photo: photo.replaces })),
      price_check: pricesChanged ? `Prices change. The last price check (${template.last_price_checked_at ?? "never"}) is not changed by this save; check the product again when the new prices are final.` : "No price changes.",
    },
  };
}

async function buildPlan(client: SupabaseClient, userId: string, args: ApplyDraftArgs) {
  const draft = await readOwnPendingDraft(client, args.draft_id, userId);
  return draft.kind === "product_template" ? planNewProduct(client, draft, userId, args) : planChanges(client, draft, userId, args);
}

function planToken(plan: Plan): string {
  const basis = { draft: plan.draft.id, draft_updated: plan.draft.updated_at, template: plan.templateId, template_updated: plan.template?.updated_at ?? null, columns: plan.columns, side: plan.side, pictures: plan.rowPictures, photos: plan.productPhotos };
  return createHash("sha256").update(JSON.stringify(basis)).digest("hex").slice(0, 16);
}

/** preview_apply_draft: what apply_draft would save. Changes nothing. */
export async function previewApplyDraft(client: SupabaseClient, args: ApplyDraftArgs, userId: string) {
  const plan = await buildPlan(client, userId, args);
  const ready = !plan.problems.length;
  return {
    draft_id: plan.draft.id,
    title: plan.draft.title,
    ...plan.report,
    ...(plan.problems.length ? { problems: plan.problems.slice(0, MAX_ROWS) } : {}),
    ...(plan.notes.length ? { notes: plan.notes.slice(0, MAX_ROWS).map((note) => trim(note, 400)) } : {}),
    preview_token: ready ? planToken(plan) : null,
    undo: plan.newProduct ? "undo_claude_change archives the new product (it is never deleted), if nobody saved it since." : "undo_claude_change puts the product's old pricing, details, sub categories and pictures back, if nobody saved it since.",
    next_step: ready
      ? "Show the person what is saved (product, new rows, every price change with old and new, rows switched off, photos and anything in notes) and wait for a clear yes in the chat. Price changes need their own clear yes. Then call apply_draft with the same arguments, this preview_token and confirmed true."
      : "Nothing can be saved while there are problems. Fix the draft (edit_product_draft / edit_template_update_draft) or the arguments and preview again.",
  };
}

const PICTURE_TYPES: Record<McpDraftImageType, "webp" | "png" | "jpg"> = { "image/webp": "webp", "image/png": "png", "image/jpeg": "jpg" };

/** Copies one draft picture into product-images (add only; nothing is replaced in storage). */
async function draftPictureNames(client: SupabaseClient, userId: string, draftId: string) {
  const { data: files } = await client.storage.from(MCP_DRAFT_IMAGE_BUCKET).list(mcpDraftImageFolder(userId, draftId), { limit: 1000 });
  return (files ?? []).map((file) => file.name);
}

/** Runs the copies a few at a time: one by one, about 95 photos passed the request time limit (502). */
async function inBatches<T, R>(items: readonly T[], size: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let start = 0; start < items.length; start += size) results.push(...await Promise.all(items.slice(start, start + size).map(run)));
  return results;
}

async function copyPicture(client: SupabaseClient, userId: string, draftId: string, rowId: string, target: (fileName: string, type: McpDraftImageType) => string, names?: readonly string[]) {
  const folder = mcpDraftImageFolder(userId, draftId);
  const latest = latestMcpDraftImages([...(names ?? await draftPictureNames(client, userId, draftId))]).find((image) => image.rowId === rowId);
  if (!latest) throw new Error(`The photo for ${rowId} is no longer in the draft.`);
  const { data: blob, error } = await client.storage.from(MCP_DRAFT_IMAGE_BUCKET).download(`${folder}/${latest.name}`);
  if (error || !blob) throw new Error(`The photo for ${rowId} could not be read.`);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const type = detectMcpDraftImageType(bytes);
  if (!type) throw new Error(`The photo for ${rowId} is not a picture the app takes.`);
  const fileName = `claude-${draftId}-${randomBytes(6).toString("hex")}.${PICTURE_TYPES[type]}`;
  const path = target(fileName, type);
  const upload = await client.storage.from(PRODUCT_IMAGES_BUCKET).upload(path, bytes, { contentType: type, cacheControl: "3600", upsert: false });
  if (upload.error) { console.error("[mcp] picture copy failed", { what: "apply draft picture", message: upload.error.message }); throw new Error(`The photo for ${rowId} could not be saved to the product.`); }
  return path;
}

/** apply_draft: saves the previewed draft. */
export async function applyDraft(client: SupabaseClient, args: ApplyDraftArgs & { preview_token: string; confirmed: boolean }, userId: string) {
  if (args.confirmed !== true) throw new Error("Show preview_apply_draft to the person and call again with confirmed true only after their yes in the chat.");
  const plan = await buildPlan(client, userId, args);
  if (plan.problems.length) throw new Error("The draft has problems now. Preview again. Nothing was saved.");
  if (planToken(plan) !== args.preview_token) throw new Error("The draft or the product changed after the preview. Preview again and show the person the new list. Nothing was saved.");
  const templateId = plan.templateId ?? randomUUID();
  const columns: Json = { ...plan.columns };

  // Pictures first (files only): if any fails, nothing is written to the product.
  const names = plan.rowPictures.length || plan.productPhotos.length ? await draftPictureNames(client, userId, plan.draft.id) : [];
  const rowPictures: Array<{ pricing_type: string; group_id: string; row_id: string; storage_path: string }> = await inBatches(plan.rowPictures, 8, async (picture) => {
    const path = await copyPicture(client, userId, plan.draft.id, picture.rowId, (fileName, type) => productTemplateRowReferencePath(templateId, picture.pricingType as never, picture.groupId, picture.rowId, fileName.replace(/\.(webp|png|jpg)$/, ""), type), names);
    return { pricing_type: picture.pricingType, group_id: picture.groupId, row_id: picture.rowId, storage_path: path };
  });
  for (const photo of plan.productPhotos) {
    const path = await copyPicture(client, userId, plan.draft.id, photo.photo, (fileName) => `product-templates/${templateId}/${fileName}`, names);
    columns[productPhotoSlotField(photo.slot)] = path;
    if (photo.slot === 1) columns.default_image_url = path;
  }
  if (plan.newProduct) columns.id = templateId;

  const { data, error } = await client.rpc("mcp_apply_template_draft", {
    p_draft_id: plan.draft.id,
    p_template_id: plan.newProduct ? null : templateId,
    p_expect_updated_at: plan.template?.updated_at ?? null,
    p_cols: columns,
    p_side: { ...plan.side, row_pictures: rowPictures },
  });
  if (error) {
    const duplicate = error.code === "23505" && /product_templates_brand_category_name_unique_idx/.test(error.message);
    throw new Error(duplicate ? `A product named '${String(columns.template_name ?? plan.template?.template_name)}' already exists for this brand and category. Rename it in the draft or pick another sub category. Nothing was saved.` : `${error.message} Nothing was saved.`);
  }
  const result = data as { change_id: string; template_id: string; pricing_version: string; new_product: boolean };
  return {
    saved: true,
    new_product: result.new_product,
    template_id: result.template_id,
    product: columns.template_name ?? plan.template?.template_name ?? null,
    change_id: result.change_id,
    row_photos_saved: rowPictures.length,
    product_photos_saved: plan.productPhotos.length,
    open_link: `https://erp.noaoffices.com/products/manage?template=${result.template_id}&editTemplate=${result.template_id}`,
    note: result.new_product
      ? "Saved as a new product and logged. undo_claude_change with this change_id archives it (never deletes). Check it with simulate_configuration."
      : "Saved and logged. undo_claude_change with this change_id puts the old values and pictures back, if nobody saved the product since. Check it with simulate_configuration.",
  };
}
