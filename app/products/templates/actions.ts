"use server";

import { MAIN_CATEGORY_REQUIRED_MESSAGE, validateSubSelection } from "@/lib/products/template-sub-categories";
import { categoryImageItemsToSave, splitItemsByImage } from "@/lib/products/template-category-images";
import { PROPOSED_IMAGE_SLOTS, type HeroTemplate } from "@/lib/products/category-hero";
import { revalidatePath } from "next/cache";
import { collectTemplatePictures, removeTemplatePictures } from "@/lib/products/template-picture-cleanup.server";
import { pictureCleanupMessage, type PictureCleanup } from "@/lib/products/template-picture-cleanup";
import { redirect } from "next/navigation";
import { formatSafeActionError, logServerActionError } from "@/lib/action-errors";
import { finiteOr } from "@/lib/image-display-settings";
import { requireBrandPriceReviewer, requireProductLibraryManager } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit-log";
import { defaultCurrency, normalizeCurrency } from "@/lib/currencies";
import { assertProductPricingCurrencies, expectedPricingVersion, pricingConflictMessage, requireProductPricingCurrency } from "@/lib/products/pricing-write-version";
import { categoryPricingValue as categoryPricingValueImpl } from "@/lib/products/category-pricing-value";
import { materialDisplayCategoryLabel } from "@/lib/products/material-classification";
import { manufacturerFinishGuidanceFromForm } from "@/lib/products/manufacturer-finish-guidance";
import { parseWorkstationPricingJson } from "@/lib/products/workstation-pricing-parser";
import { parseBaseModelPricingJson } from "@/lib/products/base-model-pricing-parser";
import { AccessoryPricingContractError, parseAccessoryPricingJson } from "@/lib/products/accessory-pricing-parser";
import { accessoryPricingErrorMessage } from "@/lib/products/accessory-pricing-error-messages";
import {
  persistedProductTemplatePricingGroupScopeKeys,
  reconcileStaleProductTemplateGroupReferences,
  requireProductTemplateGroupReferenceType,
  type ProductTemplateGroupReferenceRow,
} from "@/lib/products/product-template-group-references";
import { persistedProductTemplatePricingRowKeys, resolveProductTemplatePricingRowIdentity, staleProductTemplateRowReferences, type ProductTemplateRowReferenceRow } from "@/lib/products/product-template-row-references";
import { uploadPendingRowImagesAfterSave } from "@/lib/products/smart-product-row-images";
import { saveProductTemplateRowReference } from "@/app/products/templates/row-reference-actions";
import { saveProductTemplateSubgroupReference } from "@/app/products/templates/subgroup-reference-actions";
import { loadStagedReferenceFile, removeStagedReferenceFile } from "@/app/products/templates/staged-reference-files.server";
import { isStagedImagePath, SAVE_REQUEST_FAILED_MESSAGE } from "@/lib/products/staged-image-upload";
import { pricesOnlySnapshotColumns, type PricesOnlySavedPrices } from "@/lib/products/prices-only-history";
import { recordPricesOnlySave } from "@/lib/products/prices-only-history.server";
import { persistedProductTemplateSubgroupKeys, reconcileStaleProductTemplateSubgroupReferences, resolveProductTemplateSubgroupIdentity, type ProductTemplateSubgroupReferenceRow } from "@/lib/products/product-template-subgroup-references";
import { bulkDeleteResultMessage, bulkLifecycleResultMessage } from "@/lib/products/product-management-bulk-lifecycle";
import { brandPriceBaselineDate, latestBrandPriceListUpdate, scheduledBrandPriceListUpdate } from "@/lib/product-price-check";
import { createClient } from "@/lib/supabase/server";
import { saveTemplateMaterialGroupLink, type TemplateMaterialGroupLinkInput, type TemplateMaterialGroupLinkResult } from "@/lib/products/template-material-group-link";
import { materialGroupLinkClash, normalizeMaterialGroupVisibilityTargets } from "@/lib/products/material-group-visibility";
import { PRODUCT_SOURCE_BUCKET, temporaryProductSourcePath } from "@/lib/products/temporary-product-source";
import { removeMcpDraftPagePictures } from "@/lib/products/mcp-draft-page-cleanup";

const allowedOptionTypes = new Set([
  "material_finish",
  "fabric_category",
  "size_variant",
  "cluster_preset",
  "linked_addon",
  "other",
]);

type PendingRowReferenceUpload = { pricingType: string; rowId: string; file: File | null; stagedPath: string | null };
type PendingSubgroupReferenceUpload = { pricingType: string; groupId: string; subgroupId: string; file: File | null; stagedPath: string | null };
// A pending image arrives either as a small staged Storage path (normal) or as a file field (older callers).
function pendingImageSource(formData: FormData, entry: object): { file: File | null; stagedPath: string | null } | null {
  const staged = "stagedPath" in entry ? entry.stagedPath : null;
  if (staged !== null && staged !== undefined) return isStagedImagePath(staged) ? { file: null, stagedPath: staged } : null;
  const file = "field" in entry && typeof entry.field === "string" ? formData.get(entry.field) : null;
  return file instanceof File && file.size > 0 ? { file, stagedPath: null } : null;
}
type SavedTemplatePricing = { accessory_pricing: unknown; category_pricing: unknown; desking_size_pricing: unknown; variant_pricing: unknown };

function pendingRowReferenceUploads(formData: FormData): PendingRowReferenceUpload[] {
  const raw = formData.get("pending_row_references");
  if (typeof raw !== "string" || !raw) return [];
  try {
    const entries = JSON.parse(raw) as unknown;
    if (!Array.isArray(entries)) return [];
    return entries.flatMap((entry) => {
      if (!entry || typeof entry !== "object" || !("pricingType" in entry) || !("rowId" in entry) || typeof entry.pricingType !== "string" || typeof entry.rowId !== "string") return [];
      const source = pendingImageSource(formData, entry);
      return source ? [{ pricingType: entry.pricingType, rowId: entry.rowId, ...source }] : [];
    });
  } catch { return []; }
}

async function persistPendingRowReferenceUploads(formData: FormData, templateId: string, pricing: SavedTemplatePricing) {
  const entries = pendingRowReferenceUploads(formData);
  return uploadPendingRowImagesAfterSave({
    entries,
    templateSaved: true,
    resolveIdentity: (entry) => {
      let pricingType;
      try { pricingType = requireProductTemplateGroupReferenceType(entry.pricingType); } catch { return null; }
      const identity = resolveProductTemplatePricingRowIdentity({ accessoryPricing: pricing.accessory_pricing, categoryPricing: pricing.category_pricing, deskingSizePricing: pricing.desking_size_pricing, variantPricing: pricing.variant_pricing }, pricingType, entry.rowId);
      return identity ? { ...identity, pricingType } : null;
    },
    upload: async (entry, identity) => {
      try {
        await saveProductTemplateRowReference({ templateId, pricingType: identity.pricingType, groupId: identity.groupId, rowId: identity.rowId, file: entry.file ?? await loadStagedReferenceFile(entry.stagedPath!) });
        if (entry.stagedPath) await removeStagedReferenceFile(entry.stagedPath);
      }
      catch (error) { logServerActionError("PRODUCT TEMPLATE PENDING ROW REFERENCE UPLOAD ERROR", error, { recordId: templateId, pricingType: identity.pricingType }); throw error; }
    },
  });
}

function pendingSubgroupReferenceUploads(formData: FormData): PendingSubgroupReferenceUpload[] {
  const raw = formData.get("pending_subgroup_references"); if (typeof raw !== "string" || !raw) return [];
  try { const entries = JSON.parse(raw) as unknown; if (!Array.isArray(entries)) return []; return entries.flatMap((entry) => { if (!entry || typeof entry !== "object" || !("pricingType" in entry) || !("groupId" in entry) || !("subgroupId" in entry) || typeof entry.pricingType !== "string" || typeof entry.groupId !== "string" || typeof entry.subgroupId !== "string") return []; const source = pendingImageSource(formData, entry); return source ? [{ pricingType: entry.pricingType, groupId: entry.groupId, subgroupId: entry.subgroupId, ...source }] : []; }); } catch { return []; }
}

async function persistPendingSubgroupReferenceUploads(formData: FormData, templateId: string, pricing: SavedTemplatePricing) {
  const entries = pendingSubgroupReferenceUploads(formData);
  return uploadPendingRowImagesAfterSave({ entries, templateSaved: true, resolveIdentity: (entry) => { let pricingType; try { pricingType = requireProductTemplateGroupReferenceType(entry.pricingType); } catch { return null; } const identity = resolveProductTemplateSubgroupIdentity({ accessoryPricing: pricing.accessory_pricing, categoryPricing: pricing.category_pricing, deskingSizePricing: pricing.desking_size_pricing, variantPricing: pricing.variant_pricing }, pricingType, entry.subgroupId, entry.groupId); return identity ? { ...identity, pricingType } : null; }, upload: async (entry, identity) => { try { await saveProductTemplateSubgroupReference({ templateId, pricingType: identity.pricingType, groupId: identity.groupId, subgroupId: identity.subgroupId, file: entry.file ?? await loadStagedReferenceFile(entry.stagedPath!) }); if (entry.stagedPath) await removeStagedReferenceFile(entry.stagedPath); } catch (error) { logServerActionError("PRODUCT TEMPLATE PENDING SUBGROUP REFERENCE UPLOAD ERROR", error, { recordId: templateId, pricingType: identity.pricingType }); throw error; } } });
}

function templateSavedMessage(message: string, failedImages: number) { return failedImages ? `${message} Product Template saved, but ${failedImages} reference image${failedImages === 1 ? "" : "s"} could not be uploaded.` : message; }
async function cleanupTemporarySourceAfterSave(supabase: Awaited<ReturnType<typeof createClient>>, formData: FormData) {
  const path = temporaryProductSourcePath(typeof formData.get("temporary_source_pdf_path") === "string" ? String(formData.get("temporary_source_pdf_path")) : null);
  if (!path) return "";
  const { error } = await supabase.storage.from(PRODUCT_SOURCE_BUCKET).remove([path]);
  return error ? " Product Template saved, but temporary Source QA PDF cleanup could not be completed; it remains eligible for a later retry." : "";
}
const imageFits = new Set(["contain", "cover"]);
const imageFields = [
  "proposed_image_url_1",
  "proposed_image_url_2",
  "proposed_image_url_3",
  "proposed_image_url_4",
  "proposed_image_url_5",
  "proposed_image_url_6",
  "proposed_image_url_7",
  "proposed_image_url_8",
  "proposed_image_url_9",
  "proposed_image_url_10",
  "proposed_image_url_11",
  "proposed_image_url_12",
  "proposed_image_url_13",
  "proposed_image_url_14",
  "proposed_image_url_15",
  "proposed_image_url_16",
  "proposed_image_url_17",
  "proposed_image_url_18",
  "proposed_image_url_19",
  "proposed_image_url_20",
] as const;
const imageFieldSet = new Set(imageFields);
const productImagesBucket = "product-images";
const deskingRoles = new Set([
  "none",
  "base_size",
  "cluster_type",
  "accessory",
]);
const priceListUpdateStatuses = new Set(["draft", "active", "archived"]);
const detailPriceFieldsBySource = {
  product_components: new Set(["unit_price"]),
  "product_templates.desking_size_pricing": new Set(["default_price", "additional_price"]),
  "product_templates.variant_pricing": new Set(["price"]),
  "product_templates.category_pricing": new Set(["prices.Cat A", "prices.Cat B", "prices.Cat C", "prices.Cat D"]),
  "product_templates.accessory_pricing": new Set(["price"]),
} as const;

type DetailPriceSourceTable = keyof typeof detailPriceFieldsBySource;

async function reconcileSavedProductTemplateGroupReferences({
  accessoryPricing,
  categoryPricing,
  deskingSizePricing,
  supabase,
  templateId,
  variantPricing,
}: {
  accessoryPricing: unknown;
  categoryPricing: unknown;
  deskingSizePricing: unknown;
  supabase: Awaited<ReturnType<typeof createClient>>;
  templateId: string;
  variantPricing: unknown;
}) {
  let persistedScopeKeys: Set<string>;
  try {
    persistedScopeKeys = persistedProductTemplatePricingGroupScopeKeys({
      accessoryPricing,
      categoryPricing,
      deskingSizePricing,
      variantPricing,
    });
  } catch (error) {
    logServerActionError("PRODUCT TEMPLATE REFERENCE RECONCILIATION GROUPS ERROR", error, {
      recordId: templateId,
      table: "product_templates",
    });
    return;
  }

  const { data, error } = await supabase
    .from("product_template_group_references")
    .select("id,template_id,pricing_type,group_id,storage_path,display_order,caption,created_at,updated_at")
    .eq("template_id", templateId)
    .returns<ProductTemplateGroupReferenceRow[]>();
  if (error) {
    logServerActionError("PRODUCT TEMPLATE REFERENCE RECONCILIATION LOAD ERROR", error, {
      recordId: templateId,
      table: "product_template_group_references",
    });
    return;
  }

  await reconcileStaleProductTemplateGroupReferences({
    references: data ?? [],
    persistedScopeKeys,
    deleteReference: async (reference) => {
      const { error: deleteError } = await supabase
        .from("product_template_group_references")
        .delete()
        .eq("id", reference.id)
        .eq("template_id", templateId);
      if (deleteError) throw deleteError;
    },
    deleteStorageObject: async (reference) => {
      const { error: storageError } = await supabase.storage
        .from(productImagesBucket)
        .remove([reference.storage_path]);
      if (storageError) throw storageError;
    },
    onReferenceDeleteError: (reference, deleteError) => logServerActionError(
      "PRODUCT TEMPLATE REFERENCE RECONCILIATION DELETE ERROR",
      deleteError,
      { recordId: reference.id, storagePath: reference.storage_path, templateId },
    ),
    onStorageDeleteError: (reference, storageError) => logServerActionError(
      "PRODUCT TEMPLATE REFERENCE RECONCILIATION STORAGE ERROR",
      storageError,
      { recordId: reference.id, storagePath: reference.storage_path, templateId },
    ),
  });

  const { data: rowReferences, error: rowReferenceError } = await supabase
    .from("product_template_row_references")
    .select("id,template_id,pricing_type,group_id,row_id,storage_path,caption,created_at,updated_at")
    .eq("template_id", templateId)
    .returns<ProductTemplateRowReferenceRow[]>();
  if (rowReferenceError) {
    logServerActionError("PRODUCT TEMPLATE ROW REFERENCE RECONCILIATION LOAD ERROR", rowReferenceError, { recordId: templateId, table: "product_template_row_references" });
    return;
  }
  const persistedRowKeys = persistedProductTemplatePricingRowKeys({ accessoryPricing, categoryPricing, deskingSizePricing, variantPricing });
  for (const reference of staleProductTemplateRowReferences(rowReferences ?? [], persistedRowKeys)) {
    const { error: deleteError } = await supabase.from("product_template_row_references").delete().eq("id", reference.id).eq("template_id", templateId);
    if (deleteError) { logServerActionError("PRODUCT TEMPLATE ROW REFERENCE DELETE ERROR", deleteError, { recordId: reference.id }); continue; }
    const { error: storageError } = await supabase.storage.from(productImagesBucket).remove([reference.storage_path]);
    if (storageError) logServerActionError("PRODUCT TEMPLATE ROW REFERENCE STORAGE ERROR", storageError, { recordId: reference.id, storagePath: reference.storage_path });
  }
  const { data: subgroupReferences, error: subgroupReferenceError } = await supabase.from("product_template_subgroup_references").select("id,template_id,pricing_type,group_id,subgroup_id,storage_path,caption,created_at,updated_at").eq("template_id", templateId).returns<ProductTemplateSubgroupReferenceRow[]>();
  if (subgroupReferenceError) { logServerActionError("PRODUCT TEMPLATE SUBGROUP REFERENCE RECONCILIATION LOAD ERROR", subgroupReferenceError, { recordId: templateId, table: "product_template_subgroup_references" }); return; }
  await reconcileStaleProductTemplateSubgroupReferences({
    references: subgroupReferences ?? [],
    persistedKeys: persistedProductTemplateSubgroupKeys({ accessoryPricing, categoryPricing, deskingSizePricing, variantPricing }),
    deleteReference: async (reference) => { const { error } = await supabase.from("product_template_subgroup_references").delete().eq("id", reference.id).eq("template_id", templateId); if (error) throw error; },
    deleteStorageObject: async (reference) => { const { error } = await supabase.storage.from(productImagesBucket).remove([reference.storage_path]); if (error) throw error; },
    onReferenceDeleteError: (reference, error) => logServerActionError("PRODUCT TEMPLATE SUBGROUP REFERENCE DELETE ERROR", error, { recordId: reference.id }),
    onStorageDeleteError: (reference, error) => logServerActionError("PRODUCT TEMPLATE SUBGROUP REFERENCE STORAGE ERROR", error, { recordId: reference.id, storagePath: reference.storage_path }),
  });
}

type JsonPriceRow = Record<string, unknown> & {
  id?: string;
  currency?: string;
  items?: JsonPriceRow[];
  prices?: Record<string, unknown>;
};

type ProductLibraryImageReference =
  | { kind: "empty"; value: null }
  | { kind: "direct"; value: string }
  | { kind: "product"; path: string }
  | { kind: "quote"; path: string };

function isDirectImagePath(value: string) {
  return /^(https?:|blob:|data:|\/)/i.test(value);
}

function isQuoteStoragePath(value: string) {
  return value.startsWith("quotation-items/") || value.startsWith("quotation-finishes/");
}

function isProductStoragePath(value: string) {
  return value.startsWith("product-templates/") || value.startsWith("brand-materials/");
}

function parseProductLibraryImageReference(value: string | null): ProductLibraryImageReference {
  if (!value) {
    return { kind: "empty", value: null };
  }

  if (isDirectImagePath(value)) {
    return { kind: "direct", value };
  }

  if (value.startsWith("product-images:")) {
    return { kind: "product", path: value.slice("product-images:".length) };
  }

  if (value.startsWith("quote-images:")) {
    return { kind: "quote", path: value.slice("quote-images:".length) };
  }

  if (isQuoteStoragePath(value)) {
    return { kind: "quote", path: value };
  }

  if (isProductStoragePath(value)) {
    return { kind: "product", path: value };
  }

  return { kind: "product", path: value };
}

function safeStorageFilename(path: string) {
  const rawFilename = path.split("/").at(-1) ?? "image";
  const dotIndex = rawFilename.lastIndexOf(".");
  const extension = dotIndex >= 0 ? rawFilename.slice(dotIndex + 1).toLowerCase() : "";
  const basename = (dotIndex >= 0 ? rawFilename.slice(0, dotIndex) : rawFilename)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

  return extension ? `${basename || "image"}.${extension}` : basename || "image";
}

function contentTypeFromPath(path: string) {
  const extension = path.split(".").pop()?.toLowerCase();

  if (extension === "jpg" || extension === "jpeg") return "image/jpeg";
  if (extension === "png") return "image/png";
  if (extension === "webp") return "image/webp";

  return undefined;
}

async function copyQuoteImageToProductImages({
  sourcePath,
  supabase,
  templateId,
}: {
  sourcePath: string;
  supabase: Awaited<ReturnType<typeof createClient>>;
  templateId: string;
}) {
  const { data, error } = await supabase.storage.from("quote-images").download(sourcePath);

  if (error || !data) {
    throw new Error(error?.message || "Source image could not be downloaded.");
  }

  const targetPath = `product-templates/${templateId}/${Date.now()}-${safeStorageFilename(sourcePath)}`;
  const body = new Uint8Array(await data.arrayBuffer());
  const contentType = data.type || contentTypeFromPath(sourcePath);
  const { data: uploadData, error: uploadError } = await supabase.storage
    .from("product-images")
    .upload(targetPath, body, {
      cacheControl: "3600",
      contentType,
      upsert: false,
    });

  if (uploadError || !uploadData?.path) {
    throw new Error(uploadError?.message || "Image could not be uploaded.");
  }

  return uploadData.path;
}

function textValue(formData: FormData, name: string) {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

function optionalTextValue(formData: FormData, name: string) {
  const value = textValue(formData, name);
  return value || null;
}

function boolValue(formData: FormData, name: string) {
  return formData.get(name) === "on";
}

function numberValue(formData: FormData, name: string, fallback: number) {
  const value = Number.parseFloat(textValue(formData, name));
  return Number.isFinite(value) ? value : fallback;
}

function optionalNumberValue(formData: FormData, name: string) {
  const rawValue = textValue(formData, name);
  if (!rawValue) return undefined;

  const value = Number.parseFloat(rawValue);
  return Number.isFinite(value) ? value : undefined;
}

function selectionModeValue(formData: FormData) {
  const value = textValue(formData, "selection_mode");
  return value === "selected_categories" || value === "selected_items" ? value : "full_group";
}

function selectedMaterialIdsValue(formData: FormData) {
  return Array.from(new Set(
    formData
      .getAll("brand_material_id[]")
      .map((value) => (typeof value === "string" ? value.trim() : ""))
      .filter(Boolean),
  ));
}

function selectedMaterialCategoriesValue(formData: FormData) {
  return Array.from(new Set(
    formData
      .getAll("material_category[]")
      .map((value) => (typeof value === "string" ? value.trim() : ""))
      .filter(Boolean),
  ));
}

function materialCategoryLabel(material: { material_category?: string | null; material_collection?: string | null }) {
  return materialDisplayCategoryLabel(material);
}

function priceListUpdateStatusValue(formData: FormData) {
  const status = textValue(formData, "status") || "draft";

  return priceListUpdateStatuses.has(status) ? status : "draft";
}

function detailPriceSourceValue(value: string): DetailPriceSourceTable | null {
  return value in detailPriceFieldsBySource ? value as DetailPriceSourceTable : null;
}

function detailPriceFieldIsAllowed(sourceTable: DetailPriceSourceTable, priceField: string) {
  if (sourceTable === "product_templates.category_pricing" && priceField.startsWith("prices.")) {
    return true;
  }

  return detailPriceFieldsBySource[sourceTable].has(priceField);
}

function jsonArrayValue(value: unknown): JsonPriceRow[] {
  return Array.isArray(value) ? value.filter((row): row is JsonPriceRow => Boolean(row && typeof row === "object")) : [];
}

function moneyNumber(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function updateJsonPriceRows({
  currency,
  priceField,
  rows,
  sourceRecordId,
  sourceTable,
  newPrice,
}: {
  currency: string | null;
  priceField: string;
  rows: JsonPriceRow[];
  sourceRecordId: string;
  sourceTable: DetailPriceSourceTable;
  newPrice: number;
}) {
  let oldPrice: number | null = null;
  let matched = false;

  const updateRow = (row: JsonPriceRow): JsonPriceRow => {
    if (row.id !== sourceRecordId) {
      return row;
    }

    matched = true;
    const nextRow = { ...row };

    if (sourceTable === "product_templates.category_pricing") {
      const category = priceField.replace("prices.", "");
      const prices = typeof row.prices === "object" && row.prices !== null ? row.prices : {};
      oldPrice = moneyNumber(prices[category]);
      nextRow.prices = { ...prices, [category]: newPrice };
    } else {
      oldPrice = moneyNumber(row[priceField]);
      nextRow[priceField] = newPrice;
    }

    if (currency) {
      nextRow.currency = currency;
    }

    return nextRow;
  };

  if (
    sourceTable === "product_templates.accessory_pricing" ||
    sourceTable === "product_templates.category_pricing" ||
    sourceTable === "product_templates.desking_size_pricing" ||
    sourceTable === "product_templates.variant_pricing"
  ) {
    const nestedRows = rows.map((group) => {
      if (
        (sourceTable === "product_templates.desking_size_pricing" || sourceTable === "product_templates.variant_pricing") &&
        !Array.isArray(group.items)
      ) {
        return updateRow(group);
      }

      return {
        ...group,
        items: jsonArrayValue(group.items).map(updateRow),
      };
    });

    const nextRows = sourceTable === "product_templates.category_pricing"
      ? nestedRows.map(updateRow)
      : nestedRows;

    return { matched, oldPrice, rows: nextRows };
  }

  const nextRows = rows.map(updateRow);
  return { matched, oldPrice, rows: nextRows };
}

function numberInRange(formData: FormData, name: string, fallback: number, min: number, max: number) {
  const value = numberValue(formData, name, fallback);

  return Math.min(Math.max(value, min), max);
}

type ProductTemplateLifecycleStatus = "active" | "archived" | "discontinued";

function splitRelativePath(path: string) {
  const hashIndex = path.indexOf("#");
  const hash = hashIndex >= 0 ? path.slice(hashIndex) : "";
  const pathWithoutHash = hashIndex >= 0 ? path.slice(0, hashIndex) : path;
  const queryIndex = pathWithoutHash.indexOf("?");
  const pathname = queryIndex >= 0 ? pathWithoutHash.slice(0, queryIndex) : pathWithoutHash;
  const queryString = queryIndex >= 0 ? pathWithoutHash.slice(queryIndex + 1) : "";

  return { hash, pathname, queryString };
}

function pathWithParams(path: string, params: Record<string, string | null | undefined>) {
  const { hash, pathname, queryString } = splitRelativePath(path);
  const searchParams = new URLSearchParams(queryString);

  for (const [key, value] of Object.entries(params)) {
    if (value) {
      searchParams.set(key, value);
    } else {
      searchParams.delete(key);
    }
  }

  const nextQuery = searchParams.toString();
  const nextPath = nextQuery ? `${pathname}?${nextQuery}` : pathname;
  return `${nextPath}${hash}`;
}

function returnPath(formData: FormData, fallback = "/products/templates") {
  const value = textValue(formData, "return_to");
  if (!value || !value.startsWith("/") || value.startsWith("//")) {
    return fallback;
  }

  try {
    const parsed = new URL(value, "http://local.test");
    return parsed.origin === "http://local.test" ? `${parsed.pathname}${parsed.search}${parsed.hash}` : fallback;
  } catch {
    return fallback;
  }
}

function redirectWithMessage(message: string): never {
  redirect(`/products/templates?message=${encodeURIComponent(message)}`);
}

function redirectWithMessageToPath(path: string, message: string): never {
  redirect(pathWithParams(path, { message }));
}

function redirectToTemplates(
  message: string,
  params: Record<string, string | null | undefined> = {},
): never {
  const query = new URLSearchParams();
  query.set("message", message);

  for (const [key, value] of Object.entries(params)) {
    if (value) {
      query.set(key, value);
    }
  }

  redirect(`/products/templates?${query.toString()}`);
}

function actionErrorMessage(actionLabel: string, error: unknown, fallbackMessage?: string) {
  return formatSafeActionError(actionLabel, error, fallbackMessage);
}

function imageSlotLabel(field: string) {
  const suffix = field.match(/(\d+)$/)?.[1];
  return suffix ? `Image slot ${suffix}` : "Product image";
}

function safeTemplateLabel(templateName: string | null | undefined) {
  return templateName?.trim() || "Product template";
}

function safeBrandLabel(brandName: string | null | undefined) {
  return brandName?.trim() || "Brand";
}

const productLibraryTemplateSelect =
  "creation_legacy,pricing_version,id,brand_id,main_category_id,sub_category_id,template_code,template_name,internal_selection_name,item_code,description,default_specification,material_suggestions,origin,supplier_name,default_image_url,reference_image_url,proposed_image_url_1,proposed_image_url_2,proposed_image_url_3,proposed_image_url_4,proposed_image_url_5,proposed_image_url_6,proposed_image_url_7,proposed_image_url_8,proposed_image_url_9,proposed_image_url_10,proposed_image_url_11,proposed_image_url_12,proposed_image_url_13,proposed_image_url_14,proposed_image_url_15,proposed_image_url_16,proposed_image_url_17,proposed_image_url_18,proposed_image_url_19,proposed_image_url_20,image_settings,desking_size_pricing,variant_pricing,category_pricing,accessory_pricing,unit_label,currency,default_unit_price,last_price_checked_at,price_check_interval_days,price_check_note,created_at,price_notes";

type ProductTemplateModalActionResult = {
  message: string;
  ok: boolean;
  template?: Record<string, unknown>;
};

async function fetchProductLibraryTemplateForClient(
  supabase: Awaited<ReturnType<typeof createClient>>,
  templateId: string,
) {
  const { data: template, error: templateError } = await supabase
    .from("product_templates")
    .select(productLibraryTemplateSelect)
    .eq("id", templateId)
    .maybeSingle<Record<string, unknown> & { brand_id: string }>();

  if (templateError || !template) {
    throw templateError ?? new Error("Product template could not be loaded.");
  }

  const { data: brand, error: brandError } = await supabase
    .from("brands")
    .select("id,last_price_list_checked_at,price_list_check_interval_days")
    .eq("id", template.brand_id)
    .maybeSingle<{ id: string; last_price_list_checked_at: string | null; price_list_check_interval_days: number | null }>();

  if (brandError) {
    throw brandError;
  }

  const { data: updates, error: updatesError } = await supabase
    .from("brand_price_list_updates")
    .select("coverage_mode,title,effective_from,received_at,created_at,status")
    .eq("brand_id", template.brand_id)
    .in("status", ["draft", "active"])
    .order("effective_from", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false });

  if (updatesError) {
    throw updatesError;
  }

  const latestUpdate = latestBrandPriceListUpdate(updates ?? []);

  return {
    ...template,
    brand_price_check_interval_days: brand?.price_list_check_interval_days ?? null,
    scheduled_brand_price_list_update: scheduledBrandPriceListUpdate(updates ?? []),
    brand_latest_price_list_at: brandPriceBaselineDate({
      fallbackCheckedAt: brand?.last_price_list_checked_at ?? null,
      latestBrandPriceListUpdate: latestUpdate ?? null,
    }),
    latest_brand_price_list_update: latestUpdate ?? null,
  };
}

async function markTemplatePriceCheckedRecord({
  actorName,
  createdBy,
  note,
  supabase,
  templateId,
}: {
  actorName: string;
  createdBy: string;
  note?: string | null;
  supabase: Awaited<ReturnType<typeof createClient>>;
  templateId: string;
}) {
  const trimmedNote = note?.trim() || null;
  const payload = {
    last_price_checked_at: new Date().toISOString(),
    last_price_checked_by: createdBy,
    ...(trimmedNote ? { price_check_note: trimmedNote } : {}),
  };
  const { data: template, error: templateError } = await supabase
    .from("product_templates")
    .select("id,template_name,brand_id")
    .eq("id", templateId)
    .maybeSingle<{ id: string; template_name: string; brand_id: string }>();

  if (templateError || !template) {
    throw templateError ?? new Error("Product template could not be loaded.");
  }

  const { error } = await supabase
    .from("product_templates")
    .update(payload)
    .eq("id", templateId);

  if (error) {
    throw error;
  }

  await createAuditLog(supabase, {
    entityType: "product_template",
    entityId: template.id,
    action: "price_checked",
    title: `${safeTemplateLabel(template.template_name)} price checked`,
    description: "Product template marked as price checked.",
    metadata: {
      brandId: template.brand_id,
      note: trimmedNote,
    },
    actorName,
    createdBy,
  });
}

function textValueFromNames(formData: FormData, names: string[]) {
  for (const name of names) {
    const value = textValue(formData, name);
    if (value) return value;
  }

  return "";
}

function optionalTextValueFromNames(formData: FormData, names: string[]) {
  for (const name of names) {
    const value = optionalTextValue(formData, name);
    if (value) return value;
  }

  return null;
}

function boolValueFromNames(formData: FormData, names: string[]) {
  return names.some((name) => formData.get(name) === "on");
}

/**
 * New templates must carry a Main Category. An empty one is filled from the primary sub category's
 * parent (same brand); without either the save is refused with a plain message.
 */
async function requireMainCategoryForNewTemplate<T extends { brand_id: string; main_category_id: string | null; sub_category_id: string | null }>(payload: T): Promise<{ ok: true; payload: T } | { ok: false; message: string }> {
  if (payload.main_category_id) return { ok: true, payload };
  if (payload.sub_category_id) {
    const supabase = await createClient();
    const { data } = await supabase.from("product_categories").select("parent_id,brand_id").eq("id", payload.sub_category_id).maybeSingle<{ parent_id: string | null; brand_id: string }>();
    const parent = data && data.brand_id === payload.brand_id ? data.parent_id : null;
    if (parent) return { ok: true, payload: { ...payload, main_category_id: parent } };
  }
  return { ok: false, message: MAIN_CATEGORY_REQUIRED_MESSAGE };
}

async function validateProductTemplateCategories({
  brandId,
  mainCategoryId,
  redirectPath,
  subCategoryId,
  extraSubCategoryIds = [],
}: {
  brandId: string;
  mainCategoryId: string | null;
  redirectPath?: string;
  subCategoryId: string | null;
  extraSubCategoryIds?: string[];
}) {
  const supabase = await createClient();

  if (mainCategoryId) {
    const { data: mainCategory, error: mainCategoryError } = await supabase
      .from("product_categories")
      .select("id,brand_id,parent_id")
      .eq("id", mainCategoryId)
      .maybeSingle<{ id: string; brand_id: string; parent_id: string | null }>();

    if (
      mainCategoryError ||
      !mainCategory ||
      mainCategory.brand_id !== brandId ||
      mainCategory.parent_id !== null
    ) {
      console.error("PRODUCT TEMPLATE MAIN CATEGORY VALIDATION ERROR", mainCategoryError?.message);
      if (redirectPath) {
        redirectWithMessageToPath(redirectPath, "Selected category does not belong to this brand.");
      }

      throw new Error("Selected category does not belong to this brand.");
    }
  }

  if (subCategoryId) {
    const { data: subCategory, error: subCategoryError } = await supabase
      .from("product_categories")
      .select("id,brand_id,parent_id")
      .eq("id", subCategoryId)
      .maybeSingle<{ id: string; brand_id: string; parent_id: string | null }>();

    if (
      subCategoryError ||
      !subCategory ||
      subCategory.brand_id !== brandId ||
      !mainCategoryId ||
      subCategory.parent_id !== mainCategoryId
    ) {
      console.error("PRODUCT TEMPLATE SUB CATEGORY VALIDATION ERROR", subCategoryError?.message);
      if (redirectPath) {
        redirectWithMessageToPath(redirectPath, "Selected category does not belong to this brand.");
      }

      throw new Error("Selected category does not belong to this brand.");
    }
  }

  if (extraSubCategoryIds.length) {
    const { data: extraRows, error: extraError } = await supabase
      .from("product_categories")
      .select("id,brand_id,parent_id,name")
      .in("id", extraSubCategoryIds);
    const extraCheck = extraError
      ? null
      : validateSubSelection({
          brandId,
          mainId: mainCategoryId,
          primaryId: subCategoryId,
          extraIds: extraSubCategoryIds,
          categories: extraRows ?? [],
        });

    if (!extraCheck?.ok) {
      const message = extraCheck ? extraCheck.message : "Sub categories could not be checked.";
      console.error("PRODUCT TEMPLATE EXTRA SUB CATEGORY VALIDATION ERROR", extraError?.message ?? message);
      if (redirectPath) redirectWithMessageToPath(redirectPath, message);
      throw new Error(message);
    }
  }
}

function extraSubCategoryIdsFromForm(formData: FormData) {
  return [
    ...new Set(
      formData
        .getAll("extra_sub_category_ids")
        .filter((value): value is string => typeof value === "string")
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  ];
}

/**
 * Replace the template's extra sub categories after the template itself is saved (the new primary sub
 * is already in product_templates). Skipped when there are none and none existed, so saves of
 * templates without extras never touch the new table. Returns a warning text ("" when fine).
 */
async function replaceTemplateExtraSubCategories(
  supabase: Awaited<ReturnType<typeof createClient>>,
  formData: FormData,
  templateId: string,
) {
  const ids = extraSubCategoryIdsFromForm(formData);
  if (ids.length || formData.get("had_extra_sub_categories") === "1") {
    const { error } = await supabase.rpc("replace_product_template_sub_categories", {
      p_sub_ids: ids,
      p_template_id: templateId,
    });

    if (error) {
      console.error("PRODUCT TEMPLATE EXTRA SUB CATEGORIES SAVE ERROR", error.message);
      return " The template was saved, but the extra sub categories could not be saved.";
    }
  }

  return replaceTemplateCategoryImages(supabase, formData, templateId, ids);
}

/**
 * Replace the "image for this category" choices after the sub categories are saved. Only choices for
 * subs that are selected now are kept. Skipped when there are none and none existed. Returns a warning ("" when fine).
 */
async function replaceTemplateCategoryImages(
  supabase: Awaited<ReturnType<typeof createClient>>,
  formData: FormData,
  templateId: string,
  extraSubIds: readonly string[],
) {
  const values = formData
    .getAll("category_image")
    .filter((value): value is string => typeof value === "string");
  if (!values.length && formData.get("had_category_images") !== "1") return "";

  const primary = textValue(formData, "sub_category_id");
  const wanted = categoryImageItemsToSave(values, [primary, ...extraSubIds]);
  // The template is saved already: keep only choices whose slot really holds an image now.
  let items = wanted;
  let skipped = 0;
  if (wanted.length) {
    const { data: saved, error: readError } = await supabase
      .from("product_templates")
      .select(`default_image_url,image_settings,${PROPOSED_IMAGE_SLOTS.join(",")}`)
      .eq("id", templateId)
      .maybeSingle();
    if (readError || !saved) {
      console.error("PRODUCT TEMPLATE CATEGORY IMAGES READ ERROR", readError?.message);
      return " The template was saved, but the image choices for its categories could not be saved.";
    }
    const split = splitItemsByImage(wanted, saved as unknown as HeroTemplate);
    items = split.valid;
    skipped = split.skipped.length;
  }
  const { error } = await supabase.rpc("replace_product_template_category_images", {
    p_items: items,
    p_template_id: templateId,
  });

  if (error) {
    console.error("PRODUCT TEMPLATE CATEGORY IMAGES SAVE ERROR", error.message);
    return " The template was saved, but the image choices for its categories could not be saved.";
  }

  return skipped ? " The template was saved, but some image choices for its categories could not be saved (that image slot is empty)." : "";
}

// Non-redirecting on purpose: reused by both the single-row lifecycle actions (which redirect
// themselves on failure, preserving their existing messages) and the bulk lifecycle actions
// (which must keep processing the remaining selected ids after one failure).
async function updateProductTemplateLifecycle({
  actionLabel,
  id,
  status,
}: {
  actionLabel: string;
  id: string;
  status: ProductTemplateLifecycleStatus;
}): Promise<boolean> {
  const supabase = await createClient();
  const isActive = status === "active";
  const { error } = await supabase
    .from("product_templates")
    .update({
      is_active: isActive,
      lifecycle_status: status,
    })
    .eq("id", id);

  if (error) {
    console.error(`PRODUCT TEMPLATE ${actionLabel} ERROR`, error.message);
    return false;
  }

  return true;
}

function uniqueSelectedIds(formData: FormData): string[] {
  return Array.from(new Set(
    formData
      .getAll("ids")
      .map((value) => (typeof value === "string" ? value.trim() : ""))
      .filter(Boolean),
  ));
}

async function duplicateCategoryExists({
  brandId,
  name,
  parentId,
}: {
  brandId: string;
  name: string;
  parentId: string | null;
}) {
  const supabase = await createClient();
  let query = supabase
    .from("product_categories")
    .select("id")
    .eq("brand_id", brandId)
    .ilike("name", name);

  query = parentId ? query.eq("parent_id", parentId) : query.is("parent_id", null);

  const { data, error } = await query.limit(1);

  if (error) {
    console.error("CATEGORY DUPLICATE CHECK ERROR", error.message);
    return false;
  }

  return Boolean(data?.length);
}

export async function createMainCategoryFromTemplates(formData: FormData) {
  const { user } = await requireProductLibraryManager();
  const brandId = textValueFromNames(formData, ["quick_brand_id", "brand_id"]);
  const name = textValueFromNames(formData, ["quick_name", "name"]);
  const returnMode = textValueFromNames(formData, ["quick_return_mode", "return_mode"]);

  if (!brandId || !name) {
    redirectToTemplates("Brand and category name are required.", {
      addTemplate: returnMode === "add-template" ? "1" : null,
      brand: brandId,
    });
  }

  if (await duplicateCategoryExists({ brandId, name, parentId: null })) {
    redirectToTemplates("A main category with that name already exists.", {
      addTemplate: returnMode === "add-template" ? "1" : null,
      brand: brandId,
    });
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("product_categories")
    .insert({
      brand_id: brandId,
      parent_id: null,
      name,
      code: optionalTextValueFromNames(formData, ["quick_code", "code"]),
      description: optionalTextValueFromNames(formData, ["quick_description", "description"]),
      is_active: boolValueFromNames(formData, ["quick_is_active", "is_active"]),
      sort_order: 0,
      created_by: user.id,
    })
    .select("id")
    .single<{ id: string }>();

  if (error || !data) {
    console.error("MAIN CATEGORY CREATE ERROR", error?.message);
    redirectToTemplates("Main category could not be created.", {
      addTemplate: returnMode === "add-template" ? "1" : null,
      brand: brandId,
    });
  }

  revalidatePath("/products/templates");
  revalidatePath("/products/brands");
  redirectToTemplates("Main category created.", {
    addTemplate: returnMode === "add-template" ? "1" : null,
    brand: brandId,
    main: data.id,
  });
}

export async function createSubCategoryFromTemplates(formData: FormData) {
  const { user } = await requireProductLibraryManager();
  const brandId = textValueFromNames(formData, ["quick_brand_id", "brand_id"]);
  const parentId = textValueFromNames(formData, ["quick_parent_id", "parent_id"]);
  const name = textValueFromNames(formData, ["quick_name", "name"]);
  const returnMode = textValueFromNames(formData, ["quick_return_mode", "return_mode"]);

  if (!brandId || !parentId || !name) {
    redirectToTemplates("Brand, main category, and subcategory name are required.", {
      addTemplate: returnMode === "add-template" ? "1" : null,
      brand: brandId,
      main: parentId,
    });
  }

  if (await duplicateCategoryExists({ brandId, name, parentId })) {
    redirectToTemplates("A subcategory with that name already exists.", {
      addTemplate: returnMode === "add-template" ? "1" : null,
      brand: brandId,
      main: parentId,
    });
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("product_categories")
    .insert({
      brand_id: brandId,
      parent_id: parentId,
      name,
      code: optionalTextValueFromNames(formData, ["quick_code", "code"]),
      description: optionalTextValueFromNames(formData, ["quick_description", "description"]),
      is_active: boolValueFromNames(formData, ["quick_is_active", "is_active"]),
      sort_order: 0,
      created_by: user.id,
    })
    .select("id")
    .single<{ id: string }>();

  if (error || !data) {
    console.error("SUBCATEGORY CREATE ERROR", error?.message);
    redirectToTemplates("Subcategory could not be created.", {
      addTemplate: returnMode === "add-template" ? "1" : null,
      brand: brandId,
      main: parentId,
    });
  }

  revalidatePath("/products/templates");
  revalidatePath("/products/brands");
  redirectToTemplates("Subcategory created.", {
    addTemplate: returnMode === "add-template" ? "1" : null,
    brand: brandId,
    main: parentId,
    sub: data.id,
  });
}

function imageDisplaySettingsValue(formData: FormData) {
  const fit = textValue(formData, "image_fit");

  return {
    fit: imageFits.has(fit) ? fit : "contain",
    zoom: numberInRange(formData, "image_zoom", 1, 1, 3),
    positionX: numberInRange(formData, "image_position_x", 50, 0, 100),
    positionY: numberInRange(formData, "image_position_y", 50, 0, 100),
  };
}

function extraTemplateImagePathKey(field: string) {
  return `${field}_path`;
}

function normalizedImageSettingsValue(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  return value as Record<string, unknown>;
}

function templateImageMetadataValue(formData: FormData) {
  const metadata: Record<string, ReturnType<typeof imageDisplaySettingsValue>> = {};

  for (const field of imageFields) {
    const rawValue = textValue(formData, `image_settings_${field}`);
    if (rawValue) {
      try {
        const parsed = JSON.parse(rawValue) as {
          fit?: string;
          zoom?: number;
          positionX?: number;
          positionY?: number;
        };

        metadata[field] = {
          fit: parsed.fit === "cover" ? "cover" : "contain",
          zoom: Math.min(Math.max(Number(parsed.zoom) || 1, 1), 3),
          positionX: Math.min(Math.max(finiteOr(parsed.positionX, 50), 0), 100),
          positionY: Math.min(Math.max(finiteOr(parsed.positionY, 50), 0), 100),
        };
      } catch {
        // Ignore malformed client-side display metadata.
      }
    }

  }

  return Object.keys(metadata).length ? metadata : undefined;
}

function deskingSizePricingValue(formData: FormData) {
  return parseWorkstationPricingJson(textValue(formData, "desking_size_pricing"));
}

function variantPricingValue(formData: FormData) {
  return parseBaseModelPricingJson(textValue(formData, "variant_pricing"));
}

function categoryPricingValue(formData: FormData) {
  return categoryPricingValueImpl(
    textValue(formData, "category_pricing"),
    textValue(formData, "modular_item_pricing"),
    textValue(formData, "modular_item_pricing_defaults"),
  );
}

function accessoryPricingValue(formData: FormData, baseModelPricing: unknown, categoryPricing: unknown, workstationPricing: unknown) {
  return parseAccessoryPricingJson(textValue(formData, "accessory_pricing"), baseModelPricing, categoryPricing, workstationPricing);
}

async function normalizeTemplateImagePayload<
  T extends {
    default_image_url?: string | null;
    reference_image_url?: string | null;
  } & Partial<Record<(typeof imageFields)[number], string | null>>,
>(
  payload: T,
  templateId: string,
) {
  const supabase = await createClient();
  const copiedImagePaths = new Map<string, string | null>();

  const resolveImageValue = async (value: string | null | undefined) => {
    const reference = parseProductLibraryImageReference(value ?? null);

    if (reference.kind === "empty") return null;
    if (reference.kind === "direct") return reference.value;
    if (reference.kind === "product") return reference.path;

    if (copiedImagePaths.has(reference.path)) {
      return copiedImagePaths.get(reference.path) ?? reference.path;
    }

    try {
      const copiedPath = await copyQuoteImageToProductImages({
        sourcePath: reference.path,
        supabase,
        templateId,
      });
      copiedImagePaths.set(reference.path, copiedPath);
      return copiedPath;
    } catch (error) {
      console.error(
        "PRODUCT TEMPLATE IMAGE COPY ERROR",
        error instanceof Error ? error.message : error,
      );
      copiedImagePaths.set(reference.path, reference.path);
      return reference.path;
    }
  };

  const normalizedEntries = await Promise.all(
    imageFields.map(async (field) => [field, await resolveImageValue(payload[field] ?? null)] as const),
  );
  const normalizedImages = Object.fromEntries(normalizedEntries) as Partial<Record<(typeof imageFields)[number], string | null>>;

  return {
    ...payload,
    ...normalizedImages,
    default_image_url: normalizedImages.proposed_image_url_1 ?? null,
    reference_image_url: await resolveImageValue(payload.reference_image_url ?? null),
  };
}

function templatePayload(formData: FormData, userId?: string) {
  for (const field of ["variant_pricing", "category_pricing", "modular_item_pricing", "desking_size_pricing", "accessory_pricing"]) {
    const raw = formData.get(field);
    if (typeof raw === "string" && raw) {
      let parsed: unknown;
      try { parsed = JSON.parse(raw); } catch { continue; } // Existing parsers own malformed JSON errors.
      assertProductPricingCurrencies(parsed);
    }
  }
  const proposedImageValues = Object.fromEntries(
    imageFields.map((field) => [field, optionalTextValue(formData, field)]),
  ) as Record<(typeof imageFields)[number], string | null>;

  const variantPricing = variantPricingValue(formData);
  const categoryPricing = categoryPricingValue(formData);
  const workstationPricing = deskingSizePricingValue(formData);
  const payload = {
    brand_id: textValue(formData, "brand_id"),
    main_category_id: optionalTextValue(formData, "main_category_id"),
    sub_category_id: optionalTextValue(formData, "sub_category_id"),
    template_code: optionalTextValue(formData, "template_code"),
    template_name: textValue(formData, "template_name"),
    internal_selection_name: optionalTextValue(formData, "internal_selection_name"),
    item_code: optionalTextValue(formData, "item_code"),
    description: optionalTextValue(formData, "description"),
    default_specification: optionalTextValue(formData, "default_specification"),
    material_suggestions: manufacturerFinishGuidanceFromForm(formData.get("material_suggestions")),
    origin: optionalTextValue(formData, "origin"),
    supplier_name: optionalTextValue(formData, "supplier_name"),
    default_image_url: proposedImageValues.proposed_image_url_1,
    ...proposedImageValues,
    reference_image_url: optionalTextValue(formData, "reference_image_url"),
    desking_size_pricing: workstationPricing,
    variant_pricing: variantPricing,
    category_pricing: categoryPricing,
    accessory_pricing: accessoryPricingValue(formData, variantPricing, categoryPricing, workstationPricing),
    unit_label: textValue(formData, "unit_label") || "Pc",
    currency: requireProductPricingCurrency(textValue(formData, "currency")),
    default_unit_price: numberValue(formData, "default_unit_price", 0),
    price_notes: optionalTextValue(formData, "price_notes"),
  };

  return userId ? { ...payload, created_by: userId } : payload;
}

function createTemplatePayload(formData: FormData, userId: string) {
  const id = optionalTextValue(formData, "id");
  const imageSettings = templateImageMetadataValue(formData);
  const payload = {
    ...templatePayload(formData, userId),
    ...(imageSettings ? { image_settings: normalizedImageSettingsValue(imageSettings) } : {}),
  };

  return id ? { ...payload, id } : payload;
}

function calculationDataValue(formData: FormData) {
  const role = textValue(formData, "desking_role") || "none";

  if (!deskingRoles.has(role) || role === "none") {
    return {};
  }

  const calculationData: Record<string, boolean | string | number> = {
    desking_role: role,
  };
  const numericFields = [
    "base_cluster_seats",
    "module_length",
    "depth",
    "height",
    "seats_per_cluster",
    "modules_per_cluster",
  ];

  for (const field of numericFields) {
    const value = optionalNumberValue(formData, field);
    if (value !== undefined) {
      calculationData[field] = value;
    }
  }

  const dimensionUnit = textValue(formData, "dimension_unit");
  if (dimensionUnit) {
    calculationData.dimension_unit = dimensionUnit;
  }

  if (textValue(formData, "price_role")) {
    calculationData.price_role = textValue(formData, "price_role");
  }

  if (textValue(formData, "desking_label")) {
    calculationData.label = textValue(formData, "desking_label");
  }

  calculationData.allow_manual_quantity = boolValue(formData, "allow_manual_quantity");

  return calculationData;
}

function componentPayload(formData: FormData, userId?: string) {
  const payload = {
    template_id: textValue(formData, "template_id"),
    option_type: textValue(formData, "option_type"),
    component_group: textValue(formData, "component_group"),
    component_code: optionalTextValue(formData, "component_code"),
    component_name: textValue(formData, "component_name"),
    description: optionalTextValue(formData, "description"),
    qty: numberValue(formData, "qty", 1),
    unit_label: textValue(formData, "unit_label") || "Pc",
    unit_price: numberValue(formData, "unit_price", 0),
    currency: requireProductPricingCurrency(textValue(formData, "currency")),
    is_optional: boolValue(formData, "is_optional"),
    is_default_selected: boolValue(formData, "is_default_selected"),
    sort_order: Math.trunc(numberValue(formData, "sort_order", 0)),
    is_active: boolValue(formData, "is_active"),
    price_notes: optionalTextValue(formData, "price_notes"),
    calculation_data: calculationDataValue(formData),
  };

  return userId ? { ...payload, created_by: userId } : payload;
}

/** The new template came from a Claude connector draft: record that it was applied. Never blocks the save. */
async function markMcpDraftApplied(supabase: Awaited<ReturnType<typeof createClient>>, formData: FormData, templateId: string, userId?: string) {
  const draftId = textValue(formData, "mcp_draft_id");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(draftId)) return;
  const { error } = await supabase
    .from("mcp_drafts")
    .update({ status: "applied", applied_record_id: templateId })
    .eq("id", draftId)
    .eq("status", "pending");
  if (error) console.error("[mcp] could not mark draft applied", { draftId, code: error.code });
  // The price list page pictures were only crop sources; the template keeps the cropped photos.
  else if (userId) await removeMcpDraftPagePictures(supabase, userId, draftId);
}

export async function createProductTemplate(formData: FormData) {
  const { user, displayName } = await requireProductLibraryManager();
  const templateId = textValue(formData, "id");
  let initialPayload: ReturnType<typeof createTemplatePayload>;
  try {
    initialPayload = createTemplatePayload(formData, user.id);
  } catch (error) {
    if (error instanceof AccessoryPricingContractError) {
      return { ok: false, message: accessoryPricingErrorMessage(error.issues[0]) };
    }
    throw error;
  }

  if (!initialPayload.brand_id || !initialPayload.template_name) {
    return { ok: false, message: "Brand and item name/template name are required." };
  }
  const withMainCategory = await requireMainCategoryForNewTemplate(initialPayload);
  if (!withMainCategory.ok) return { ok: false, message: withMainCategory.message };
  initialPayload = withMainCategory.payload;

  try {
    await validateProductTemplateCategories({
      brandId: initialPayload.brand_id,
      mainCategoryId: initialPayload.main_category_id,
      subCategoryId: initialPayload.sub_category_id,
      extraSubCategoryIds: extraSubCategoryIdsFromForm(formData),
    });
  } catch (error) {
    if (error instanceof Error) return { ok: false, message: error.message };
    throw error;
  }
  const payload = await normalizeTemplateImagePayload(initialPayload, templateId);

  const supabase = await createClient();
  const { data: template, error } = await supabase
    .from("product_templates")
    .insert(payload)
    .select("id,brand_id,template_name")
    .single<{ id: string; brand_id: string; template_name: string }>();

  if (error || !template) {
    logServerActionError("PRODUCT TEMPLATE CREATE ERROR", error, {
      action: "createProductTemplate",
      recordId: templateId || null,
      table: "product_templates",
    });
    const duplicateName = error?.code === "23505" &&
      /\bproduct_templates_brand_category_name_unique_idx\b/.test(error.message);
    return {
      ok: false,
      message: duplicateName
        ? `A template named '${initialPayload.template_name}' already exists for this brand and category. Change the name or the sub category, or open the existing template to edit it.`
        : actionErrorMessage("Product template could not be saved", error),
    };
  }

  const pendingRowReferences = await persistPendingRowReferenceUploads(formData, template.id, payload);
  const pendingSubgroupReferences = await persistPendingSubgroupReferenceUploads(formData, template.id, payload);
  const subCategoryWarning = await replaceTemplateExtraSubCategories(supabase, formData, template.id);

  await createAuditLog(supabase, {
    entityType: "product_template",
    entityId: template.id,
    action: "created",
    title: `${safeTemplateLabel(template.template_name)} created`,
    description: "Product template created.",
    metadata: {
      brandId: template.brand_id,
      templateName: template.template_name,
    },
    actorName: displayName,
    createdBy: user.id,
  });

  const sourceCleanupWarning = await cleanupTemporarySourceAfterSave(supabase, formData);
  await markMcpDraftApplied(supabase, formData, template.id, user.id);

  revalidatePath("/products/templates");
  // Merge onto the validated return_to origin (Management vs Library, and its manage/panelBrand/etc.
  // context) instead of hardcoding Management, so a template created from Product Library still returns
  // to Product Library. Only the params needed to open the new template's materials section are set.
  const createdTemplatePath = `${pathWithParams(returnPath(formData), {
    addTemplate: null,
    template: template.id,
    editTemplate: template.id,
  })}#template-${template.id}-materials`;
  redirectWithMessageToPath(
    createdTemplatePath,
    templateSavedMessage("Product template created. Add material groups below.", pendingRowReferences.failed + pendingSubgroupReferences.failed) + sourceCleanupWarning + subCategoryWarning,
  );
}

export async function updateProductTemplate(formData: FormData) {
  const { user, displayName } = await requireProductLibraryManager();
  const result = await saveProductTemplateUpdate(formData, user.id, displayName).catch((error: unknown) => {
    logServerActionError("PRODUCT TEMPLATE UPDATE UNEXPECTED ERROR", error, {
      action: "updateProductTemplate",
      recordId: textValue(formData, "id") || null,
      table: "product_templates",
    });
    return { ok: false as const, message: SAVE_REQUEST_FAILED_MESSAGE };
  });
  if (!result.ok) return result;
  redirectWithMessageToPath(returnPath(formData), result.message);
}

async function saveProductTemplateUpdate(formData: FormData, userId: string, displayName: string): Promise<{ ok: boolean; message: string }> {
  const expectedVersion = expectedPricingVersion(formData.get("expected_pricing_version"));
  if (expectedVersion === null) return { ok: false, message: pricingConflictMessage };
  const id = textValue(formData, "id");
  const pricesOnlyApplied = formData.get("prices_only_applied") === "1";
  const submittedImageSettings = templateImageMetadataValue(formData);
  let initialPayload: ReturnType<typeof templatePayload>;
  try {
    initialPayload = templatePayload(formData);
  } catch (error) {
    if (error instanceof AccessoryPricingContractError) {
      return { ok: false, message: accessoryPricingErrorMessage(error.issues[0]) };
    }
    return { ok: false, message: actionErrorMessage("Product template could not be saved", error) };
  }

  if (!id || !initialPayload.brand_id || !initialPayload.template_name) {
    return { ok: false, message: "Template id, brand, and template name are required." };
  }

  try {
    await validateProductTemplateCategories({
      brandId: initialPayload.brand_id,
      mainCategoryId: initialPayload.main_category_id,
      subCategoryId: initialPayload.sub_category_id,
      extraSubCategoryIds: extraSubCategoryIdsFromForm(formData),
    });
  } catch (error) {
    if (error instanceof Error) return { ok: false, message: error.message };
    throw error;
  }
  const payload = await normalizeTemplateImagePayload(initialPayload, id);

  const supabase = await createClient();
  const { data: currentTemplate, error: currentTemplateError } = await supabase
    .from("product_templates")
    .select(pricesOnlyApplied ? `id,brand_id,template_name,image_settings,${pricesOnlySnapshotColumns}` : "id,brand_id,template_name,image_settings")
    .eq("id", id)
    .maybeSingle<PricesOnlySavedPrices & { id: string; brand_id: string; template_name: string; image_settings: Record<string, unknown> | null }>();

  if (currentTemplateError || !currentTemplate) {
    logServerActionError("PRODUCT TEMPLATE UPDATE READ ERROR", currentTemplateError, {
      action: "updateProductTemplate",
      recordId: id,
      table: "product_templates",
    });
    return { ok: false, message: actionErrorMessage("Product template could not be loaded", currentTemplateError) };
  }

  const nextImageSettings = { ...normalizedImageSettingsValue(currentTemplate.image_settings) };
  const clearedImageSlots: string[] = [];
  for (const field of imageFields) {
    delete nextImageSettings[extraTemplateImagePathKey(field)];

    if (payload[field]) {
      const nextFieldSettings = submittedImageSettings?.[field];
      if (nextFieldSettings) {
        nextImageSettings[field] = nextFieldSettings;
      }
    } else {
      delete nextImageSettings[field];
      clearedImageSlots.push(field);
    }
  }

  const safeImageSettings = normalizedImageSettingsValue(nextImageSettings);

  const { data: savedTemplate, error } = await supabase
    .from("product_templates")
    .update({
      ...payload,
      image_settings: safeImageSettings,
    })
    .eq("id", id)
    .eq("pricing_version", expectedVersion)
    .select(pricesOnlyApplied ? `id,brand_id,pricing_version,${pricesOnlySnapshotColumns}` : "id,pricing_version")
    .maybeSingle<PricesOnlySavedPrices & { id: string; brand_id: string; pricing_version: string | number }>();

  if (error) {
    logServerActionError("PRODUCT TEMPLATE UPDATE ERROR", error, {
      action: "updateProductTemplate",
      imageSettingsNormalized: true,
      imageSlotsCleared: clearedImageSlots,
      recordId: id,
      table: "product_templates",
    });
    const duplicateName = error.code === "23505" &&
      /\bproduct_templates_brand_category_name_unique_idx\b/.test(error.message);
    return {
      ok: false,
      message: duplicateName
        ? `A template named '${initialPayload.template_name}' already exists for this brand and category. Change the name or the sub category, or open the existing template to edit it.`
        : actionErrorMessage("Product template could not be updated", error),
    };
  }

  if (!savedTemplate) return { ok: false, message: pricingConflictMessage };

  const pricesOnlyMessage = pricesOnlyApplied ? await recordPricesOnlySave({
    client: supabase,
    before: currentTemplate,
    after: savedTemplate,
    actorId: userId,
    checkReleaseId: textValue(formData, "prices_only_check_release"),
  }) : "";

  await reconcileSavedProductTemplateGroupReferences({
    accessoryPricing: payload.accessory_pricing,
    categoryPricing: payload.category_pricing,
    deskingSizePricing: payload.desking_size_pricing,
    supabase,
    templateId: id,
    variantPricing: payload.variant_pricing,
  });

  const pendingRowReferences = await persistPendingRowReferenceUploads(formData, id, payload);
  const pendingSubgroupReferences = await persistPendingSubgroupReferenceUploads(formData, id, payload);
  const subCategoryWarning = await replaceTemplateExtraSubCategories(supabase, formData, id);

  await createAuditLog(supabase, {
    entityType: "product_template",
    entityId: currentTemplate.id,
    action: "updated",
    title: `${safeTemplateLabel(payload.template_name)} updated`,
    description: "Product template details updated.",
    metadata: {
      brandId: payload.brand_id,
      templateName: payload.template_name,
    },
    actorName: displayName,
    createdBy: userId,
  });

  const sourceCleanupWarning = await cleanupTemporarySourceAfterSave(supabase, formData);
  await markMcpDraftApplied(supabase, formData, id, userId);

  revalidatePath("/products/templates");
  return {
    ok: true,
    message: templateSavedMessage("Product template updated.", pendingRowReferences.failed + pendingSubgroupReferences.failed) + sourceCleanupWarning + subCategoryWarning + pricesOnlyMessage,
  };
}

export async function updateProductTemplateForQuotationModal(formData: FormData): Promise<ProductTemplateModalActionResult> {
  try {
    const { user, displayName } = await requireProductLibraryManager();
    const expectedVersion = expectedPricingVersion(formData.get("expected_pricing_version"));
    if (expectedVersion === null) return { ok: false, message: pricingConflictMessage };
    const id = textValue(formData, "id");
    const initialPayload = templatePayload(formData);
    const submittedImageSettings = templateImageMetadataValue(formData);
    const shouldMarkPriceCheckedAfterSave = textValue(formData, "price_check_mode") === "review_on_save";

    if (!id || !initialPayload.brand_id || !initialPayload.template_name) {
      return { ok: false, message: "Template id, brand, and template name are required." };
    }

    await validateProductTemplateCategories({
      brandId: initialPayload.brand_id,
      mainCategoryId: initialPayload.main_category_id,
      subCategoryId: initialPayload.sub_category_id,
      extraSubCategoryIds: extraSubCategoryIdsFromForm(formData),
    });
    const payload = await normalizeTemplateImagePayload(initialPayload, id);

    const supabase = await createClient();
    const { data: currentTemplate, error: currentTemplateError } = await supabase
      .from("product_templates")
      .select("id,brand_id,template_name,image_settings")
      .eq("id", id)
      .maybeSingle<{ id: string; brand_id: string; template_name: string; image_settings: Record<string, unknown> | null }>();

    if (currentTemplateError || !currentTemplate) {
      logServerActionError("PRODUCT TEMPLATE UPDATE READ ERROR", currentTemplateError, {
        action: "updateProductTemplateForQuotationModal",
        recordId: id,
        table: "product_templates",
      });
      return {
        ok: false,
        message: actionErrorMessage("Product template could not be loaded", currentTemplateError),
      };
    }

    const nextImageSettings = { ...normalizedImageSettingsValue(currentTemplate.image_settings) };
    for (const field of imageFields) {
      delete nextImageSettings[extraTemplateImagePathKey(field)];

      if (payload[field]) {
        const nextFieldSettings = submittedImageSettings?.[field];
        if (nextFieldSettings) {
          nextImageSettings[field] = nextFieldSettings;
        }
      } else {
        delete nextImageSettings[field];
      }
    }

    const { data: savedTemplate, error } = await supabase
      .from("product_templates")
      .update({
        ...payload,
        image_settings: normalizedImageSettingsValue(nextImageSettings),
      })
      .eq("id", id)
      .eq("pricing_version", expectedVersion)
      .select("id,pricing_version")
      .maybeSingle();

    if (error) {
      logServerActionError("PRODUCT TEMPLATE UPDATE ERROR", error, {
        action: "updateProductTemplateForQuotationModal",
        recordId: id,
        table: "product_templates",
      });
      return {
        ok: false,
        message: actionErrorMessage("Product template could not be updated", error),
      };
    }

    if (!savedTemplate) return { ok: false, message: pricingConflictMessage };

    await reconcileSavedProductTemplateGroupReferences({
      accessoryPricing: payload.accessory_pricing,
      categoryPricing: payload.category_pricing,
      deskingSizePricing: payload.desking_size_pricing,
      supabase,
      templateId: id,
      variantPricing: payload.variant_pricing,
    });
    const pendingRowReferences = await persistPendingRowReferenceUploads(formData, id, payload);
    const pendingSubgroupReferences = await persistPendingSubgroupReferenceUploads(formData, id, payload);
    const subCategoryWarning = await replaceTemplateExtraSubCategories(supabase, formData, id);

    await createAuditLog(supabase, {
      entityType: "product_template",
      entityId: currentTemplate.id,
      action: "updated",
      title: `${safeTemplateLabel(payload.template_name)} updated`,
      description: "Product template details updated.",
      metadata: {
        brandId: payload.brand_id,
        templateName: payload.template_name,
      },
      actorName: displayName,
      createdBy: user.id,
    });

    if (shouldMarkPriceCheckedAfterSave) {
      try {
        await markTemplatePriceCheckedRecord({
          actorName: displayName,
          createdBy: user.id,
          note: optionalTextValue(formData, "price_check_note"),
          supabase,
          templateId: id,
        });
      } catch (error) {
        logServerActionError("PRODUCT TEMPLATE MODAL PRICE CHECK ERROR", error, {
          action: "updateProductTemplateForQuotationModal",
          recordId: id,
          table: "product_templates",
        });
        return {
          ok: false,
          message: actionErrorMessage("Template price check could not be saved", error),
        };
      }
    }

    revalidatePath("/products/templates");
    return {
      ok: true,
      message: templateSavedMessage(shouldMarkPriceCheckedAfterSave
        ? "Product template updated and price checked."
        : "Product template updated.", pendingRowReferences.failed + pendingSubgroupReferences.failed) + subCategoryWarning,
      template: await fetchProductLibraryTemplateForClient(supabase, id),
    };
  } catch (error) {
    logServerActionError("PRODUCT TEMPLATE MODAL UPDATE UNEXPECTED ERROR", error, {
      action: "updateProductTemplateForQuotationModal",
    });
    return {
      ok: false,
      message: actionErrorMessage("Product template could not be updated", error),
    };
  }
}

export async function createProductTemplateForQuotationModal(formData: FormData): Promise<ProductTemplateModalActionResult> {
  try {
    const { user, displayName } = await requireProductLibraryManager();
    let initialPayload = createTemplatePayload(formData, user.id);
    const templateId = textValue(formData, "id");

    if (!initialPayload.brand_id || !initialPayload.template_name) {
      return { ok: false, message: "Brand and item name/template name are required." };
    }
    const withMainCategory = await requireMainCategoryForNewTemplate(initialPayload);
    if (!withMainCategory.ok) return { ok: false, message: withMainCategory.message };
    initialPayload = withMainCategory.payload;

    await validateProductTemplateCategories({
      brandId: initialPayload.brand_id,
      mainCategoryId: initialPayload.main_category_id,
      subCategoryId: initialPayload.sub_category_id,
      extraSubCategoryIds: extraSubCategoryIdsFromForm(formData),
    });
    const payload = await normalizeTemplateImagePayload(initialPayload, templateId);

    const supabase = await createClient();
    const { data: template, error } = await supabase
      .from("product_templates")
      .insert(payload)
      .select("id,brand_id,template_name")
      .single<{ id: string; brand_id: string; template_name: string }>();

    if (error || !template) {
      logServerActionError("PRODUCT TEMPLATE MODAL CREATE ERROR", error, {
        action: "createProductTemplateForQuotationModal",
        recordId: templateId || null,
        table: "product_templates",
      });
      return {
        ok: false,
        message: actionErrorMessage("Product template could not be saved", error),
      };
    }

    const pendingRowReferences = await persistPendingRowReferenceUploads(formData, template.id, payload);
    const pendingSubgroupReferences = await persistPendingSubgroupReferenceUploads(formData, template.id, payload);
    const subCategoryWarning = await replaceTemplateExtraSubCategories(supabase, formData, template.id);

    await createAuditLog(supabase, {
      entityType: "product_template",
      entityId: template.id,
      action: "created",
      title: `${safeTemplateLabel(template.template_name)} created`,
      description: "Product template created.",
      metadata: {
        brandId: template.brand_id,
        templateName: template.template_name,
      },
      actorName: displayName,
      createdBy: user.id,
    });

    revalidatePath("/products/templates");
    return {
      ok: true,
      message: templateSavedMessage("Product template created.", pendingRowReferences.failed + pendingSubgroupReferences.failed) + subCategoryWarning,
      template: await fetchProductLibraryTemplateForClient(supabase, template.id),
    };
  } catch (error) {
    logServerActionError("PRODUCT TEMPLATE MODAL CREATE UNEXPECTED ERROR", error, {
      action: "createProductTemplateForQuotationModal",
    });
    return {
      ok: false,
      message: actionErrorMessage("Product template could not be created", error),
    };
  }
}

export async function updateProductTemplateDefaultPrice(formData: FormData) {
  const { user, displayName } = await requireProductLibraryManager();
  const redirectPath = returnPath(formData);
  const expectedVersion = expectedPricingVersion(formData.get("expected_pricing_version"));
  if (expectedVersion === null) redirectWithMessageToPath(redirectPath, pricingConflictMessage);
  const productTemplateId = textValue(formData, "product_template_id");
  const newDefaultUnitPrice = numberValue(formData, "new_default_unit_price", Number.NaN);
  const currency = requireProductPricingCurrency(textValue(formData, "currency"));
  const brandPriceListUpdateId = optionalTextValue(formData, "brand_price_list_update_id");
  const effectiveFrom = optionalTextValue(formData, "effective_from");
  const note = optionalTextValue(formData, "note");

  if (!productTemplateId || !Number.isFinite(newDefaultUnitPrice) || newDefaultUnitPrice < 0) {
    redirectWithMessageToPath(redirectPath, "Template and valid new price are required.");
  }

  const supabase = await createClient();
  const { data: template, error: templateError } = await supabase
    .from("product_templates")
    .select("id,brand_id,default_unit_price,currency")
    .eq("id", productTemplateId)
    .single<{
      id: string;
      brand_id: string;
      default_unit_price: number;
      currency: string;
    }>();

  if (templateError || !template) {
    console.error("PRODUCT TEMPLATE PRICE UPDATE READ ERROR", templateError?.message);
    redirectWithMessageToPath(redirectPath, "Product template could not be loaded.");
  }

  if (brandPriceListUpdateId) {
    const { data: priceListUpdate, error: priceListError } = await supabase
      .from("brand_price_list_updates")
      .select("id")
      .eq("id", brandPriceListUpdateId)
      .eq("brand_id", template.brand_id)
      .maybeSingle<{ id: string }>();

    if (priceListError || !priceListUpdate) {
      console.error("PRODUCT TEMPLATE PRICE LIST UPDATE LOOKUP ERROR", priceListError?.message);
      redirectWithMessageToPath(redirectPath, "Selected brand price list update could not be loaded.");
    }
  }

  const { error: updateError } = await supabase.rpc("write_product_price_with_history_at_version", {
    p_template_id: template.id,
    p_expected_version: expectedVersion,
    p_mode: "default",
    p_payload: { default_unit_price: newDefaultUnitPrice, currency },
    p_history: { brand_price_list_update_id: brandPriceListUpdateId, effective_from: effectiveFrom, note },
  });

  if (updateError) {
    if (updateError.code === "P0001") redirectWithMessageToPath(redirectPath, pricingConflictMessage);
    console.error("PRODUCT TEMPLATE PRICE UPDATE ERROR", updateError.message);
    redirectWithMessageToPath(redirectPath, "Product template source price could not be updated.");
  }

  await createAuditLog(supabase, {
    entityType: "product_template_price",
    entityId: template.id,
    parentEntityType: "product_template",
    parentEntityId: template.id,
    action: "price_updated",
    title: "Source price updated",
    description: `${normalizeCurrency(currency)} ${template.default_unit_price} -> ${newDefaultUnitPrice}`,
    metadata: {
      brandId: template.brand_id,
      brandPriceListUpdateId,
      currency: normalizeCurrency(currency),
      effectiveFrom,
      newDefaultUnitPrice,
      note,
      oldDefaultUnitPrice: template.default_unit_price,
      // N2B3.1: additive structured change, alongside the existing oldDefaultUnitPrice/
      // newDefaultUnitPrice keys above (never a replacement) - only added when the price
      // actually differs, using the exact same authoritative values already in this function.
      ...(template.default_unit_price !== newDefaultUnitPrice
        ? { changes: [{ field: "unit_price", label: "Unit price", oldValue: template.default_unit_price, newValue: newDefaultUnitPrice, currency: normalizeCurrency(currency) }] }
        : {}),
    },
    actorName: displayName,
    createdBy: user.id,
  });

  revalidatePath("/products/templates");
  revalidatePath(splitRelativePath(redirectPath).pathname);
  redirectWithMessageToPath(redirectPath, "Product template source price updated.");
}

export async function updateProductTemplateDetailPrice(formData: FormData) {
  const { user, displayName } = await requireProductLibraryManager();
  const redirectPath = returnPath(formData);
  const expectedVersion = expectedPricingVersion(formData.get("expected_pricing_version"));
  if (expectedVersion === null) redirectWithMessageToPath(redirectPath, pricingConflictMessage);
  const productTemplateId = textValue(formData, "product_template_id");
  const sourceTable = detailPriceSourceValue(textValue(formData, "source_table"));
  const sourceRecordId = textValue(formData, "source_record_id");
  const priceField = textValue(formData, "price_field");
  const newPrice = numberValue(formData, "new_price", Number.NaN);
  const currency = optionalTextValue(formData, "currency");
  const brandPriceListUpdateId = optionalTextValue(formData, "brand_price_list_update_id");
  const effectiveFrom = optionalTextValue(formData, "effective_from");
  const note = optionalTextValue(formData, "note");

  if (
    !productTemplateId ||
    !sourceTable ||
    !sourceRecordId ||
    !detailPriceFieldIsAllowed(sourceTable, priceField) ||
    !Number.isFinite(newPrice) ||
    newPrice < 0
  ) {
    redirectWithMessageToPath(redirectPath, "Template, source row, price field, and valid new price are required.");
  }

  const normalizedCurrency = currency ? requireProductPricingCurrency(currency) : null;
  const supabase = await createClient();
  const { data: template, error: templateError } = await supabase
    .from("product_templates")
    .select("id,brand_id,desking_size_pricing,variant_pricing,category_pricing,accessory_pricing")
    .eq("id", productTemplateId)
    .single<{
      id: string;
      brand_id: string;
      desking_size_pricing: JsonPriceRow[] | null;
      variant_pricing: JsonPriceRow[] | null;
      category_pricing: JsonPriceRow[] | null;
      accessory_pricing: JsonPriceRow[] | null;
    }>();

  if (templateError || !template) {
    console.error("DETAIL PRICE TEMPLATE READ ERROR", templateError?.message);
    redirectWithMessageToPath(redirectPath, "Product template could not be loaded.");
  }

  if (brandPriceListUpdateId) {
    const { data: priceListUpdate, error: priceListError } = await supabase
      .from("brand_price_list_updates")
      .select("id")
      .eq("id", brandPriceListUpdateId)
      .eq("brand_id", template.brand_id)
      .neq("status", "archived")
      .maybeSingle<{ id: string }>();

    if (priceListError || !priceListUpdate) {
      console.error("DETAIL PRICE LIST UPDATE LOOKUP ERROR", priceListError?.message);
      redirectWithMessageToPath(redirectPath, "Selected brand price list update could not be loaded.");
    }
  }

  let oldPrice: number | null = null;
  let updatePayload: Record<string, unknown> = {};
  let componentSourceId: string | null = null;

  if (sourceTable === "product_components") {
    const { data: component, error: componentError } = await supabase
      .from("product_components")
      .select("id,template_id,unit_price,currency")
      .eq("id", sourceRecordId)
      .single<{
        id: string;
        template_id: string;
        unit_price: number;
        currency: string;
      }>();

    if (componentError || !component || component.template_id !== template.id) {
      console.error("DETAIL PRICE COMPONENT READ ERROR", componentError?.message);
      redirectWithMessageToPath(redirectPath, "Component price source could not be loaded.");
    }

    oldPrice = component.unit_price;
    componentSourceId = component.id;
    updatePayload = {
      unit_price: newPrice,
      ...(normalizedCurrency ? { currency: normalizedCurrency } : {}),
    };
  } else {
    const jsonColumn = sourceTable.replace("product_templates.", "") as
      | "desking_size_pricing"
      | "variant_pricing"
      | "category_pricing"
      | "accessory_pricing";
    const updated = updateJsonPriceRows({
      currency: normalizedCurrency,
      priceField,
      rows: jsonArrayValue(template[jsonColumn]),
      sourceRecordId,
      sourceTable,
      newPrice,
    });

    if (!updated.matched) {
      redirectWithMessageToPath(redirectPath, "Template price row could not be found.");
    }

    oldPrice = updated.oldPrice;
    updatePayload = { [jsonColumn]: updated.rows };
  }

  assertProductPricingCurrencies(updatePayload);
  const { error: priceWriteError } = await supabase.rpc("write_product_price_with_history_at_version", {
    p_template_id: template.id,
    p_expected_version: expectedVersion,
    p_mode: "detail",
    p_payload: updatePayload,
    p_history: {
      brand_price_list_update_id: brandPriceListUpdateId, source_table: sourceTable, source_record_id: sourceRecordId,
      price_field: priceField, old_price: oldPrice, new_price: newPrice, currency: normalizedCurrency, effective_from: effectiveFrom, note,
    },
  });
  if (priceWriteError) {
    if (priceWriteError.code === "P0001") redirectWithMessageToPath(redirectPath, pricingConflictMessage);
    logServerActionError("DETAIL PRICE ATOMIC WRITE ERROR", priceWriteError, { recordId: template.id });
    redirectWithMessageToPath(redirectPath, "Template detail source price and history could not be updated.");
  }

  await createAuditLog(supabase, {
    entityType: "product_template_detail_price",
    entityId: componentSourceId ?? sourceRecordId,
    parentEntityType: "product_template",
    parentEntityId: template.id,
    action: "detail_price_updated",
    title: "Variant price updated",
    description: `${normalizeCurrency(normalizedCurrency ?? defaultCurrency)} ${oldPrice ?? 0} -> ${newPrice}`,
    metadata: {
      brandId: template.brand_id,
      brandPriceListUpdateId,
      currency: normalizeCurrency(normalizedCurrency ?? defaultCurrency),
      effectiveFrom,
      newPrice,
      note,
      oldPrice,
      priceField,
      sourceRecordId,
      sourceTable,
    },
    actorName: displayName,
    createdBy: user.id,
  });

  revalidatePath("/products/templates");
  revalidatePath(splitRelativePath(redirectPath).pathname);
  redirectWithMessageToPath(redirectPath, "Detail source price updated.");
}

export async function archiveProductTemplate(formData: FormData) {
  await requireProductLibraryManager();
  const id = textValue(formData, "id");
  const redirectPath = returnPath(formData);

  if (!id) {
    redirectWithMessageToPath(redirectPath, "Product template id is required.");
  }

  const ok = await updateProductTemplateLifecycle({
    actionLabel: "ARCHIVE",
    id,
    status: "archived",
  });

  if (!ok) {
    redirectWithMessage("Product template could not be moved to Archive.");
  }

  revalidatePath("/products/templates");
  redirectWithMessageToPath(redirectPath, "Product template moved to Archive.");
}

export async function markProductTemplateDiscontinued(formData: FormData) {
  await requireProductLibraryManager();
  const id = textValue(formData, "id");
  const redirectPath = returnPath(formData);

  if (!id) {
    redirectWithMessageToPath(redirectPath, "Product template id is required.");
  }

  const ok = await updateProductTemplateLifecycle({
    actionLabel: "DISCONTINUE",
    id,
    status: "discontinued",
  });

  if (!ok) {
    redirectWithMessage("Product template could not be marked as discontinued.");
  }

  revalidatePath("/products/templates");
  redirectWithMessageToPath(redirectPath, "Product template marked as discontinued.");
}

export async function restoreProductTemplate(formData: FormData) {
  await requireProductLibraryManager();
  const id = textValue(formData, "id");
  const redirectPath = returnPath(formData);

  if (!id) {
    redirectWithMessageToPath(redirectPath, "Product template id is required.");
  }

  const ok = await updateProductTemplateLifecycle({
    actionLabel: "RESTORE",
    id,
    status: "active",
  });

  if (!ok) {
    redirectWithMessage("Product template could not be restored.");
  }

  revalidatePath("/products/templates");
  redirectWithMessageToPath(redirectPath, "Product template restored.");
}

type PermanentDeleteTemplateResult =
  | { status: "deleted"; id: string; pictures: PictureCleanup }
  | { status: "blocked_linked"; id: string }
  | { status: "blocked_active"; id: string }
  | { status: "not_found"; id: string }
  | { status: "failed"; id: string; message: string };

// Shared by the single-row and bulk permanent-delete actions. Preserves the exact dependency
// rules from the original single-row implementation: active templates and templates referenced
// by product_template_linked_families are hard blockers; historical quotation usage is NOT a
// blocker (quotation_items/quotation_item_price_history already snapshot everything they need
// and null out their source_template_id on delete). Non-redirecting so the caller decides how to
// report the outcome - a single redirect for the single-row action, or a tally for the bulk one.
async function permanentlyDeleteProductTemplateById(
  supabase: Awaited<ReturnType<typeof createClient>>,
  id: string,
): Promise<PermanentDeleteTemplateResult> {
  const { data: template, error: templateError } = await supabase
    .from("product_templates")
    .select("*")
    .eq("id", id)
    .maybeSingle<{ id: string; is_active: boolean; lifecycle_status: ProductTemplateLifecycleStatus; [key: string]: unknown }>();
  const { count: linkedFamilyCount, error: linkedFamilyError } = await supabase
    .from("product_template_linked_families")
    .select("id", { count: "exact", head: true })
    .or(`parent_template_id.eq.${id},linked_template_id.eq.${id}`);

  if (templateError || linkedFamilyError) {
    console.error(
      "PRODUCT TEMPLATE DEPENDENCY CHECK ERROR",
      templateError?.message ?? linkedFamilyError?.message,
    );
    return { id, message: "Product template dependencies could not be checked.", status: "failed" };
  }

  if (!template) {
    return { id, status: "not_found" };
  }

  if (template.is_active || template.lifecycle_status === "active") {
    return { id, status: "blocked_active" };
  }

  // Linked product families remain a hard blocker: that is a live, reusable Product Library
  // relationship, not quotation history. Quotation usage (quotation_items.source_template_id) is
  // intentionally NOT checked here anymore - every historical display/commercial field on
  // quotation_items is already snapshotted independently of the live template, and the FK there
  // already uses ON DELETE SET NULL, so permanent deletion is safe even when the template was quoted.
  if ((linkedFamilyCount ?? 0) > 0) {
    return { id, status: "blocked_linked" };
  }

  const picturePaths = await collectTemplatePictures(supabase, template.id, template);
  // Belt-and-suspenders ahead of the price-history FK's own ON DELETE SET NULL behavior: detach the
  // now-dangling source template reference first. quotation_item_price_history rows are never deleted -
  // only this column is cleared. If this fails, abort before touching product_templates.
  const { error: priceHistoryDetachError } = await supabase
    .from("quotation_item_price_history")
    .update({ source_template_id: null })
    .eq("source_template_id", id);

  if (priceHistoryDetachError) {
    console.error("PRODUCT TEMPLATE PRICE HISTORY DETACH ERROR", priceHistoryDetachError.message);
    return { id, message: "Product template could not be permanently deleted.", status: "failed" };
  }

  const { data: deleted, error } = await supabase.from("product_templates").delete().eq("id", id).select("id");

  if (error || deleted?.length !== 1 || deleted[0].id !== template.id) {
    console.error("PRODUCT TEMPLATE PERMANENT DELETE ERROR", error?.message ?? "Deletion was not confirmed");
    if (error?.code === "23503") {
      const constraint = error.message.match(/constraint "([^"]+)"/i)?.[1] ?? "";
      const kind = constraint.includes("supplier_template_review_units") ? "supplier review units"
        : constraint.includes("supplier_source_definition") ? "supplier source definition" : null;
      return { id, status: "failed", message: "This product is linked to supplier price list data and cannot be deleted. Remove those links first."
        + (kind ? ` Linked data: ${kind}.` : "") };
    }
    return { id, message: "Product template could not be permanently deleted.", status: "failed" };
  }

  const pictures = await removeTemplatePictures(supabase, picturePaths);
  return { id, status: "deleted", pictures };
}

export async function permanentlyDeleteProductTemplate(formData: FormData) {
  await requireProductLibraryManager();
  const id = textValue(formData, "id");
  const redirectPath = returnPath(formData);

  if (!id) {
    redirectWithMessageToPath(redirectPath, "Product template id is required.");
  }

  const supabase = await createClient();
  const result = await permanentlyDeleteProductTemplateById(supabase, id);

  if (result.status === "failed") {
    redirectWithMessageToPath(redirectPath, result.message);
  }

  if (result.status === "not_found") {
    redirectWithMessageToPath(redirectPath, "Product template dependencies could not be checked.");
  }

  if (result.status === "blocked_active") {
    redirectWithMessageToPath(redirectPath, "Archive or discontinue this product before deleting it permanently.");
  }

  if (result.status === "blocked_linked") {
    redirectWithMessageToPath(
      redirectPath,
      "This product is linked to another product family. It cannot be permanently deleted while that link exists.",
    );
  }

  revalidatePath("/products/templates");
  redirectWithMessageToPath(redirectPath, `Product template permanently deleted.${result.status === "deleted" ? pictureCleanupMessage(result.pictures) : ""}`);
}

export async function bulkArchiveProductTemplates(formData: FormData) {
  await requireProductLibraryManager();
  const ids = uniqueSelectedIds(formData);
  const redirectPath = returnPath(formData);

  if (!ids.length) {
    redirectWithMessageToPath(redirectPath, "No product templates selected.");
  }

  let archivedCount = 0;
  let failedCount = 0;

  for (const id of ids) {
    const ok = await updateProductTemplateLifecycle({ actionLabel: "BULK ARCHIVE", id, status: "archived" });
    if (ok) {
      archivedCount += 1;
    } else {
      failedCount += 1;
    }
  }

  revalidatePath("/products/templates");
  redirectWithMessageToPath(redirectPath, bulkLifecycleResultMessage("Archived", archivedCount, failedCount, "archived"));
}

export async function bulkRestoreProductTemplates(formData: FormData) {
  await requireProductLibraryManager();
  const ids = uniqueSelectedIds(formData);
  const redirectPath = returnPath(formData);

  if (!ids.length) {
    redirectWithMessageToPath(redirectPath, "No product templates selected.");
  }

  let restoredCount = 0;
  let failedCount = 0;

  for (const id of ids) {
    const ok = await updateProductTemplateLifecycle({ actionLabel: "BULK RESTORE", id, status: "active" });
    if (ok) {
      restoredCount += 1;
    } else {
      failedCount += 1;
    }
  }

  revalidatePath("/products/templates");
  redirectWithMessageToPath(redirectPath, bulkLifecycleResultMessage("Restored", restoredCount, failedCount, "restored"));
}

export async function bulkPermanentlyDeleteProductTemplates(formData: FormData) {
  await requireProductLibraryManager();
  const ids = uniqueSelectedIds(formData);
  const redirectPath = returnPath(formData);

  if (!ids.length) {
    redirectWithMessageToPath(redirectPath, "No product templates selected.");
  }

  const supabase = await createClient();
  let deletedCount = 0;
  let blockedLinkedCount = 0;
  let blockedActiveCount = 0;
  let failedCount = 0;
  const pictures = { removed: 0, kept: 0, warning: false, guardFailed: false };

  // Every id is revalidated here regardless of what the client's selection preview showed -
  // eligibility can change between preview and submit (e.g. a link added concurrently), so the
  // client-computed preview is never trusted for the actual deletion decision.
  for (const id of ids) {
    const result = await permanentlyDeleteProductTemplateById(supabase, id);

    if (result.status === "deleted") {
      deletedCount += 1;
      pictures.removed += result.pictures.removed;
      pictures.kept += result.pictures.kept;
      pictures.warning ||= result.pictures.warning;
      pictures.guardFailed ||= Boolean(result.pictures.guardFailed);
    } else if (result.status === "blocked_linked") {
      blockedLinkedCount += 1;
    } else if (result.status === "blocked_active") {
      blockedActiveCount += 1;
    } else {
      failedCount += 1;
    }
  }

  revalidatePath("/products/templates");
  redirectWithMessageToPath(
    redirectPath,
    bulkDeleteResultMessage({ blockedActiveCount, blockedLinkedCount, deletedCount, failedCount }) + (deletedCount ? pictureCleanupMessage(pictures) : ""),
  );
}

export async function deactivateProductTemplate(formData: FormData) {
  return archiveProductTemplate(formData);
}

export async function createLinkedProductFamily(formData: FormData) {
  await requireProductLibraryManager();
  const parentTemplateId = textValue(formData, "parent_template_id");
  const linkedTemplateId = textValue(formData, "linked_template_id");
  const payload = {
    parent_template_id: parentTemplateId,
    linked_template_id: linkedTemplateId,
    label: optionalTextValue(formData, "label"),
    is_required: boolValue(formData, "is_required"),
    allow_multiple: boolValue(formData, "allow_multiple"),
    add_to_parent_price: boolValue(formData, "add_to_parent_price"),
    append_to_specification: boolValue(formData, "append_to_specification"),
    default_qty: numberValue(formData, "default_qty", 0),
    sort_order: Math.trunc(numberValue(formData, "sort_order", 0)),
    is_active: boolValue(formData, "is_active"),
  };

  if (!parentTemplateId || !linkedTemplateId || parentTemplateId === linkedTemplateId) {
    redirectWithMessage("Select a parent template and a different linked product family.");
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("product_template_linked_families")
    .upsert(payload, { onConflict: "parent_template_id,linked_template_id" });

  if (error) {
    console.error("LINKED PRODUCT FAMILY CREATE ERROR", error.message);
    redirectWithMessage("Linked product family could not be saved.");
  }

  revalidatePath("/products/templates");
  redirectWithMessage("Linked product family saved.");
}

export async function updateLinkedProductFamily(formData: FormData) {
  await requireProductLibraryManager();
  const id = textValue(formData, "id");
  const payload = {
    label: optionalTextValue(formData, "label"),
    is_required: boolValue(formData, "is_required"),
    allow_multiple: boolValue(formData, "allow_multiple"),
    add_to_parent_price: boolValue(formData, "add_to_parent_price"),
    append_to_specification: boolValue(formData, "append_to_specification"),
    default_qty: numberValue(formData, "default_qty", 0),
    sort_order: Math.trunc(numberValue(formData, "sort_order", 0)),
    is_active: boolValue(formData, "is_active"),
  };

  if (!id) {
    redirectWithMessage("Linked product family id is required.");
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("product_template_linked_families")
    .update(payload)
    .eq("id", id);

  if (error) {
    console.error("LINKED PRODUCT FAMILY UPDATE ERROR", error.message);
    redirectWithMessage("Linked product family could not be updated.");
  }

  revalidatePath("/products/templates");
  redirectWithMessage("Linked product family updated.");
}

export async function deactivateLinkedProductFamily(formData: FormData) {
  await requireProductLibraryManager();
  const id = textValue(formData, "id");

  if (!id) {
    redirectWithMessage("Linked product family id is required.");
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("product_template_linked_families")
    .update({ is_active: false })
    .eq("id", id);

  if (error) {
    console.error("LINKED PRODUCT FAMILY DEACTIVATE ERROR", error.message);
    redirectWithMessage("Linked product family could not be removed.");
  }

  revalidatePath("/products/templates");
  redirectWithMessage("Linked product family removed.");
}

export async function restoreLinkedProductFamily(formData: FormData) {
  await requireProductLibraryManager();
  const id = textValue(formData, "id");

  if (!id) {
    redirectWithMessage("Linked product family id is required.");
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("product_template_linked_families")
    .update({ is_active: true })
    .eq("id", id);

  if (error) {
    console.error("LINKED PRODUCT FAMILY RESTORE ERROR", error.message);
    redirectWithMessage("Linked product family could not be restored.");
  }

  revalidatePath("/products/templates");
  redirectWithMessage("Linked product family restored.");
}

export async function permanentlyDeleteLinkedProductFamily(formData: FormData) {
  await requireProductLibraryManager();
  const id = textValue(formData, "id");

  if (!id) {
    redirectWithMessage("Linked product family id is required.");
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("product_template_linked_families")
    .delete()
    .eq("id", id);

  if (error) {
    console.error("LINKED PRODUCT FAMILY PERMANENT DELETE ERROR", error.message);
    redirectWithMessage("Linked product family could not be permanently deleted.");
  }

  revalidatePath("/products/templates");
  redirectWithMessage("Linked product family permanently deleted.");
}

function materialGroupLinkInput(formData: FormData): TemplateMaterialGroupLinkInput {
  return {
    productTemplateId: textValue(formData, "product_template_id"),
    materialGroupId: textValue(formData, "material_group_id"),
    selectionMode: selectionModeValue(formData),
    selectedMaterialIds: selectedMaterialIdsValue(formData),
    selectedMaterialCategories: selectedMaterialCategoriesValue(formData),
    labelOverride: optionalTextValue(formData, "label_override"),
    isRequired: boolValue(formData, "is_required"),
    showInSpecification: boolValue(formData, "show_in_specification"),
    showInQuotation: boolValue(formData, "show_in_quotation"),
    sortOrder: Math.trunc(numberValue(formData, "sort_order", 0)),
    visibleForTargets: normalizeMaterialGroupVisibilityTargets(formData.get("visible_for_targets")),
  };
}

export async function createProductTemplateMaterialGroup(formData: FormData) {
  await requireProductLibraryManager();
  const redirectPath = returnPath(formData);
  const supabase = await createClient();
  const result = await saveTemplateMaterialGroupLink(supabase, materialGroupLinkInput(formData));

  if (!result.ok) {
    redirectWithMessageToPath(redirectPath, result.message);
  }

  revalidatePath("/products/templates");
  revalidatePath(splitRelativePath(redirectPath).pathname);
  redirectWithMessageToPath(redirectPath, "Material group linked.");
}

// For the quotation product popup: returns the saved link instead of redirecting. No revalidatePath, so the
// open builder is not re-rendered; the product setup pages are dynamic and read the link on their next load.
export async function linkProductTemplateMaterialGroup(formData: FormData): Promise<TemplateMaterialGroupLinkResult> {
  await requireProductLibraryManager();
  const supabase = await createClient();
  return saveTemplateMaterialGroupLink(supabase, materialGroupLinkInput(formData));
}

export async function updateProductTemplateMaterialGroup(formData: FormData) {
  await requireProductLibraryManager();
  const redirectPath = returnPath(formData);
  const id = textValue(formData, "id");
  const selectionMode = selectionModeValue(formData);
  const selectedMaterialIds = selectedMaterialIdsValue(formData);
  const selectedMaterialCategories = selectedMaterialCategoriesValue(formData);
  const payload = {
    selection_mode: selectionMode,
    label_override: optionalTextValue(formData, "label_override"),
    is_required: boolValue(formData, "is_required"),
    allow_multiple: true,
    show_in_specification: boolValue(formData, "show_in_specification"),
    show_in_quotation: boolValue(formData, "show_in_quotation"),
    sort_order: Math.trunc(numberValue(formData, "sort_order", 0)),
    is_active: boolValue(formData, "is_active"),
    // Only a form that shows the variant picker changes it; any other save keeps what is stored.
    ...(formData.has("visible_for_targets") ? { visible_for_targets: normalizeMaterialGroupVisibilityTargets(formData.get("visible_for_targets")) } : {}),
  };

  if (!id) {
    redirectWithMessageToPath(redirectPath, "Material group link id is required.");
  }

  const supabase = await createClient();
  if (selectionMode === "selected_items" && selectedMaterialIds.length === 0) {
    redirectWithMessageToPath(redirectPath, "Select at least one finish for selected finishes only.");
  }
  if (selectionMode === "selected_categories" && selectedMaterialCategories.length === 0) {
    redirectWithMessageToPath(redirectPath, "Select at least one category for Select by category.");
  }

  const { data: existingLink, error: linkError } = await supabase
    .from("product_template_material_groups")
    .select("material_group_id,product_template_id,visible_for_targets")
    .eq("id", id)
    .single();

  if (linkError || !existingLink) {
    console.error("TEMPLATE MATERIAL GROUP LOOKUP ERROR", linkError?.message ?? "Missing material group link.");
    redirectWithMessageToPath(redirectPath, "Material group link could not be loaded.");
  }

  // The same group can be linked more than once with different labels (Structure, Fronts): an active link may not end up
  // with no label, or the same label and variants as another link of its group.
  if (payload.is_active) {
    const { data: sameGroupLinks, error: sameGroupError } = await supabase
      .from("product_template_material_groups")
      .select("id,material_group_id,label_override,visible_for_targets,is_active")
      .eq("product_template_id", existingLink.product_template_id)
      .eq("material_group_id", existingLink.material_group_id)
      .eq("is_active", true);
    if (sameGroupError) {
      console.error("TEMPLATE MATERIAL GROUP SAME GROUP LOOKUP ERROR", sameGroupError.message);
      redirectWithMessageToPath(redirectPath, "Material group link could not be checked.");
    }
    const clash = materialGroupLinkClash(sameGroupLinks ?? [], {
      id,
      material_group_id: existingLink.material_group_id,
      label: payload.label_override,
      visible_for_targets: "visible_for_targets" in payload ? payload.visible_for_targets : existingLink.visible_for_targets,
    });
    if (clash) redirectWithMessageToPath(redirectPath, clash);
  }

  const { error } = await supabase
    .from("product_template_material_groups")
    .update(payload)
    .eq("id", id);

  if (error) {
    console.error("TEMPLATE MATERIAL GROUP UPDATE ERROR", error.message);
    redirectWithMessageToPath(redirectPath, "Material group link could not be updated.");
  }

  const { error: deleteError } = await supabase
    .from("product_template_material_group_items")
    .delete()
    .eq("product_template_material_group_id", id);

  if (deleteError) {
    console.error("TEMPLATE MATERIAL GROUP ITEMS CLEAR ERROR", deleteError.message);
    redirectWithMessageToPath(redirectPath, "Material group finishes could not be saved.");
  }

  if (selectionMode !== "full_group") {
    const { data: groupMaterials, error: materialsError } = await supabase
      .from("brand_materials")
      .select("id,material_category,material_collection")
      .eq("material_group_id", existingLink.material_group_id)
      .eq("is_active", true);

    if (materialsError) {
      console.error("TEMPLATE MATERIAL GROUP ITEMS VALIDATE ERROR", materialsError.message);
      redirectWithMessageToPath(redirectPath, "Selected finishes could not be validated.");
    }

    const rows = (groupMaterials ?? [])
      .filter((material) => {
        if (selectionMode === "selected_categories") {
          return selectedMaterialCategories.includes(materialCategoryLabel(material));
        }

        return selectedMaterialIds.includes(material.id);
      })
      .map((material, index) => ({
        product_template_material_group_id: id,
        brand_material_id: material.id,
        sort_order: index,
        is_active: true,
      }));

    if (!rows.length) {
      redirectWithMessageToPath(
        redirectPath,
        selectionMode === "selected_categories"
          ? "Select at least one active finish category from this group."
          : "Select at least one active finish from this group.",
      );
    }

    const { error: itemsError } = await supabase
      .from("product_template_material_group_items")
      .insert(rows);

    if (itemsError) {
      console.error("TEMPLATE MATERIAL GROUP ITEMS UPDATE ERROR", itemsError.message);
      redirectWithMessageToPath(redirectPath, "Selected finishes could not be saved.");
    }
  }

  revalidatePath("/products/templates");
  revalidatePath(splitRelativePath(redirectPath).pathname);
  redirectWithMessageToPath(redirectPath, "Material group link updated.");
}

export async function deactivateProductTemplateMaterialGroup(formData: FormData) {
  await requireProductLibraryManager();
  const redirectPath = returnPath(formData);
  const id = textValue(formData, "id");

  if (!id) {
    redirectWithMessageToPath(redirectPath, "Material group link id is required.");
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("product_template_material_groups")
    .update({ is_active: false })
    .eq("id", id);

  if (error) {
    console.error("TEMPLATE MATERIAL GROUP DEACTIVATE ERROR", error.message);
    redirectWithMessageToPath(redirectPath, "Material group link could not be removed.");
  }

  revalidatePath("/products/templates");
  revalidatePath(splitRelativePath(redirectPath).pathname);
  redirectWithMessageToPath(redirectPath, "Material group link removed.");
}

export async function updateProductTemplateImage(formData: FormData) {
  await requireProductLibraryManager();
  const id = textValue(formData, "id");
  const field = textValue(formData, "image_field");
  const path = optionalTextValue(formData, "image_path");

  if (!id || !imageFieldSet.has(field as (typeof imageFields)[number])) {
    return { ok: false, message: "Template id and image field are required." };
  }

  const supabase = await createClient();
  const { data: currentTemplate, error: readError } = await supabase
    .from("product_templates")
    .select("image_settings")
    .eq("id", id)
    .single<{ image_settings: Record<string, unknown> | null }>();

  if (readError || !currentTemplate) {
    logServerActionError("PRODUCT TEMPLATE IMAGE READ ERROR", readError, {
      action: "updateProductTemplateImage",
      field,
      recordId: id,
      table: "product_templates",
    });
    return { ok: false, message: actionErrorMessage(`${imageSlotLabel(field)} could not be loaded`, readError) };
  }

  const nextImageSettings = { ...normalizedImageSettingsValue(currentTemplate.image_settings) };
  delete nextImageSettings[extraTemplateImagePathKey(field)];
  delete nextImageSettings[field];
  const safeImageSettings = normalizedImageSettingsValue(nextImageSettings);

  const response = await supabase
    .from("product_templates")
    .update({
      [field]: path,
      ...(field === "proposed_image_url_1" ? { default_image_url: path } : {}),
      image_settings: safeImageSettings,
    })
    .eq("id", id);

  const error = response.error;

  if (error) {
    logServerActionError("PRODUCT TEMPLATE IMAGE UPDATE ERROR", error, {
      action: "updateProductTemplateImage",
      field,
      imageSettingsNormalized: true,
      imageSlotsCleared: path ? [] : [field],
      imagePath: path,
      recordId: id,
      table: "product_templates",
    });
    return {
      ok: false,
      message: actionErrorMessage(
        path ? `${imageSlotLabel(field)} could not be saved` : `${imageSlotLabel(field)} could not be cleared`,
        error,
      ),
    };
  }

  revalidatePath("/products/templates");
  return { ok: true };
}

export async function updateProductTemplateImageSettings(formData: FormData) {
  await requireProductLibraryManager();
  const id = textValue(formData, "id");
  const field = textValue(formData, "image_field");

  if (!id || !imageFieldSet.has(field as (typeof imageFields)[number])) {
    return { ok: false, message: "Template id and image field are required." };
  }

  const supabase = await createClient();
  const { data: currentTemplate, error: readError } = await supabase
    .from("product_templates")
    .select("image_settings")
    .eq("id", id)
    .single<{ image_settings: Record<string, unknown> | null }>();

  if (readError || !currentTemplate) {
    logServerActionError("PRODUCT TEMPLATE IMAGE SETTINGS READ ERROR", readError, {
      action: "updateProductTemplateImageSettings",
      field,
      recordId: id,
      table: "product_templates",
    });
    return { ok: false, message: actionErrorMessage("Product image settings could not be loaded", readError) };
  }

  const { error } = await supabase
    .from("product_templates")
    .update({
      image_settings: {
        ...normalizedImageSettingsValue(currentTemplate.image_settings),
        [field]: imageDisplaySettingsValue(formData),
      },
    })
    .eq("id", id);

  if (error) {
    logServerActionError("PRODUCT TEMPLATE IMAGE SETTINGS UPDATE ERROR", error, {
      action: "updateProductTemplateImageSettings",
      field,
      recordId: id,
      table: "product_templates",
    });
    return { ok: false, message: actionErrorMessage("Product image settings could not be saved", error) };
  }

  revalidatePath("/products/templates");
  return { ok: true };
}

export async function createProductComponent(formData: FormData) {
  const { user } = await requireProductLibraryManager();
  const expectedVersion = expectedPricingVersion(formData.get("expected_pricing_version"));
  if (expectedVersion === null) redirectWithMessage(pricingConflictMessage);
  const payload = componentPayload(formData, user.id);

  if (
    !payload.template_id ||
    !payload.option_type ||
    !payload.component_group ||
    !payload.component_name
  ) {
    redirectWithMessage(
      "Template, option type, option group, and option name are required.",
    );
  }

  if (!allowedOptionTypes.has(payload.option_type)) {
    redirectWithMessage("Select a valid option type.");
  }

  const supabase = await createClient();
  const { data: template, error: templateError } = await supabase
    .from("product_templates")
    .select("id")
    .eq("id", payload.template_id)
    .maybeSingle();

  if (templateError) {
    console.error("CREATE PRODUCT COMPONENT ERROR", templateError.message);
    redirectWithMessage("Template option could not be created.");
  }

  if (!template) {
    redirectWithMessage("Template was not found.");
  }

  const { error } = await supabase.rpc("write_product_component_at_version", {
    p_template_id: payload.template_id, p_expected_version: expectedVersion, p_operation: "create", p_payload: payload,
  });

  if (error) {
    console.error("CREATE PRODUCT COMPONENT ERROR", error.message);
    if (error.code === "P0001") redirectWithMessage(pricingConflictMessage);
    redirectWithMessage("Template option could not be created.");
  }

  revalidatePath("/products/templates");
  redirectWithMessage("Template option created.");
}

export async function updateProductComponent(formData: FormData) {
  await requireProductLibraryManager();
  const expectedVersion = expectedPricingVersion(formData.get("expected_pricing_version"));
  if (expectedVersion === null) redirectWithMessage(pricingConflictMessage);
  const id = textValue(formData, "id");
  const payload = componentPayload(formData);

  if (
    !id ||
    !payload.template_id ||
    !payload.option_type ||
    !payload.component_group ||
    !payload.component_name
  ) {
    redirectWithMessage(
      "Option id, template, option type, option group, and option name are required.",
    );
  }

  if (!allowedOptionTypes.has(payload.option_type)) {
    redirectWithMessage("Select a valid option type.");
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("write_product_component_at_version", {
    p_template_id: payload.template_id, p_expected_version: expectedVersion, p_operation: "update", p_component_id: id, p_payload: payload,
  });

  if (error) {
    console.error("PRODUCT COMPONENT UPDATE ERROR", error.message);
    if (error.code === "P0001") redirectWithMessage(pricingConflictMessage);
    redirectWithMessage("Template option could not be updated.");
  }

  revalidatePath("/products/templates");
  redirectWithMessage("Template option updated.");
}

export async function deactivateProductComponent(formData: FormData) {
  await requireProductLibraryManager();
  const expectedVersion = expectedPricingVersion(formData.get("expected_pricing_version"));
  if (expectedVersion === null) redirectWithMessage(pricingConflictMessage);
  const templateId = textValue(formData, "template_id");
  const id = textValue(formData, "id");

  if (!id || !templateId) {
    redirectWithMessage("Option id is required.");
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("write_product_component_at_version", {
    p_template_id: templateId, p_expected_version: expectedVersion, p_operation: "deactivate", p_component_id: id,
  });

  if (error) {
    console.error("PRODUCT COMPONENT DEACTIVATE ERROR", error.message);
    if (error.code === "P0001") redirectWithMessage(pricingConflictMessage);
    redirectWithMessage("Template option could not be deactivated.");
  }

  revalidatePath("/products/templates");
  redirectWithMessage("Template option deactivated.");
}

export async function deactivateProductComponentGroup(formData: FormData) {
  await requireProductLibraryManager();
  const expectedVersion = expectedPricingVersion(formData.get("expected_pricing_version"));
  if (expectedVersion === null) redirectWithMessage(pricingConflictMessage);
  const templateId = textValue(formData, "template_id");
  const optionType = textValue(formData, "option_type");
  const componentGroup = textValue(formData, "component_group");

  if (!templateId || !optionType || !componentGroup) {
    redirectWithMessage("Template, option type, and option group are required.");
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("write_product_component_at_version", {
    p_template_id: templateId, p_expected_version: expectedVersion, p_operation: "deactivate_group",
    p_payload: { option_type: optionType, component_group: componentGroup },
  });

  if (error) {
    console.error("PRODUCT COMPONENT GROUP DEACTIVATE ERROR", error.message);
    if (error.code === "P0001") redirectWithMessage(pricingConflictMessage);
    redirectWithMessage("Template option group could not be deactivated.");
  }

  revalidatePath("/products/templates");
  redirectWithMessage("Template option group deactivated.");
}

export async function markProductTemplatePriceChecked(
  templateId: string,
  note?: string | null,
  redirectPath = "/products/templates",
) {
  const { user, displayName } = await requireProductLibraryManager();

  if (!templateId) {
    redirectWithMessageToPath(redirectPath, "Template id is required.");
  }

  const supabase = await createClient();
  try {
    await markTemplatePriceCheckedRecord({
      actorName: displayName,
      createdBy: user.id,
      note,
      supabase,
      templateId,
    });
  } catch (error) {
    logServerActionError("TEMPLATE PRICE CHECK ERROR", error, {
      action: "markProductTemplatePriceChecked",
      recordId: templateId,
      table: "product_templates",
    });
    redirectWithMessageToPath(redirectPath, actionErrorMessage("Template price check could not be saved", error));
  }

  revalidatePath("/products/templates");
  redirectWithMessageToPath(redirectPath, "Template price check saved.");
}

export async function markTemplatePriceChecked(formData: FormData) {
  await markProductTemplatePriceChecked(
    textValue(formData, "id"),
    optionalTextValue(formData, "price_check_note"),
    returnPath(formData),
  );
}

export async function markTemplatePriceCheckedForQuotationModal(formData: FormData): Promise<ProductTemplateModalActionResult> {
  const templateId = textValue(formData, "id");
  const note = optionalTextValue(formData, "price_check_note");

  try {
    const { user, displayName } = await requireProductLibraryManager();

    if (!templateId) {
      return { ok: false, message: "Template id is required." };
    }

    const supabase = await createClient();
    await markTemplatePriceCheckedRecord({
      actorName: displayName,
      createdBy: user.id,
      note,
      supabase,
      templateId,
    });

    revalidatePath("/products/templates");
    return {
      ok: true,
      message: "Template price check saved.",
      template: await fetchProductLibraryTemplateForClient(supabase, templateId),
    };
  } catch (error) {
    logServerActionError("TEMPLATE PRICE CHECK MODAL UNEXPECTED ERROR", error, {
      action: "markTemplatePriceCheckedForQuotationModal",
      recordId: templateId,
      table: "product_templates",
    });
    return {
      ok: false,
      message: actionErrorMessage("Template price check could not be saved", error),
    };
  }
}

export async function markVisibleProductTemplatesPriceChecked(formData: FormData) {
  const { user, displayName } = await requireProductLibraryManager();
  const ids = Array.from(new Set(
    formData
      .getAll("template_id[]")
      .map((value) => (typeof value === "string" ? value.trim() : ""))
      .filter(Boolean),
  ));

  if (!ids.length) {
    redirectWithMessage("No visible templates selected for price check.");
  }

  const supabase = await createClient();
  const { data: templates, error: templatesError } = await supabase
    .from("product_templates")
    .select("id,brand_id,template_name")
    .in("id", ids)
    .returns<Array<{ id: string; brand_id: string; template_name: string }>>();

  if (templatesError) {
    console.error("VISIBLE TEMPLATE PRICE CHECK READ ERROR", templatesError.message);
    redirectWithMessage("Visible template price checks could not be saved.");
  }

  const { error } = await supabase
    .from("product_templates")
    .update({
      last_price_checked_at: new Date().toISOString(),
      last_price_checked_by: user.id,
    })
    .in("id", ids);

  if (error) {
    console.error("VISIBLE TEMPLATE PRICE CHECK ERROR", error.message);
    redirectWithMessage("Visible template price checks could not be saved.");
  }

  for (const template of templates ?? []) {
    await createAuditLog(supabase, {
      entityType: "product_template",
      entityId: template.id,
      action: "price_checked",
      title: `${safeTemplateLabel(template.template_name)} price checked`,
      description: "Product template marked as price checked from the current filtered list.",
      metadata: {
        brandId: template.brand_id,
        source: "visible_templates_bulk_check",
      },
      actorName: displayName,
      createdBy: user.id,
    });
  }

  revalidatePath("/products/templates");
  redirectWithMessage("Visible templates marked as price checked.");
}

export async function markBrandPriceListChecked(brandId: string, note?: string | null) {
  const { user, displayName } = await requireProductLibraryManager();

  if (!brandId) {
    redirectWithMessage("Brand id is required.");
  }

  const payload = {
    last_price_list_checked_at: new Date().toISOString(),
    last_price_list_checked_by: user.id,
    ...(note?.trim() ? { price_list_check_note: note.trim() } : {}),
  };
  const supabase = await createClient();
  const { data: brand, error: brandReadError } = await supabase
    .from("brands")
    .select("id,name")
    .eq("id", brandId)
    .maybeSingle<{ id: string; name: string }>();

  if (brandReadError || !brand) {
    console.error("BRAND PRICE LIST CHECK READ ERROR", brandReadError?.message);
    redirectWithMessage("Brand price list check could not be saved.");
  }

  const { error } = await supabase
    .from("brands")
    .update(payload)
    .eq("id", brandId);

  if (error) {
    console.error("BRAND PRICE LIST CHECK ERROR", error.message);
    redirectWithMessage("Brand price list check could not be saved.");
  }

  await createAuditLog(supabase, {
    entityType: "brand",
    entityId: brand.id,
    action: "price_checked",
    title: `${safeBrandLabel(brand.name)} price list checked`,
    description: "Brand price list marked as checked.",
    metadata: {
      note: note?.trim() || null,
    },
    actorName: displayName,
    createdBy: user.id,
  });

  revalidatePath("/products/templates");
  redirectWithMessage("Brand price list check saved.");
}

export async function markBrandPriceListCheckedAction(formData: FormData) {
  await markBrandPriceListChecked(
    textValue(formData, "brand_id"),
    optionalTextValue(formData, "price_list_check_note"),
  );
}

export async function markBrandTemplatesPriceChecked(formData: FormData) {
  const { user, displayName } = await requireProductLibraryManager();
  const brandId = textValue(formData, "brand_id");

  if (!brandId) {
    redirectWithMessage("Brand id is required.");
  }

  const supabase = await createClient();
  const { data: brand, error: brandError } = await supabase
    .from("brands")
    .select("id,name")
    .eq("id", brandId)
    .maybeSingle<{ id: string; name: string }>();
  const { data: templates, error: templatesError } = await supabase
    .from("product_templates")
    .select("id,template_name")
    .eq("brand_id", brandId)
    .eq("is_active", true)
    .returns<Array<{ id: string; template_name: string }>>();

  if (brandError || !brand || templatesError) {
    console.error("BRAND TEMPLATE PRICE CHECK READ ERROR", brandError?.message ?? templatesError?.message);
    redirectWithMessage("Brand templates could not be marked as checked.");
  }

  const { error } = await supabase
    .from("product_templates")
    .update({
      last_price_checked_at: new Date().toISOString(),
      last_price_checked_by: user.id,
    })
    .eq("brand_id", brandId)
    .eq("is_active", true);

  if (error) {
    console.error("BRAND TEMPLATE PRICE CHECK ERROR", error.message);
    redirectWithMessage("Brand templates could not be marked as checked.");
  }

  await createAuditLog(supabase, {
    entityType: "brand",
    entityId: brand.id,
    action: "price_checked",
    title: `${safeBrandLabel(brand.name)} templates marked checked`,
    description: "All active brand templates were marked as price checked.",
    metadata: {
      templateCount: (templates ?? []).length,
    },
    actorName: displayName,
    createdBy: user.id,
  });

  for (const template of templates ?? []) {
    await createAuditLog(supabase, {
      entityType: "product_template",
      entityId: template.id,
      parentEntityType: "brand",
      parentEntityId: brand.id,
      action: "price_checked",
      title: `${safeTemplateLabel(template.template_name)} price checked`,
      description: "Product template marked as price checked from brand bulk action.",
      metadata: {
        source: "brand_templates_bulk_check",
      },
      actorName: displayName,
      createdBy: user.id,
    });
  }

  revalidatePath("/products/templates");
  redirectWithMessage("Brand templates marked as price checked.");
}

export async function createBrandPriceListUpdate(formData: FormData) {
  const { user, displayName } = await requireBrandPriceReviewer();
  const brandId = textValue(formData, "brand_id");
  const title = textValue(formData, "title");

  if (!brandId || !title) {
    redirectWithMessage("Brand and price list title are required.");
  }

  const supabase = await createClient();
  const { data: brand, error: brandError } = await supabase
    .from("brands")
    .select("id")
    .eq("id", brandId)
    .eq("is_active", true)
    .maybeSingle<{ id: string }>();

  if (brandError || !brand) {
    console.error("BRAND PRICE LIST BRAND LOOKUP ERROR", brandError?.message);
    redirectWithMessage("Brand could not be loaded.");
  }

  const updatePayload = {
    brand_id: brandId,
    title,
    coverage_mode: "partial",
    reference_no: optionalTextValue(formData, "reference_no"),
    currency: optionalTextValue(formData, "currency"),
    effective_from: optionalTextValue(formData, "effective_from"),
    received_at: optionalTextValue(formData, "received_at"),
    status: priceListUpdateStatusValue(formData),
    notes: optionalTextValue(formData, "notes"),
    attachment_url: optionalTextValue(formData, "attachment_url"),
    created_by: user.id,
  };
  const { data: createdUpdate, error } = await supabase
    .from("brand_price_list_updates")
    .insert(updatePayload)
    .select("id,brand_id,title,status")
    .single<{ id: string; brand_id: string; title: string; status: string }>();

  if (error || !createdUpdate) {
    console.error("BRAND PRICE LIST UPDATE CREATE ERROR", error?.message);
    redirectWithMessage("Brand price list update could not be saved.");
  }

  await createAuditLog(supabase, {
    entityType: "brand_price_list_update",
    entityId: createdUpdate.id,
    parentEntityType: "brand",
    parentEntityId: createdUpdate.brand_id,
    action: "created",
    title: `${createdUpdate.title} added`,
    description: "Brand price list update added.",
    metadata: {
      status: createdUpdate.status,
    },
    actorName: displayName,
    createdBy: user.id,
  });

  revalidatePath("/products/templates");
  redirectWithMessage("Brand price list update saved.");
}

export async function updateBrandPriceListUpdate(formData: FormData) {
  const { user, displayName } = await requireBrandPriceReviewer();
  const id = textValue(formData, "id");
  const title = textValue(formData, "title");

  if (!id || !title) {
    redirectWithMessage("Price list update id and title are required.");
  }

  const supabase = await createClient();
  const { data: currentUpdate, error: currentUpdateError } = await supabase
    .from("brand_price_list_updates")
    .select("id,brand_id,title,status")
    .eq("id", id)
    .maybeSingle<{ id: string; brand_id: string; title: string; status: string }>();

  if (currentUpdateError || !currentUpdate) {
    console.error("BRAND PRICE LIST UPDATE READ ERROR", currentUpdateError?.message);
    redirectWithMessage("Brand price list update could not be updated.");
  }

  const { error } = await supabase
    .from("brand_price_list_updates")
    .update({
      title,
      reference_no: optionalTextValue(formData, "reference_no"),
      currency: optionalTextValue(formData, "currency"),
      effective_from: optionalTextValue(formData, "effective_from"),
      received_at: optionalTextValue(formData, "received_at"),
      status: priceListUpdateStatusValue(formData),
      notes: optionalTextValue(formData, "notes"),
      attachment_url: optionalTextValue(formData, "attachment_url"),
    })
    .eq("id", id);

  if (error) {
    console.error("BRAND PRICE LIST UPDATE UPDATE ERROR", error.message);
    redirectWithMessage("Brand price list update could not be updated.");
  }

  await createAuditLog(supabase, {
    entityType: "brand_price_list_update",
    entityId: currentUpdate.id,
    parentEntityType: "brand",
    parentEntityId: currentUpdate.brand_id,
    action: "updated",
    title: `${title} updated`,
    description: "Brand price list update edited.",
    metadata: {
      previousStatus: currentUpdate.status,
      title,
    },
    actorName: displayName,
    createdBy: user.id,
  });

  revalidatePath("/products/templates");
  redirectWithMessage("Brand price list update updated.");
}

export async function archiveBrandPriceListUpdate(formData: FormData) {
  const { user, displayName } = await requireBrandPriceReviewer();
  const id = textValue(formData, "id");

  if (!id) {
    redirectWithMessage("Price list update id is required.");
  }

  const supabase = await createClient();
  const { data: currentUpdate, error: currentUpdateError } = await supabase
    .from("brand_price_list_updates")
    .select("id,brand_id,title")
    .eq("id", id)
    .maybeSingle<{ id: string; brand_id: string; title: string }>();

  if (currentUpdateError || !currentUpdate) {
    console.error("BRAND PRICE LIST UPDATE ARCHIVE READ ERROR", currentUpdateError?.message);
    redirectWithMessage("Brand price list update could not be archived.");
  }

  const { error } = await supabase
    .from("brand_price_list_updates")
    .update({ status: "archived" })
    .eq("id", id);

  if (error) {
    console.error("BRAND PRICE LIST UPDATE ARCHIVE ERROR", error.message);
    redirectWithMessage("Brand price list update could not be archived.");
  }

  await createAuditLog(supabase, {
    entityType: "brand_price_list_update",
    entityId: currentUpdate.id,
    parentEntityType: "brand",
    parentEntityId: currentUpdate.brand_id,
    action: "archived",
    title: `${currentUpdate.title} archived`,
    description: "Brand price list update archived.",
    actorName: displayName,
    createdBy: user.id,
  });

  revalidatePath("/products/templates");
  redirectWithMessage("Brand price list update archived.");
}

export async function markComponentPriceChecked(formData: FormData) {
  const { user } = await requireProductLibraryManager();
  const id = textValue(formData, "id");

  if (!id) {
    redirectWithMessage("Option id is required.");
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("product_components")
    .update({
      last_price_checked_at: new Date().toISOString(),
      last_price_checked_by: user.id,
    })
    .eq("id", id);

  if (error) {
    console.error("COMPONENT PRICE CHECK ERROR", error.message);
    redirectWithMessage("Option price check could not be saved.");
  }

  revalidatePath("/products/templates");
  redirectWithMessage("Option price check saved.");
}
